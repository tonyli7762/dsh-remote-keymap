/**
 * 遥控器按键日志服务（排错用）。
 * 插件在「观察模式」打开时，把每次 keydown 的 key/code/keyCode POST 到这里，
 * 追加写入同目录的 keylog.jsonl，agent 直接读文件就知道遥控器到底发了什么。
 *
 * 只监听 127.0.0.1:8940，只接受 POST /key，其它一律 404。
 */
import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'

const PORT = Number(process.env.KEYLOG_PORT ?? 8940)
const LOG = process.env.KEYLOG_FILE ?? '/home/li/harness-test/dsh-remote-keymap/tools/keylog.jsonl'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ ok: true, log: LOG }))
  }
  if (req.method !== 'POST' || !req.url?.startsWith('/key')) {
    res.writeHead(404, cors)
    return res.end('not found')
  }
  let body = ''
  req.on('data', (chunk) => {
    body += chunk
    if (body.length > 8000) req.destroy()
  })
  req.on('end', () => {
    try {
      const data = JSON.parse(body || '{}')
      const line = JSON.stringify({ at: new Date().toISOString(), ...data })
      appendFileSync(LOG, line + '\n')
      res.writeHead(204, cors)
      res.end()
    } catch (error) {
      res.writeHead(400, cors)
      res.end(String(error))
    }
  })
}).listen(PORT, '127.0.0.1', () => {
  console.log(`[keylog] listening on 127.0.0.1:${PORT}, log=${LOG}`)
})
