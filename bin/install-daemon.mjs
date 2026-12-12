#!/usr/bin/env node
/**
 * 给最终用户装本机按键服务（remotekeyd）的 npm 入口。
 *
 *   npx --yes dsh-remote-keymap-install-daemon            装（不独占设备）
 *   npx --yes dsh-remote-keymap-install-daemon --grab     装并独占设备
 *   npx --yes dsh-remote-keymap-install-daemon --uninstall 卸载
 *
 * 为什么不直接在插件里装：
 *   浏览器安全沙箱不允许网页 JS 执行系统命令、也读不到 /dev/input。
 *   所以只能「用户在终端跑一条命令」，这个包就是那条命令背后干活的东西。
 *
 * 它会：① 把 remotekeyd.py 拷到 ~/.local/share/dsh-remote-keymap/
 *       ② 写 ~/.config/systemd/user/remotekeyd.service 并启动
 *       ③ 检查用户是否在 input 组（不在就提示命令，不代跑 sudo）
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// npm 包里脚本位于 bin/，daemon 位于 tools/；从源码直接跑时也要兼容，所以两级都找。
const HERE = dirname(fileURLToPath(import.meta.url))
const DAEMON_SRC = [
  join(HERE, 'remotekeyd.py'),              // 万一被平铺
  join(HERE, '..', 'tools', 'remotekeyd.py'), // npm 包与源码的标准位置
].find((p) => existsSync(p))
const NAME = 'dsh-remote-keymap'
const HOME_DIR = join(homedir(), '.local', 'share', NAME)
const LOG_DIR = join(homedir(), '.dsh-remote-keymap', 'logs')
const BIN = join(HOME_DIR, 'remotekeyd.py')
const UNIT_DIR = join(homedir(), '.config', 'systemd', 'user')
const UNIT = join(UNIT_DIR, 'remotekeyd.service')

const argv = process.argv.slice(2)
const has = (f) => argv.includes(f)
const val = (f, d) => {
  const i = argv.indexOf(f)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}

const say = (m) => console.log(m)
const die = (m) => { console.error(`✘ ${m}`); process.exit(1) }

if (has('-h') || has('--help')) {
  say(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ ?\* ?/gm, '').trim())
  process.exit(0)
}

if (process.platform !== 'linux') die(`只支持 Linux（读 /dev/input 需要它）。当前：${process.platform}`)

const PORT = val('--port', '8941')
const GRAB = has('--grab')

// ── 卸载 ────────────────────────────────────────────────────────────
if (has('--uninstall')) {
  say('卸载本机按键服务…')
  spawnSync('systemctl', ['--user', 'stop', 'remotekeyd.service'], { stdio: 'ignore' })
  spawnSync('systemctl', ['--user', 'disable', 'remotekeyd.service'], { stdio: 'ignore' })
  if (existsSync(UNIT)) rmSync(UNIT, { force: true })
  spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' })
  if (existsSync(HOME_DIR)) rmSync(HOME_DIR, { recursive: true, force: true })
  say(`✔ 已卸载（日志保留在 ${LOG_DIR}，不需要可自行删除）`)
  say(`  想把用户移出 input 组：sudo gpasswd -d "${userInfo().username}" input`)
  process.exit(0)
}

// ── 前置检查 ────────────────────────────────────────────────────────
const py = spawnSync('python3', ['--version'], { encoding: 'utf8' })
if (py.status !== 0) die('缺 python3，请先装： sudo apt install python3')
if (!DAEMON_SRC) die(`包里没找到 remotekeyd.py（找过 ${HERE} 和 ${join(HERE, '..', 'tools')}）`)

// ── 拷贝 daemon ─────────────────────────────────────────────────────
mkdirSync(HOME_DIR, { recursive: true })
mkdirSync(LOG_DIR, { recursive: true })
copyFileSync(DAEMON_SRC, BIN)
say(`✔ 已装到 ${BIN}`)

// ── input 组 ────────────────────────────────────────────────────────
let groups = ''
try { groups = execFileSync('id', ['-nG'], { encoding: 'utf8' }) } catch { /* 忽略 */ }
if (!groups.split(/\s+/).includes('input')) {
  console.warn('⚠ 当前用户不在 input 组，读不到 /dev/input。请执行（需要密码）：')
  say(`    sudo usermod -aG input "${userInfo().username}"`)
  say('  执行完**注销重新登录**（或重启）才生效。')
} else {
  say('✔ 当前用户已在 input 组')
}

if (has('--no-systemd')) {
  say('')
  say('已跳过 systemd。手动启动：')
  say(`  python3 ${BIN} --port ${PORT}`)
  process.exit(0)
}

// ── systemd 用户单元 ────────────────────────────────────────────────
const systemctl = spawnSync('systemctl', ['--version'], { encoding: 'utf8' })
if (systemctl.status !== 0) die('没有 systemctl，请加 --no-systemd 手动装')

mkdirSync(UNIT_DIR, { recursive: true })
writeFileSync(UNIT, `[Unit]
Description=Remote key daemon (Chromecast remote -> browser keys)
After=graphical-session.target

[Service]
Type=simple
# sg input：已运行的进程不会自动获得新组身份，这里显式用 input 组启动
ExecStart=/usr/bin/sg input -c "/usr/bin/python3 ${BIN} --port ${PORT}${GRAB ? ' --grab' : ''}"
Restart=always
RestartSec=3
StandardOutput=append:${LOG_DIR}/remotekeyd.log
StandardError=append:${LOG_DIR}/remotekeyd.log

[Install]
WantedBy=default.target
`)

spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'inherit' })
spawnSync('systemctl', ['--user', 'enable', 'remotekeyd.service'], { stdio: 'ignore' })
spawnSync('systemctl', ['--user', 'restart', 'remotekeyd.service'], { stdio: 'inherit' })

// 等 1 秒再看状态
await new Promise((r) => setTimeout(r, 1000))
const active = spawnSync('systemctl', ['--user', 'is-active', '--quiet', 'remotekeyd.service'])
if (active.status !== 0) {
  console.warn('⚠ 服务没起来，最近日志：')
  const log = join(LOG_DIR, 'remotekeyd.log')
  if (existsSync(log)) say(readFileSync(log, 'utf8').split('\n').slice(-15).join('\n'))
  say('  手动排查： systemctl --user status remotekeyd')
  process.exit(1)
}
say('✔ 服务已启动，并设为开机自启')
say('')

try {
  const res = await fetch(`http://127.0.0.1:${PORT}/healthz`)
  const body = await res.text()
  say(`健康检查： ${body.slice(0, 200)}`)
} catch {
  console.warn(`(暂时没响应，看日志： tail -20 ${join(LOG_DIR, 'remotekeyd.log')})`)
}

say('')
say('下一步：回到 DSH 设置页 →「遥控器按键映射」→ 把「按键来源」选成「本机服务」。')
say('不需要重启 DSH。')
if (!GRAB) {
  say('')
  say('提示：本脚本默认没有独占设备。若按键仍被别处抢走，可加 --grab 重装：')
  say(`  npx --yes ${NAME}-install-daemon --grab`)
  say('（--grab 会独占遥控器设备；抓错设备可能让键盘失灵，随时可 --uninstall 撤销）')
}
