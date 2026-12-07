/**
 * 离线冒烟测试：不启浏览器，只验证纯逻辑（签名匹配 / 删字计算 / 默认配置完整性）。
 * 客户端 bundle 是 IIFE，这里给它一个最小的 window 与 require 桩。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '../lib/client.js'), 'utf8')

const storage = new Map()
let mod = null
globalThis.window = {
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  },
  addEventListener() {},
  __ModuleLoader__: {
    load({ id, factory }) {
      const fakeReact = { createElement: (...a) => a, useState: (v) => [v, () => {}], useEffect: () => {}, useRef: (v) => ({ current: v }) }
      const req = (name) => (name === 'react' ? fakeReact : {})
      mod = factory(req)
    },
  },
}
new Function('window', 'require', 'document', src)(globalThis.window, (n) => (n === 'react' ? {} : {}), {
  createElement: () => ({}),
  querySelector: () => null,
  querySelectorAll: () => [],
  head: { appendChild() {} },
  body: { appendChild() {} },
  // 第二处假 document（工厂函数初始化用），同样补监听方法
  addEventListener() {},
  removeEventListener() {},
})

const { signatureOf, sameSignature, labelOf, computeDelete, DEFAULT_CONFIG, ACTIONS } = mod.__test
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok, extra })
}

// 1. 默认绑定覆盖了 voice / deleteChar，且动作名都在 ACTIONS 里
const ids = new Set(ACTIONS.map((a) => a.id))
check('默认配置的绑定动作都存在', Object.keys(DEFAULT_CONFIG.bindings).every((k) => ids.has(k)), Object.keys(DEFAULT_CONFIG.bindings).join(','))
check('主页键初始绑定到语音', DEFAULT_CONFIG.bindings.voice?.key === 'BrowserHome')
check('返回键初始绑定到删字', DEFAULT_CONFIG.bindings.deleteChar?.key === 'BrowserBack')

// 2. 签名匹配
const home = signatureOf({ key: 'BrowserHome', code: '', keyCode: 172 })
const back = signatureOf({ key: 'BrowserBack', code: 'BrowserBack', keyCode: 166 })
check('同一键匹配（key 相同）', sameSignature(home, { key: 'BrowserHome', code: '', keyCode: 172 }))
check('不同键不匹配', !sameSignature(home, back))
check('浏览器报 Unidentified 时退化为 keyCode', sameSignature({ key: 'Unidentified', code: '', keyCode: 588 }, { key: '', code: '', keyCode: 588 }))
check('keyCode 不同则不匹配', !sameSignature({ key: '', code: '', keyCode: 588 }, { key: '', code: '', keyCode: 589 }))

// 3. 删字
check('末尾删一个字', computeDelete('你好啊', { start: 3, end: 3 }, false) === '你好', computeDelete('你好啊', { start: 3, end: 3 }, false))
check('有选区时删选区', computeDelete('abcdef', { start: 1, end: 4 }, false) === 'aef', computeDelete('abcdef', { start: 1, end: 4 }, false))
check('空草稿不报错', computeDelete('', { start: 0, end: 0 }, false) === '')
check('中间删字（删光标前那个字符）', computeDelete('abcd', { start: 2, end: 2 }, false) === 'acd', computeDelete('abcd', { start: 2, end: 2 }, false))
check('按词删', computeDelete('hello world', { start: 11, end: 11 }, true) === 'hello ', JSON.stringify(computeDelete('hello world', { start: 11, end: 11 }, true)))
check('span 越界被夹住', computeDelete('abc', { start: 99, end: 99 }, false) === 'ab', computeDelete('abc', { start: 99, end: 99 }, false))

// 4. 标签
check('标签含 key', labelOf(home).includes('BrowserHome'), labelOf(home))


// 5. apply() 冒烟：给一个假 ctx，确认注册流程不抛异常、槽位名写对了
const registered = []
const fakeCtx = {
  effect(fn) { fn() },
  locale: { register: (ns, dict) => { if (!ns || !dict.zh) throw new Error('bad locale') } },
  slots: {
    inject(name, fn) { registered.push(name); fn() },
    register(spec) { if (!spec?.name) throw new Error('register 缺 name'); return () => {} },
  },
  get: () => ({ Switch: () => null }),
}
const fakeDocument = {
  createElement: () => ({ textContent: '', appendChild() {}, remove() {} }),
  head: { appendChild() {} },
  body: { appendChild() {} },
  querySelector: () => null,
  querySelectorAll: () => [],
  // 插件在 apply() 里挂了 visibilitychange 监听（迟到的语音转写补标点），这里补上最小实现
  addEventListener() {},
  removeEventListener() {},
}
globalThis.document = fakeDocument
const before = results.length
try {
  mod.apply(fakeCtx)
  check('apply() 不抛异常', true)
} catch (error) {
  check('apply() 不抛异常', false, String(error && error.message))
}
check('注册了 composer.dock 槽', registered.includes('conversation.composer.dock'), registered.join(','))
check('注册了 settings.general.item 槽', registered.includes('settings.general.item'))

const bad = results.filter((r) => !r.ok)
for (const r of results) console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.extra ? '   [' + r.extra + ']' : ''}`)
console.log(`\n${results.length - bad.length}/${results.length} 通过`)
process.exit(bad.length ? 1 : 0)
