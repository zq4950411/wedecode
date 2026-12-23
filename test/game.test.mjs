// 小游戏主流程: 先 `vite build`, 再 `node --test test/game.test.mjs`
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const CLI = path.resolve("dist/wedecode.js");
const APPID = "wx0123456789abcdef";

/** 按 wxapkg 格式打包: 头部 + 文件索引 + 文件内容 */
function pack(files) {
  const names = Object.keys(files).map((n) => Buffer.from(n));
  const bodies = Object.values(files).map((b) => Buffer.from(b));
  const indexLen = names.reduce((n, b) => n + 12 + b.length, 0);
  let offset = 18 + indexLen;
  const index = names.map((name, i) => {
    const row = Buffer.alloc(12 + name.length);
    row.writeUInt32BE(name.length, 0);
    name.copy(row, 4);
    row.writeUInt32BE(offset, 4 + name.length);
    row.writeUInt32BE(bodies[i].length, 8 + name.length);
    offset += bodies[i].length;
    return row;
  });
  const head = Buffer.alloc(18);
  head[0] = 0xbe;
  head.writeUInt32BE(indexLen, 5);
  head[13] = 0xed;
  head.writeUInt32BE(names.length, 14);
  return Buffer.concat([head, ...index, ...bodies]);
}

/** PC 微信的加密方式 */
function encrypt(buf) {
  const key = crypto.pbkdf2Sync(APPID, "saltiest", 1000, 32, "sha1");
  const cipher = crypto.createCipheriv("aes-256-cbc", key, Buffer.from("the iv: 16 bytes"));
  const plain = buf.length < 1024 ? Buffer.concat([buf, Buffer.alloc(1024 - buf.length)]) : buf;
  const head = Buffer.concat([cipher.update(plain.subarray(0, 1023)), cipher.final()]);
  return Buffer.concat([Buffer.from("V1MMWX"), head, plain.subarray(1023).map((v) => v ^ APPID.charCodeAt(APPID.length - 2))]);
}

function run(packages, ...flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wedecode-test-"));
  const input = path.join(dir, "in");
  const out = path.join(dir, "out");
  fs.mkdirSync(input);
  for (const [name, buf] of Object.entries(packages)) fs.writeFileSync(path.join(input, name), buf);
  const res = spawnSync(process.execPath, [CLI, input, "--out", out, "--clear", "--game", ...flags], { encoding: "utf8" });
  const read = (rel) => fs.readFileSync(path.join(out, rel), "utf8");
  return { dir, out, status: res.status, log: res.stdout + res.stderr, read };
}

const main = pack({
  "/app-config.json": '{"deviceOrientation":"portrait"}', // 不到 100 字节
  "/game.js": [
    'define("js/config.js",function(require, module, exports){"use strict";module.exports={levels:[{id:1,moves:20}],tip:"}"}});',
    'define("js/main.js",function(require, module, exports, window){var c=require("./config.js");function go(){return c.levels[0].moves}go()});',
    'define("js/ad.js",function(require, module, exports){exports.show=function(){call({a:1},{b:2})}}, {isPage:false,isComponent:false});',
    'globalThis.__ran = require("fs");throw new Error("包内代码被执行了");',
    'define("game.js",function(require, module, exports){require("./js/main.js")});require("game.js");',
  ].join("\n"),
});
const sub = pack({ "/stage/game.js": 'define("stage/game.js",function(require, module, exports){module.exports=2});' });

test("主包 + 只有一个文件的分包: 拆出每个模块, 不执行包内代码", () => {
  const r = run({ "a_sub.wxapkg": sub, "main.wxapkg": main });
  assert.equal(r.status, 0, r.log);
  assert.equal(JSON.parse(r.read("game.json")).deviceOrientation, "portrait");
  assert.match(r.read("js/config.js"), /moves: 20\n\s*\}\],\n\s*tip: "\}"\n\s*\}$/);
  assert.match(r.read("js/main.js"), /function go\(\) \{\n\s*return c\.levels\[0\]\.moves\n\s*\}/);
  assert.match(r.read("js/ad.js"), /b: 2\n\s*\}\)\n\s*\}$/);
  assert.equal(r.read("stage/game.js").trim(), "module.exports = 2");
  assert.ok(!r.log.includes("包内代码被执行了"));
});

test("加密包用 --wxid 解密; 缺少或写错 wxid 时退出码非 0", () => {
  const pkg = { "main.wxapkg": encrypt(main) };
  assert.equal(run(pkg, "--wxid", APPID).status, 0);
  assert.notEqual(run(pkg).status, 0);
  assert.notEqual(run(pkg, "--wxid", "wxfedcba9876543210").status, 0);
});

test("坏包、空目录、缺主包都以非 0 退出", () => {
  assert.notEqual(run({ "main.wxapkg": Buffer.from("garbage-not-a-package".repeat(10)) }).status, 0);
  assert.notEqual(run({}).status, 0);
  assert.notEqual(run({ "sub.wxapkg": sub }).status, 0);
});

test("包内路径不能写到输出目录之外", () => {
  for (const files of [
    { "/../../escape.txt": "x", "/game.js": "1" },
    { "/app-config.json": "{}", "/game.js": 'define("../../escape.js",function(require, module, exports){1});' },
  ]) {
    const r = run({ "main.wxapkg": pack(files) });
    assert.notEqual(r.status, 0);
    assert.ok(!fs.existsSync(path.join(r.dir, "escape.txt")) && !fs.existsSync(path.join(r.dir, "escape.js")));
    assert.ok(!fs.existsSync(path.join(path.dirname(r.dir), "escape.txt")) && !fs.existsSync(path.join(path.dirname(r.dir), "escape.js")));
  }
});
