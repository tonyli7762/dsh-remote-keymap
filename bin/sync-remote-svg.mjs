#!/usr/bin/env node
/**
 * 把 docs/remote-keys.svg 内联进 lib/client.js（设置面板里的「遥控器按键对照」用它）。
 *
 * 为什么要这个脚本：客户端插件是**单文件**加载（window.__ModuleLoader__.load），
 * 没法在运行时 require 别的文件；但美术源文件又必须是一个独立、可预览的 .svg。
 * 所以用「一处源文件 + 注入标记」的办法避免两份拷贝走样。
 *
 * 用法：改完 docs/remote-keys.svg 后跑 `node bin/sync-remote-svg.mjs`
 *      `--check` 只检查是否同步（CI / 提交前用），不同步时退出码 1。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SVG_PATH = join(ROOT, 'docs/remote-keys.svg')
const CLIENT_PATH = join(ROOT, 'lib/client.js')
const START = '/* <remote-svg> 由 bin/sync-remote-svg.mjs 从 docs/remote-keys.svg 生成，不要手改 */'
const END = '/* </remote-svg> */'

const svg = readFileSync(SVG_PATH, 'utf8')
  // 声明里的换行/缩进对渲染没意义，压一遍省体积
  .replace(/>\s+</g, '><')
  .trim()

const client = readFileSync(CLIENT_PATH, 'utf8')
const startAt = client.indexOf(START)
const endAt = client.indexOf(END)
if (startAt < 0 || endAt < 0) {
  console.error('lib/client.js 里找不到 <remote-svg> 注入标记')
  process.exit(2)
}

const next = `${client.slice(0, startAt + START.length)}\n  const REMOTE_SVG = ${JSON.stringify(svg)}\n  ${END}${client.slice(endAt + END.length)}`
const check = process.argv.includes('--check')

if (next === client) {
  console.log(`已同步（SVG ${svg.length} B）`)
  process.exit(0)
}
if (check) {
  console.error('lib/client.js 里的 REMOTE_SVG 与 docs/remote-keys.svg 不一致，请跑 node bin/sync-remote-svg.mjs')
  process.exit(1)
}
writeFileSync(CLIENT_PATH, next)
console.log(`已写入 lib/client.js（SVG ${svg.length} B）`)
