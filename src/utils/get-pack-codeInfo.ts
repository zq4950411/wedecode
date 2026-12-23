import * as cheerio from "cheerio";
import {AppCodeInfo, GameCodeInfo, PathResolveInfo} from "@/typings";
import {readLocalFile} from "@/utils/fs-process";

/**
 * 获取 APP 包中主要的一些代码文件
 * @param pathInfo
 * @param opt
 * @param opt.adaptLen 小于该长度的内容认为空
 * */
export function getAppPackCodeInfo(pathInfo: PathResolveInfo, opt: { adaptLen?: number } = {}): AppCodeInfo {
  const {adaptLen = 100} = opt || {}

  function __readFile(path: string) {
    if (!path) return ''
    const content = readLocalFile(path)
    return content.length > adaptLen ? content : ''
  }

  let pageFrameHtmlCode = __readFile(pathInfo.pageFrameHtmlPath)
  if (pageFrameHtmlCode) {
    const $ = cheerio.load(pageFrameHtmlCode);
    pageFrameHtmlCode = $('script').text()
  }
  const appServiceCode = __readFile(pathInfo.appServicePath)
  const appServiceAppCode = __readFile(pathInfo.appServiceAppPath)
  return {
    appConfigJson: readLocalFile(pathInfo.appConfigJsonPath), // 配置再短也有效, 不按 adaptLen 判空
    appWxss: __readFile(pathInfo.appWxssPath),
    appService: appServiceCode,
    appServiceApp: appServiceAppCode,
    pageFrame: __readFile(pathInfo.pageFramePath),
    workers: __readFile(pathInfo.workersPath),
    pageFrameHtml: pageFrameHtmlCode,
  }
}

/**
 * 获取 GAME 包中主要的一些代码文件
 * */
export function getGamePackCodeInfo(pathInfo: PathResolveInfo): GameCodeInfo {
  // 分包的 game.js 和配置文件可能只有几十字节, 不能按长度判空
  return {
    workers: readLocalFile(pathInfo.workersPath),
    gameJs: readLocalFile(pathInfo.gameJsPath),
    appConfigJson: readLocalFile(pathInfo.appConfigJsonPath),
    subContextJs: readLocalFile(pathInfo.subContextJsPath),
  }
}
