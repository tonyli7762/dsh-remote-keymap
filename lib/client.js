/**
 * dsh-remote-keymap — 浏览器端。
 *
 * 作用：把「遥控器 / 手柄 / 小键盘」的按键映射成 DSH 网页里的动作。
 * 默认给了两个开箱可用的绑定（主页键=语音输入、返回键=删一个字），其余键可以在设置页里
 * 一个一个「按一下学习」绑上去 —— 因为浏览器拿到的 key/code 和 Linux 的 keycode 不是一回事，
 * 硬编码猜测不可靠，让用户按键学习才是稳的。
 *
 * 三个技术前提（都在官方插件里核实过，见 dsh-client-ui-conversation 的 slots 契约）：
 *  1. 任何 session 作用域的槽位占用者都能拿到 `{ useInput, inputActions }`
 *     （SessionStandardProps）；本插件挂在 `conversation.composer.dock`（list 槽，可共占）。
 *  2. `inputActions` 提供 captureInsertion() / insertText() / setDraft() / submit()，
 *     足够做「删字 / 清空 / 换行 / 发送 / 插入文本」，不需要碰 Lexical 内部。
 *  3. 语音输入按钮属于官方语音插件，它没有对外暴露「开始录音」的接口，
 *     所以这里用「点它的按钮」的方式触发（选择器可配置，设置页能现场检测）。
 *
 * ⚠ 本文件必须整体包在 `window.__ModuleLoader__.load({id, factory})` 里：
 * 客户端 bundle 是 IIFE 逐个加载的，写顶层 `exports` 会撞上页面全局。
 *
 * @module dsh-remote-keymap/client
 */
window.__ModuleLoader__.load({ id: `dsh-remote-keymap`, factory: (require) => {
  const CHANNEL = 'dsh-remote-keymap'
  const DAEMON_URL = 'http://127.0.0.1:8941/events'
  // daemon 通道的读取进度（seq/boot）持久化位置，见 readDaemonState()
  const DAEMON_STATE_KEY = 'dsh-remote-keymap.daemon-state'
  const CONFIG_KEY = 'dsh-remote-keymap.config.v1'

  /** 中文词典（英文兜底）。 */
  const en = {
    title: `Remote key mapping`,
    description: `Turn the buttons on a remote, gamepad or keypad into actions in the web UI. Three steps:`,
    step1: `Pick a key source —`,
    step2: `Find the action below, click Learn, then press the button once.`,
    step3: `Go back to the chat and press that button.`,
    voiceSection: `Voice key`,
    advanced: `Advanced / troubleshooting`,
    remoteDiagram: `Remote button chart (built-in key numbers)`,
    remoteDiagramHint: `Numbers are the button's built-in key code (Linux keycode). The mic button sends no key event at all — bind any other button as the voice key.`,
    enabled: `Enable mapping`,
    enabledHint: `When off, every key keeps the browser default behaviour`,
    voiceMode: `Voice key behaviour`,
    voiceHold: `Push to talk (release to stop)`,
    voiceToggle: `Press to start / press again to stop`,
    bindings: `Bindings`,
    action: `Action`,
    currentKey: `Current key`,
    learn: `Learn`,
    learning: `Press the key now…`,
    learnCancelled: `Cancelled, nothing bound`,
    learnTypingKey: `(this key is used for typing, so typing may be swallowed)`,
    learnBadKey: `This key name is unreliable (input method placeholder, 229) — press the remote key again`,
    deadKey: `invalid binding (never matches) — click 清除`,
    learnBound: (name, key) => `Bound “${name}” ← ${key} · click to undo`,
    learnUndone: `Undone`,
    learnBanner: (name) => `Waiting for a key for “${name}” — press it on the remote, or press Esc to cancel`,
    learnHint: `You have 20 seconds to press the key; Esc cancels.`,
    typingKey: `typing key`,
    scan: `Key scanner`,
    source: `Key source`,
    sourceBrowser: `Browser (default, no install)`,
    sourceDaemon: `Local service (accurate, needs remotekeyd)`,
    autoPunct: `Punctuation after voice`,
    autoPunctHint: `added when dictation stops (skipped if it already ends with punctuation)`,
    punctFullStop: `。 full stop`,
    punctComma: `， comma`,
    punctQuestion: `？ question`,
    punctExclaim: `！ exclamation`,
    punctNone: `none`,
    sourceHint: `In browser mode the input method swallows most remote keys. Switch here after installing the local service.`,
    daemonDown: `Local key service not reachable: start remotekeyd on 127.0.0.1:8941`,
    scanStart: `Scan keys (15s)`,
    scanHint: `Scanning… press every button on the remote once`,
    scanEmpty: `Nothing captured yet`,
    scanCopy: `Copy result`,
    scanCount: (n) => `${n} keys captured`,
    conflictBanner: (list) => `⚠ These keys are normal typing keys but are bound to actions, so typing triggers them: ${list}`,
    clearConflicts: `Clear these bindings`,
    clear: `Clear`,
    unbound: `Not bound`,
    diag: `Diagnostics`,
    lastKey: `Last key received`,
    noKeyYet: `No key yet — press the remote while this page is open`,
    findVoice: `Find voice button`,
    findVoiceOk: `Found`,
    findVoiceFail: `Not found — try another selector`,
    voiceNotReady: `Voice input is still preparing (models downloading). Open the voice plugin once to finish setup.`,
    voiceSelectors: `Voice button selectors (one per line)`,
    insertText: `Text inserted by the "Insert text" action`,
    reset: `Restore defaults`,
    saved: `Saved`,
    scrollBody: `No scrollable message area found`,
    noComposer: `No composer is available right now`,
    acted: `Done`,
    keyHint: `Tip: leave the D-pad and volume keys unbound, otherwise they interfere with typing and system volume.`,
  }

  /** 界面上用哪套文案：宿主语言优先，其次浏览器语言，中文以外一律英文。 */
  function pickDict() {
    const lang = String(
      (typeof document !== 'undefined' && (document.documentElement?.lang || document.body?.dataset?.lang)) ||
        (typeof navigator !== 'undefined' ? navigator.language : '') ||
        '',
    ).toLowerCase()
    return lang.startsWith('zh') || lang === '' ? zh : en
  }

  const zh = {
    title: `遥控器按键映射`,
    description: `把遥控器、手柄或小键盘上的按键变成网页里的动作，三步就能用：`,
    step1: `选按键来源 ——`,
    step2: `在下面的表里找到要用的动作，点「学习」，再按一下遥控器上的那个键。`,
    step3: `回到对话页按一下这个键试试。想换键，再点一次「学习」重新按即可。`,
    voiceSection: `语音键`,
    advanced: `高级 / 排错`,
    remoteDiagram: `遥控器按键对照（内置按键编号）`,
    remoteDiagramHint: `图上的数字是按键的「内置编号」（Linux keycode），和表格里「当前按键」那一列不是一回事：绑键后显示的是浏览器收到的键名（BrowserHome 之类）。语音键不发任何键盘事件，只能用别的键代替。`,
    enabled: `启用映射`,
    enabledHint: `关掉后所有按键都按浏览器的默认行为处理`,
    voiceMode: `语音键行为`,
    voiceHold: `按住说话（松开结束）`,
    voiceToggle: `按一下开始 / 再按一下结束`,
    bindings: `按键绑定`,
    action: `动作`,
    currentKey: `当前按键`,
    learn: `学习`,
    learning: `请按那个键…`,
    learnCancelled: `已取消，没有绑定`,
    learnTypingKey: `（这个键平时用来打字，绑上后打字可能被吞）`,
    learnBound: (name, key) => `已绑定「${name}」← ${key} · 点这里撤销`,
    learnUndone: `已撤销`,
    learnBanner: (name) => `正在等待按键：「${name}」——按遥控器上那个键，或按 Esc 取消`,
    learnHint: `20 秒内按一次要绑的键；按 Esc 取消。`,
    typingKey: `打字键`,
    scan: `按键扫描`,
    source: `按键来源`,
    sourceBrowser: `浏览器（默认，免安装）`,
    sourceDaemon: `本机服务（更准，需先装 remotekeyd）`,
    autoPunct: `语音结束后补标点`,
    autoPunctHint: `识别完成时自动补上（结尾已有标点则不补）`,
    punctFullStop: `。句号`,
    punctComma: `，逗号`,
    punctQuestion: `？问号`,
    punctExclaim: `！叹号`,
    punctNone: `不补`,
    sourceHint: `浏览器模式下输入法会把遥控器多数按键吃掉（只报 229），返回键还会变成退格删字。装了本机服务后切到这里，键名永远准确。`,
    daemonDown: `本机按键服务没连上：请确认 remotekeyd 已启动（127.0.0.1:8941）`,
    scanStart: `扫描按键（15 秒）`,
    scanHint: `扫描中…请把遥控器上的键各按一遍`,
    scanEmpty: `还没捕获到按键`,
    scanCopy: `复制结果`,
    scanCount: (n) => `已捕获 ${n} 个键`,
    conflictBanner: (list) => `⚠ 这些键本来是平时打字的键，却被绑成了动作，打字时会误触发：${list}`,
    clearConflicts: `清除这些绑定`,
    clear: `清除`,
    unbound: `未绑定`,
    diag: `诊断`,
    lastKey: `最近一次按键`,
    noKeyYet: `还没收到按键（先在这一页按一下遥控器）`,
    findVoice: `检测语音按钮`,
    findVoiceOk: `找到了`,
    findVoiceFail: `没找到，换个选择器`,
    voiceNotReady: `语音还没准备好（模型在下载）。先打开一次语音输入插件完成准备，再按遥控器。`,
    voiceSelectors: `语音按钮选择器（每行一个）`,
    insertText: `「插入文本」动作要插入的内容`,
    reset: `恢复默认`,
    saved: `已保存`,
    scrollBody: `找不到可滚动的消息区`,
    noComposer: `当前没有可用的输入框`,
    acted: `已执行`,
    keyHint: `提示：方向键、音量键建议保持「不处理」，否则会干扰正常打字和系统音量。`,
  }

  /** 当前语言对应的文案表（懒加载：每次取用都按当前语言判断）。 */
  const DICT = new Proxy({}, { get: (_, key) => pickDict()[key] })

  /** 可用动作。`repeat` 为 true 的允许按住连发（删字就需要）。 */
  const ACTIONS = [
    { id: 'voice', zh: `语音输入（触发语音插件）`, en: `Voice input`, repeat: false },
    { id: 'deleteChar', zh: `删除一个字符`, en: `Delete one character`, repeat: true },
    { id: 'deleteWord', zh: `删除一个词`, en: `Delete one word`, repeat: true },
    { id: 'deleteLine', zh: `清空整段草稿`, en: `Clear the draft`, repeat: false },
    { id: 'send', zh: `发送消息`, en: `Send message`, repeat: false },
    { id: 'newline', zh: `换行`, en: `New line`, repeat: false },
    { id: 'copy', zh: `复制草稿`, en: `Copy draft`, repeat: false },
    { id: 'focus', zh: `聚焦输入框`, en: `Focus composer`, repeat: false },
    { id: 'insert', zh: `插入一段文本`, en: `Insert text`, repeat: false },
    { id: 'caretLeft', zh: `光标左移一格`, en: `Caret left`, repeat: true },
    { id: 'caretRight', zh: `光标右移一格`, en: `Caret right`, repeat: true },
    { id: 'caretWordLeft', zh: `光标左移一个词`, en: `Caret word left`, repeat: true },
    { id: 'caretWordRight', zh: `光标右移一个词`, en: `Caret word right`, repeat: true },
    { id: 'scrollUp', zh: `消息区向上翻`, en: `Scroll up`, repeat: true },
    { id: 'scrollDown', zh: `消息区向下翻`, en: `Scroll down`, repeat: true },
  ]

  /**
   * 默认绑定。
   * 主页键/返回键的值来自实测：Chromecast 遥控器在 Linux 下是 KEY_BROWSER_HOME(172) / KEY_BACK(158)，
   * 浏览器里通常表现为 `BrowserHome` / `BrowserBack`。其余键（含 588/589/426 这类厂商码）
   * 浏览器认不认不确定，所以默认留空，让用户在设置页按一下学习。
   */
  /**
   * 把按键信息 POST 到本机日志服务（127.0.0.1:8940），排错时 agent 直接读文件。
   * 只上报「非打字键」（key 长度 ≠ 1），不记录用户正常输入的字母/数字。
   */
  function postKey(sig, extra = {}) {
    try {
      fetch('http://127.0.0.1:8940/key', {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: sig.key, code: sig.code, keyCode: sig.keyCode, repeat: Boolean(extra.repeat), phase: extra.phase ?? 'down' }),
      }).catch(() => {})
    } catch {
      /* 服务没开就算了 */
    }
  }

  /** 最近一次输入法上屏时间（毫秒），用于躲开上屏后紧跟的那次 keydown。 */
  let lastCompositionEnd = 0

  const DEFAULT_CONFIG = {
    observe: true,
    source: 'browser',
    enabled: true,
    voiceMode: 'toggle',
    autoPunct: '。',
    ignoreRepeat: true,
    insertText: '你好',
    // 只放「开始录音」类的选择器。停止按钮由 findStopButton 自己认（内置 STOP 正则 + 同名选择器），
    // 写在这里既用不上，又会让用户以为删掉它就不能停止录音。
    voiceSelectors: [
      'button[aria-label="开始录音"]',
      'button[aria-label="打开语音输入引导"]',
      'button[aria-label="Open voice input setup"]',
      'button[aria-label="听写"]',
      'button[aria-label="Dictate"]',
      'button[aria-label="语音输入"]',
      '[data-voice-input-trigger]',
    ],
    bindings: {
      voice: { key: 'BrowserHome', code: '', keyCode: 172 },
      deleteChar: { key: 'BrowserBack', code: '', keyCode: 166 },
    },
  }

  //#region 纯函数（可测）
  /**
   * 把一次 KeyboardEvent 归一成可存盘的签名。
   * @param ev 浏览器事件（或同形状对象）
   */
  function signatureOf(ev) {
    return {
      key: String(ev.key ?? ''),
      code: String(ev.code ?? ''),
      keyCode: Number(ev.keyCode ?? 0) || 0,
      // 修饰键必须一起记：否则绑了 Enter 之后，Shift+Enter（用户习惯的换行）会被误当成发送
      shift: Boolean(ev.shiftKey),
      ctrl: Boolean(ev.ctrlKey),
      alt: Boolean(ev.altKey),
      meta: Boolean(ev.metaKey),
    }
  }

  /** 两个签名的修饰键是否一致（旧配置里没有这些字段时按"没按修饰键"算）。 */
  function sameModifiers(a, b) {
    return Boolean(a?.shift) === Boolean(b?.shift) && Boolean(a?.ctrl) === Boolean(b?.ctrl) && Boolean(a?.alt) === Boolean(b?.alt) && Boolean(a?.meta) === Boolean(b?.meta)
  }

  /** 读当前草稿（优先正文可编辑区）。 */
  function readDraft() {
    const el = document.querySelector('[contenteditable="true"]')
    return el ? String(el.innerText ?? '') : ''
  }

  const END_PUNCT = /[。，、！？；：…·.,!?;:]\s*$/

  /** 结尾已经有标点就不再补，避免「。。」。 */
  function needsPunct(text, mark) {
    if (!text || !text.trim()) return false
    if (END_PUNCT.test(text)) return false
    return Boolean(mark)
  }

  /** 在光标处插入一个标点（光标通常停在刚识别出来的文字末尾）。 */
  function insertPunct(mark) {
    const el = document.querySelector('[contenteditable="true"]')
    if (!el) return false
    const text = String(el.innerText ?? '')
    if (!needsPunct(text, mark)) return false
    const sel = window.getSelection()
    const inside = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode))
    el.focus()
    if (!inside || !sel || !sel.rangeCount) {
      const r = document.createRange()
      r.selectNodeContents(el)
      r.collapse(false)
      sel.removeAllRanges()
      sel.addRange(r)
    }
    return document.execCommand('insertText', false, mark)
  }

  /** 这个键平时是不是用来打字的（字母/数字/标点/空格）——绑上会吞掉正常输入，需要提醒。 */
  function isTypingKey(sig) {
    return typeof sig?.key === 'string' && sig.key.length === 1
  }

  /**
   * 两个签名是否指同一个键。
   * 优先比 key+code（最精确）；key 为空（浏览器报 Unidentified）时退化成比 keyCode。
   */
  /** 占位键（输入法劫持时浏览器给的假键名）：绑了也不会再生效。 */
  function isDeadKey(sig) {
    return Boolean(sig) && (sig.keyCode === 229 || sig.key === 'Process' || sig.key === 'Unidentified')
  }

  function sameSignature(a, b) {
    if (!a || !b) return false
    if (!sameModifiers(a, b)) return false
    const aKey = a.key && a.key !== 'Unidentified' ? a.key : ''
    const bKey = b.key && b.key !== 'Unidentified' ? b.key : ''
    if (aKey && bKey && aKey === bKey) {
      // 同一 key 但 code 明确不同 → 不是同一个键（例如左右 Shift）。
      // 但 NumpadEnter / Enter、Left/Right 这类只是物理位置不同，算同一个键：
      // 本机服务把手柄/遥控器的 OK 报成 Enter/NumpadEnter，用户用键盘绑的却是 Enter/Enter。
      if (a.code && b.code) {
        const norm = (c) => String(c).replace(/Numpad/i, '').replace(/Left|Right/, '')
        return a.code === b.code || norm(a.code) === norm(b.code)
      }
      return true
    }
    if (a.keyCode && b.keyCode) return a.keyCode === b.keyCode
    return false
  }

  /** 人看的按键名。 */
  /** 动作名按当前语言取（ACTIONS 里每条都自带 zh / en）。 */
  function actionLabel(act) {
    return pickDict() === zh ? act.zh : act.en
  }

  function labelOf(sig) {
    if (!sig) return ''
    const parts = []
    const mods = [sig.ctrl ? 'Ctrl' : '', sig.alt ? 'Alt' : '', sig.shift ? 'Shift' : '', sig.meta ? 'Meta' : ''].filter(Boolean)
    if (mods.length && sig.key && sig.key !== 'Unidentified') parts.push(`${mods.join('+')}+${sig.key}`)
    else if (sig.key && sig.key !== 'Unidentified') parts.push(sig.key)
    if (sig.code && sig.code !== sig.key) parts.push(`code=${sig.code}`)
    if (sig.keyCode) parts.push(`keyCode=${sig.keyCode}`)
    return parts.length ? parts.join('  ') : `(keyCode ${sig.keyCode})`
  }

  /**
   * 算「删掉光标前 n 个字符」之后的新草稿。
   * @param draft 当前草稿全文
   * @param span captureInsertion() 给的选区
   * @param word true 时按词删（删到上一个空白）
   */
  function computeDelete(draft, span, word) {
    const text = String(draft ?? '')
    const start = Math.max(0, Math.min(Number(span?.start ?? text.length), text.length))
    const end = Math.max(start, Math.min(Number(span?.end ?? start), text.length))
    if (end > start) return text.slice(0, start) + text.slice(end)
    if (start === 0) return text
    let cut = start - 1
    if (word) {
      while (cut > 0 && /\s/.test(text[cut - 1] ?? '')) cut -= 1
      while (cut > 0 && !/\s/.test(text[cut - 1] ?? '')) cut -= 1
    }
    return text.slice(0, cut) + text.slice(start)
  }
  //#endregion

  //#region 配置存储
  function clone(value) {
    return JSON.parse(JSON.stringify(value))
  }

  function loadConfig() {
    try {
      const raw = window.localStorage.getItem(CONFIG_KEY)
      if (!raw) return clone(DEFAULT_CONFIG)
      const parsed = JSON.parse(raw)
      const merged = {
        ...clone(DEFAULT_CONFIG),
        ...parsed,
        bindings: { ...clone(DEFAULT_CONFIG.bindings), ...(parsed.bindings ?? {}) },
      }
      // 老版本把「停止」类选择器写进了 voiceSelectors，现已由 findStopButton 内置处理，读进来时清掉
      if (Array.isArray(merged.voiceSelectors)) {
        merged.voiceSelectors = merged.voiceSelectors.filter((sel) => !/停止|stop/i.test(sel))
      }
      return merged
    } catch {
      return clone(DEFAULT_CONFIG)
    }
  }

  function saveConfig(config) {
    try {
      window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
    } catch {
      /* 隐私模式下写不进去就算了，本次会话仍生效 */
    }
  }

  /** 极小的 pub/sub，让「按键组件」和「设置页」共享同一份配置与诊断信息。 */
  const store = {
    config: loadConfig(),
    lastKey: null,
    voiceProbe: null,
    listeners: new Set(),
    get() {
      return this.config
    },
    /** @param next 新配置（会落盘并通知订阅者） */
    set(next) {
      this.config = next
      saveConfig(next)
      this.emit()
    },
    /** @param info 诊断信息（不落盘） */
    note(patch) {
      Object.assign(this, patch)
      this.emit()
    },
    emit() {
      for (const fn of this.listeners) {
        try {
          fn()
        } catch {
          /* 订阅者自己报错不影响别人 */
        }
      }
    },
    subscribe: (fn) => {
      store.listeners.add(fn)
      return () => store.listeners.delete(fn)
    },
    snapshot: () => store,
  }
  //#endregion

  //#region DOM 小工具
  /** 聚焦会话输入框（Lexical 的 contenteditable）。 */
  function focusComposer() {
    const el = document.querySelector('[contenteditable="true"]')
    if (!el) return false
    el.focus()
    return true
  }

  /** 找最大的可滚动容器（消息列表），用于「上下翻」。 */
  /**
   * 找「消息区」的滚动容器。
   * 判据（2026-12-06 实测定）：真正的消息列表是 overflow-y:auto 且 scrollHeight 远大于 clientHeight 的元素；
   * 而页面根节点常有 overflow-y:clip + 轻微溢出，按面积取最大会取到它 —— 对它 scrollBy 毫无效果。
   */
  function findScrollBody() {
    const candidates = []
    for (const el of document.querySelectorAll('div,section,main,ul')) {
      const overflowY = getComputedStyle(el).overflowY
      if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') continue
      const room = el.scrollHeight - el.clientHeight
      if (room < 120) continue
      if (!el.getClientRects().length) continue
      candidates.push({ el, room, messages: el.querySelectorAll('[data-message-id],[class*=message],[class*=Message]').length })
    }
    if (!candidates.length) return null
    // 优先「装了很多消息条」的容器；再按可滚动高度；最后按面积
    candidates.sort((a, b) => {
      if (a.messages !== b.messages) return b.messages - a.messages
      if (a.room !== b.room) return b.room - a.room
      return b.el.clientWidth * b.el.clientHeight - a.el.clientWidth * a.el.clientHeight
    })
    return candidates[0].el
  }

  /**
   * 找语音输入按钮。
   * 语音插件没暴露 API，只能点它的按钮；选择器可在设置页配置并现场检测。
   */
  function findVoiceButton(selectors) {
    for (const sel of selectors ?? []) {
      if (!sel || !sel.trim()) continue
      // 「停止」类的选择器归 findStopButton 管，这里跳过——
      // 否则默认选择器里的「停止并识别」会被当成「开始」按钮，第二次按主页键就永远停不下来。
      if (/停止|stop/i.test(sel)) continue
      try {
        // 必须用 querySelectorAll 并逐个看可见性：页面上可能同时存在一个隐藏的旧按钮
        // （例如设置面板里那个）和一个真正在用的按钮，querySelector 只会返回文档里第一个，
        // 点到隐藏按钮 = 什么都没发生（真机验证时抓到的 bug）。
        for (const el of document.querySelectorAll(sel.trim())) {
          if (el.getClientRects().length > 0) return el
        }
      } catch {
        /* 选择器写错就跳过 */
      }
    }
    // 兜底：只认「整串就是这几个词」的按钮——曾经因为用包含匹配，把侧边栏里
    // 「会话“语音输入插件”的操作」这种按钮当成了麦克风（真机验证时抓到的 bug）
    const EXACT = /^(开始录音|听写|语音输入|打开语音输入引导|Dictate|Voice input|Start recording|Open voice input setup)$/i
    for (const el of document.querySelectorAll('button,[role="button"]')) {
      if (el.disabled) continue
      if (el.closest('nav,[role="navigation"],aside,[role="menu"]')) continue
      if (el.getClientRects().length === 0) continue
      const label = String(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '').trim()
      if (EXACT.test(label)) return el
    }
    return null
  }

  /**
   * 按 aria-label / 标题 / 文本 精确匹配一个可见按钮。
   * 官方语音插件在不同阶段会换按钮文案，用它来在中间态里找到「重新录音」这类按钮。
   */
  function findButtonByLabel(labels) {
    const wanted = new Set(labels.map((s) => String(s).trim()))
    if (!wanted.size) return null
    for (const el of document.querySelectorAll('button,[role="button"]')) {
      if (el.disabled) continue
      if (el.closest('nav,[role="navigation"],aside,[role="menu"]')) continue
      if (el.getClientRects().length === 0) continue
      const label = String(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '').trim()
      if (wanted.has(label)) return el
    }
    return null
  }

  /**
   * 找「停止录音」按钮。
   * 官方语音插件一开始录音就把麦克风按钮换成「停止并转写」，所以再按一次必须找这个，
   * 否则第二次按只会点空气（真机验证时抓到的 bug）。
   */
  function findStopButton(selectors) {
    const STOP = /^(停止.*|结束录音|Stop.*|End recording)$/i
    const stopSelectors = [
      'button[aria-label="停止并识别"]',
      'button[aria-label^="停止"]',
      'button[aria-label="停止并转写"]',
      'button[aria-label="停止录音"]',
      ...(selectors ?? []).filter((sel) => typeof sel === 'string' && /停止/.test(sel)),
    ]
    for (const sel of stopSelectors) {
      if (!sel || !sel.trim()) continue
      try {
        for (const el of document.querySelectorAll(sel.trim())) {
          if (el.getClientRects().length > 0) return el
        }
      } catch {
        /* 选择器写错就跳过 */
      }
    }
    for (const el of document.querySelectorAll('button,[role="button"]')) {
      if (el.disabled) continue
      if (el.closest('nav,[role="navigation"],aside,[role="menu"]')) continue
      if (el.getClientRects().length === 0) continue
      const label = String(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '').trim()
      if (STOP.test(label)) return el
    }
    return null
  }

  /** 当前聚焦的可编辑元素（Lexical 的 contenteditable）。 */
  function activeEditable() {
    const el = document.activeElement
    if (el && el.getAttribute?.('contenteditable') === 'true') return el
    return null
  }

  /**
   * 用浏览器原生的编辑命令改草稿。
   *
   * 比 setDraft() 更贴近「用户在打字」：走 execCommand 会触发真实 input 事件，
   * Lexical 自己会同步状态，不会把 @文件 / 命令 chip 展开成纯文字。
   * 代价是需要编辑器处于聚焦状态，所以在没聚焦时先聚焦、把光标放到末尾。
   *
   * @param kind 'delete' | 'deleteWord' | 'clear' | 'newline' | 'insert'
   * @param text kind==='insert' 时要插入的文本
   * @returns 是否真的改动了内容
   */
  /**
   * 移动输入框里的光标。
   * 用原生 Selection.modify（Chrome 支持），它改的是真实 DOM 选区，
   * Lexical 会通过 selectionchange 同步，不会像 setDraft 那样把 @文件/命令 chip 展开成纯文字。
   */
  function moveCaret(direction, unit) {
    const el = document.querySelector('[contenteditable="true"]')
    if (!el) return false
    el.focus()
    const sel = window.getSelection()
    if (!sel) return false
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) {
      // 光标不在输入框里：先放到末尾，再按 direction 退
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      sel.removeAllRanges()
      sel.addRange(range)
      if (direction === 'backward') {
        try {
          sel.modify('move', 'backward', unit)
        } catch {
          /* 不支持就算了，至少光标在末尾 */
        }
      }
      return true
    }
    try {
      // 注意：静态的 Selection.modify 不存在，只有 getSelection() 实例上才有（Chrome 实测）
      sel.modify('move', direction, unit)
      return true
    } catch {
      return false
    }
  }

  function editViaCommand(kind, text) {
    let el = activeEditable()
    if (!el) {
      const composer = document.querySelector('[contenteditable="true"]')
      if (!composer) return false
      composer.focus()
      try {
        const range = document.createRange()
        range.selectNodeContents(composer)
        range.collapse(false)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      } catch {
        /* 选不了就按默认光标位置来 */
      }
      el = composer
    }

    const snapshot = () => el.innerText ?? ''
    const before = snapshot()

    if (kind === 'clear' && el.isContentEditable) {
      try {
        const range = document.createRange()
        range.selectNodeContents(el)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      } catch {
        /* ignore */
      }
      document.execCommand('delete')
      return snapshot() !== before
    }

    if (kind === 'newline') {
      // insertLineBreak 在 Lexical 里是软换行；不行就退回 insertText('\n')
      document.execCommand('insertLineBreak') || document.execCommand('insertText', false, '\n')
      return true
    }

    if (kind === 'insert') {
      document.execCommand('insertText', false, String(text ?? ''))
      return true
    }

    if (kind === 'deleteWord') {
      // 原生没有「删一个词」，退化成连删几个字符，遇到空白就停
      for (let i = 0; i < 40; i += 1) {
        const text0 = snapshot()
        document.execCommand('delete')
        const text1 = snapshot()
        if (text1 === text0) break
        if (/\s$/.test(text1.slice(-1)) || text1.length === 0) break
      }
      return snapshot() !== before
    }

    document.execCommand('delete')
    return snapshot() !== before
  }

  /** 在页面上弹一条小提示（不依赖宿主 API）。 */
  function toast(text, onClick) {
    try {
      const el = document.createElement('div')
      el.textContent = text
      el.style.cssText =
        'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:99999;' +
        'padding:8px 14px;border-radius:999px;background:rgba(32,33,36,.92);color:#e8eaed;' +
        'font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4);' +
        (onClick ? 'pointer-events:auto;cursor:pointer;text-decoration:underline dotted' : 'pointer-events:none')
      if (onClick) {
        el.addEventListener('click', () => {
          onClick()
          el.remove()
        })
      }
      document.body.appendChild(el)
      setTimeout(() => el.remove(), onClick ? 6000 : 1400)
    } catch {
      /* 没有 body 就算了 */
    }
  }
  //#endregion

  //#region 按键引擎（模块级单例：多个会话各自挂一个组件时只装一份监听）
  const engine = {
    /** 最近挂载的占用者提供的输入面。 */
    seat: null,
    /** 当前绑定的 window 监听器是否已装。 */
    bound: false,
    /** 「学习」模式：为某个动作录制按键。 */
    learning: null,
    /** 按住说话的进行中状态。 */
    voiceHeld: false,

    /** 由占用者每次渲染同步最新的输入面（引用稳定，不需要重装监听）。 */
    seatOf(props) {
      this.seat = props
      if (window.__dshRemoteKeymap?.debug) window.__dshRemoteKeymap.debug.seat = Boolean(props?.inputActions)
    },

    /** 执行一个动作。 */
    run(actionId) {
      const dbg = window.__dshRemoteKeymap?.debug
      const config = store.get()
      const seat = this.seat
      const actions = seat?.inputActions
      const draft = String(seat?.draftRef?.current ?? document.querySelector('[contenteditable="true"]')?.innerText ?? '')
      const phase = String(seat?.phaseRef?.current ?? 'plain')

      // 只有真正需要宿主输入面的动作才要求它有值；删字/插入/滚动走原生编辑命令，首页也能用
      const NEEDS_INPUT = new Set(['deleteWord', 'deleteLine', 'send', 'copy'])
      if (phase !== 'plain' && phase !== 'claimed') {
        // 发送中/裁定中：编辑器只读，别硬写
        if (dbg) dbg.runs.push({ actionId, ok: true, skipped: 'busy', phase })
        return true
      }

      if (dbg) dbg.runs.push({ actionId, ok: true, draftLen: draft.length, phase, hasActions: Boolean(actions) })
      switch (actionId) {
        case 'voice': {
          // 语音按钮的 aria-label 会随状态变，这里按「当前处于哪个状态」决定点哪个按钮：
          //   idle        → 开始录音          （开始）
          //   recording   → 停止并识别        （结束）
          //   requesting/transcribing/feedback → 中间态，这次按键安静跳过
          //   setupPrompt → 打开语音输入引导  （模型没准备好）
          const stopBtn = findStopButton(config.voiceSelectors)
          const startBtn = findVoiceButton(config.voiceSelectors)
          // 只认「看得见」的状态容器：页面上可能残留一个隐藏的旧容器（切换会话、插件重渲染），
          // 读到它就会一直以为「还在处理中」，按键被永久跳过（真机验证时抓到的 bug）。
          const activity = [...document.querySelectorAll('[data-voice-activity]')].find(
            (el) => el.getClientRects().length > 0,
          )
          const vPhase = String(activity?.getAttribute('data-voice-activity') ?? '')
          const btnLabel = String(
            (stopBtn ?? startBtn)?.getAttribute('aria-label') ??
              (stopBtn ?? startBtn)?.textContent ??
              '',
          ).trim()
          if (dbg) {
            dbg.voice = {
              found: Boolean(stopBtn ?? startBtn),
              stopping: Boolean(stopBtn),
              phase: vPhase || 'idle',
              label: btnLabel.slice(0, 40),
              at: Date.now(),
            }
          }

          // ① 正在录音：点「停止并识别」结束它（这就是「再按一次主页键结束」）
          if (stopBtn) {
            stopBtn.click()
            if (config.autoPunct) engine.expectVoicePunct()
            return true
          }

          // ② 中间态（申请权限 / 转写中 / 出错反馈）：此刻没有可点的目标，安静跳过，
          //    等用户下一次按键再说——不要报错，用户会以为遥控器坏了。
          //    例外：feedback（上次录音出错了）官方会显示「重新录音」，
          //    这时按语音键应该重新开一段，而不是什么都不做。
          if (vPhase && vPhase !== 'idle') {
            if (vPhase === 'feedback') {
              const retry = findButtonByLabel(['重新录音', '重试录音', 'Retry recording', '重新说一遍'])
              if (retry) {
                retry.click()
                if (dbg) dbg.runs.push({ actionId, ok: true, retried: true })
                return true
              }
            }
            if (dbg) dbg.runs.push({ actionId, ok: true, skipped: `voice:${vPhase}` })
            return true
          }

          // ③ 空闲：开始录音
          if (!startBtn) {
            toast(DICT.findVoiceFail)
            return true
          }
          // 官方语音插件在模型没准备好时，按钮文案是「打开语音输入引导」而不是「开始录音」。
          // 这时不该说「没找到」，该说「语音还没准备好」——否则用户会去改选择器，白折腾。
          const startLabel = String(startBtn.getAttribute('aria-label') ?? startBtn.textContent ?? '').trim()
          if (!/^(开始录音|听写|语音输入|Dictate|Voice input|Start recording)$/i.test(startLabel)) {
            toast(DICT.voiceNotReady)
            return true
          }
          startBtn.click()
          return true
        }
        case 'deleteChar':
        case 'deleteWord': {
          // 首选原生编辑命令（不改状态机、不展开引用块）；失败再退回 setDraft
          if (editViaCommand(actionId === 'deleteWord' ? 'deleteWord' : 'delete')) return true
          if (!actions) {
            toast(DICT.noComposer)
            return true
          }
          const span = actions.captureInsertion()
          const next = computeDelete(draft, span, actionId === 'deleteWord')
          if (next !== draft) actions.setDraft(next)
          return true
        }
        case 'deleteLine': {
          if (editViaCommand('clear')) return true
          if (actions && draft) actions.setDraft('')
          return true
        }
        case 'send': {
          if (actions) {
            actions.submit()
            return true
          }
          const btn =
            document.querySelector('button[aria-label="发送消息"]') ??
            document.querySelector('button[aria-label="Send message"]')
          if (btn) {
            btn.click()
            return true
          }
          toast(DICT.noComposer)
          return true
        }
        case 'newline': {
          editViaCommand('newline')
          return true
        }
        case 'copy': {
          if (draft) navigator.clipboard?.writeText?.(draft)
          return true
        }
        case 'focus': {
          focusComposer()
          return true
        }
        case 'insert': {
          editViaCommand('insert', config.insertText)
          return true
        }
        case 'caretLeft':
        case 'caretRight':
        case 'caretWordLeft':
        case 'caretWordRight': {
          const backward = actionId === 'caretLeft' || actionId === 'caretWordLeft'
          const unit = actionId.startsWith('caretWord') ? 'word' : 'character'
          return moveCaret(backward ? 'backward' : 'forward', unit)
        }
        case 'scrollUp':
        case 'scrollDown': {
          const body = findScrollBody()
          if (!body) {
            toast(DICT.scrollBody)
            return true
          }
          const before = body.scrollTop
          const delta = body.clientHeight * 0.5 * (actionId === 'scrollUp' ? -1 : 1)
          try {
            body.scrollBy({ top: delta, behavior: 'smooth' })
          } catch {
            body.scrollTop = before + delta
          }
          // 平滑滚动是异步的；一个宏任务后再校验，纹丝不动就直接赋 scrollTop
          setTimeout(() => {
            if (Math.abs(body.scrollTop - before) < 2) body.scrollTop = Math.max(0, before + delta)
          }, 220)
          store.note({ scroll: { cls: String(body.className).slice(0, 40), before, h: body.clientHeight } })
          return true
        }
        default:
          return false
      }
    },

    /** 某个签名现在绑到了哪个动作。 */
    actionFor(sig) {
      const bindings = store.get().bindings ?? {}
      for (const act of ACTIONS) {
        const bound = bindings[act.id]
        if (bound && sameSignature(bound, sig)) return act
      }
      return null
    },

    /** 按键扫描：15 秒内把所有按到的键去重记下来（不看绑定，也不执行动作）。 */
    beginScan(ms = 15000) {
      this.scanList = []
      this.scanUntil = Date.now() + ms
      clearTimeout(this.scanTimer)
      this.scanTimer = setTimeout(() => {
        this.scanUntil = 0
        store.note({ scanning: false })
      }, ms)
      store.note({ scanning: true, scanList: this.scanList })
    },

    noteScan(sig) {
      const k = `${sig.key}|${sig.code}|${sig.keyCode}`
      const hit = this.scanList.find((x) => x.k === k)
      if (hit) hit.n += 1
      else this.scanList.push({ k, key: sig.key, code: sig.code, keyCode: sig.keyCode, n: 1 })
      store.note({ scanList: this.scanList })
    },

    onDown(ev) {
      // 观察模式：把非打字键上报到本机日志（默认开，可在卡片里关）——必须在算出 sig 之后
      const config = store.get()
      const sig = signatureOf(ev)
      if (config.observe !== false && sig.key.length !== 1) postKey(sig, { repeat: ev.repeat })

      // 输入法正在组合 / 刚上屏 / 键码 229（IME 占位键）→ 一律不处理，避免把上屏那一下当成动作键
      if (ev.isComposing || ev.keyCode === 229) return
      if (lastCompositionEnd && Date.now() - lastCompositionEnd < 400) return

      this.handle(sig, ev)
    },

    /**
     * 执行按键对应的动作。
     * ev === null 表示按键来自本机按键服务（daemon 直接调用，不经过合成 DOM 事件），
     * 因为页面自己的处理器会在 window/document 的 capture 阶段吞掉 Enter 之类的键。
     */
    handle(sig, ev) {
      const swallow = () => {
        if (!ev) return
        ev.preventDefault()
        ev.stopPropagation()
      }
      const config = store.get()

      // 扫描态优先：只记录，不执行任何动作
      if (this.scanUntil && Date.now() < this.scanUntil) {
        this.noteScan(sig)
        swallow()
        return true
      }

      // 总开关关掉时什么都不做（连诊断都不记）
      if (!config.enabled) return false

      // 学习模式优先：吞掉这次按键，记到目标动作上
      if (this.learning) {
        swallow()
        const target = this.learning
        if (sig.key === 'Escape') {
          this.cancelLearn()
          toast(DICT.learnCancelled)
          return true
        }
        if (isDeadKey(sig)) {
          toast(DICT.learnBadKey)
          return true
        }
        this.clearLearnTimer()
        this.learning = null
        const previous = config.bindings?.[target]
        store.set({ ...config, bindings: { ...config.bindings, [target]: sig } })
        store.note({ lastKey: { sig, at: Date.now(), learnedFor: target } })
        const undo = () => {
          const bindings = { ...store.get().bindings }
          if (previous) bindings[target] = previous
          else delete bindings[target]
          store.set({ ...store.get(), bindings })
          toast(DICT.learnUndone)
        }
        const name = actionLabel(ACTIONS.find((a) => a.id === target) ?? { zh: target, en: target })
        toast(`${DICT.learnBound(name, labelOf(sig))}${isTypingKey(sig) ? ' ' + DICT.learnTypingKey : ''}`, undo)
        return true
      }

      const repeating = Boolean(ev && ev.repeat)
      store.note({ lastKey: { sig, at: Date.now(), kind: 'down', repeat: repeating } })
      const act = this.actionFor(sig)

      if (config.observe !== false && sig.key.length !== 1) {
        const map = Object.entries(config.bindings ?? {})
          .map(([k, v]) => `${k}=${v?.key ?? ''}/${v?.keyCode ?? ''}`)
          .join(',')
        postKey(sig, { phase: act ? `matched:${act.id}` : `none|${map}` })
      }
      if (window.__dshRemoteKeymap?.debug) {
        window.__dshRemoteKeymap.debug.downs.push({ ...sig, action: act?.id ?? null, enabled: config.enabled })
      }
      if (!act) return false
      if (repeating && (config.ignoreRepeat || !act.repeat)) {
        swallow()
        return true
      }

      // 语音键的「按住说话」：按下先开始，松开再点一次结束
      if (act.id === 'voice' && config.voiceMode === 'hold') {
        swallow()
        if (!repeating) {
          this.voiceHeld = true
          this.run('voice')
        }
        return true
      }

      const handled = this.run(act.id)
      if (handled) swallow()
      return handled
    },

    onUp(ev) {
      const config = store.get()
      if (!config.enabled) return
      if (this.learning) return
      const sig = signatureOf(ev)
      const act = this.actionFor(sig)
      if (!act || !config.enabled) return
      if (act.id === 'voice' && config.voiceMode === 'hold' && this.voiceHeld) {
        this.voiceHeld = false
        ev.preventDefault()
        ev.stopPropagation()
        // 松开 = 结束录音（录音中麦克风按钮已变成「停止并识别」）
        // 只在真有停止按钮时点它；没有就安静跳过，不要去点「开始录音」把录音重新开一遍。
        const stopBtn = findStopButton(config.voiceSelectors)
        if (stopBtn) {
          stopBtn.click()
          if (config.autoPunct) this.expectVoicePunct()
        }
      }
    },

    /**
     * daemon 通道的「读到哪了」必须活过页面刷新。
     *
     * 背景：daemon 的 /since 会把 seq 之后的历史事件补发回来（tools/remotekeyd.py 的 RING）。
     * 以前 lastSeq/boot 只存在内存里，页面一刷新就归零 → 新页面拿 seq=0 去问 →
     * daemon 把最近 300 条历史按键全补发一遍 → 旧按键在新页面上重放
     * （实测表现：刷新页面后草稿莫名其妙少一个字）。
     * 存进 localStorage 后，新页面带着上次的 seq 继续，只补真正漏掉的事件；
     * 只有 boot 变了（daemon 服务重启过、序号归零）才从头开始。
     */
    readDaemonState() {
      try {
        const raw = window.localStorage?.getItem(DAEMON_STATE_KEY)
        if (!raw) return { seq: 0, boot: '' }
        const data = JSON.parse(raw)
        return { seq: Number(data?.seq) || 0, boot: String(data?.boot ?? '') }
      } catch {
        return { seq: 0, boot: '' }
      }
    },

    saveDaemonState() {
      try {
        window.localStorage?.setItem(
          DAEMON_STATE_KEY,
          JSON.stringify({ seq: this.lastSeq || 0, boot: this.boot || '' }),
        )
      } catch {
        /* 隐私模式/存储禁用时忽略：退化成内存行为，不会崩 */
      }
    },

    /**
     * 首次接入 daemon 时，先问服务要「当前 seq/boot」当基线，**不要**去问 /since?seq=0。
     *
     * 原因：daemon 的 /since 在 boot 对不上时会把 since 归零（tools/remotekeyd.py），
     * 于是把 RING 里最近 300 条历史按键全部补发回来 —— 用户第一次切到「本机服务」，
     * 之前按过的键会在草稿上重放一遍（实测：草稿莫名其妙少一个字）。
     * 先拿基线、再从基线往后补，就只处理「接入之后」的新按键，不丢也不重放。
     */
    syncDaemonBaseline() {
      if (this.boot) return Promise.resolve(true)
      return fetch(`${DAEMON_URL.replace('/events', '/healthz')}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => {
          if (!body || typeof body.seq !== 'number' || !body.boot) return false
          this.boot = body.boot
          this.lastSeq = body.seq
          this.saveDaemonState()
          return true
        })
        .catch(() => false)
    },

    /**
     * 停止录音后，识别结果要过一会儿才写进输入框。这里盯一段草稿：
     * 文本稳定 700ms 后，若结尾还没有标点就补一个（默认「。」）。
     * 用「草稿变化」而不是定时器，是因为识别耗时不可预测（短句 1s，长句 5s+）。
     */
    expectVoicePunct() {
      const mark = store.get().autoPunct
      if (!mark) return
      this.punctWatch?.stop?.()
      const before = readDraft()
      let last = before
      let lastChange = Date.now()
      const started = Date.now()
      const timer = setInterval(() => {
        const now = readDraft()
        if (now !== last) {
          last = now
          lastChange = Date.now()
        }
        const grew = now.length > before.length
        const settled = Date.now() - lastChange > 700
        if ((grew && settled) || Date.now() - started > 20000) {
          clearInterval(timer)
          this.punctWatch = null
          if (grew) insertPunct(mark)
        }
      }, 250)
      this.punctWatch = { stop: () => clearInterval(timer) }
    },

    /**
     * 方案 B：订阅本机读设备服务（tools/remotekeyd.py，127.0.0.1:8941）。
     * 两条通道同时跑：
     *   1) SSE（低延迟）
     *   2) 每 2 秒 GET /since?seq=N 补齐（SSE 断了/浏览器把连接挂死了也不会丢按键）
     * 这样页面放很久不用也不用手动刷新。
     */
    startDaemon() {
      if (this.daemon || typeof EventSource === 'undefined') return
      this.daemonCid = this.daemonCid || `k${Math.random().toString(36).slice(2, 10)}`
      // 从 localStorage 恢复上次读到哪：新页面不能拿 seq=0 去问，否则会重放历史按键
      const saved = this.readDaemonState()
      this.lastSeq = this.lastSeq || saved.seq
      this.boot = this.boot || saved.boot
      // 没有 boot（首次接入）时先取基线，避免第一次补发把历史按键全倒出来
      if (!this.boot) this.syncDaemonBaseline()
      this.openStream()
      if (!this.poller) {
        this.poller = setInterval(() => this.catchUp(), 2000)
      }
      if (!this.reviver) {
        // 切回前台时主动检查：长时间挂后台后 Chrome 可能把连接静默收掉
        this.reviver = () => {
          if (store.get().source !== 'daemon') return
          if (document.visibilityState !== 'visible') return
          if (!this.daemon || this.daemon.readyState === 2) this.openStream()
          this.catchUp()
        }
        document.addEventListener('visibilitychange', this.reviver)
        window.addEventListener('focus', this.reviver)
        window.addEventListener('pageshow', this.reviver)
      }
      if (!this.persister) {
        // 页面被关掉/切后台时立刻把读取进度落盘。
        // 否则最后几个按键（还没来得及等到 SSE 推送）会丢，
        // 下次打开时 daemon 会把这些旧按键再补发一遍，草稿里莫名少字。
        this.persister = () => {
          if (this.lastSeq || this.boot) this.saveDaemonState()
        }
        window.addEventListener('pagehide', this.persister)
        window.addEventListener('beforeunload', this.persister)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') this.persister()
        })
      }
    },

    /** 处理一条来自本机服务的事件（SSE 与补发通道共用）。 */
    handleDaemonEvent(m) {
      if (!m || !m.key) return
      // 服务重启后序号会从头开始：靠 boot 标识识别，否则新事件会被当成"旧的"全部丢掉
      if (m.boot && m.boot !== this.boot) {
        this.boot = m.boot
        this.lastSeq = 0
        this.saveDaemonState()
      }
      if (typeof m.seq === 'number') {
        if (m.seq <= (this.lastSeq || 0)) return // 补发与 SSE 重叠时去重
        this.lastSeq = m.seq
        this.saveDaemonState()
      }
      const sig = { key: m.key, code: m.code ?? '', keyCode: m.keyCode ?? 0, location: 0 }
      try {
        engine.handle(sig, null)
      } catch (err) {
        store.note({ daemonRunError: String(err) })
      }
    },

    openStream() {
      try {
        if (this.daemon) {
          try {
            this.daemon.close()
          } catch {
            /* 忽略 */
          }
        }
        const es = new EventSource(`${DAEMON_URL}?cid=${this.daemonCid}&seq=${this.lastSeq || 0}`)
        this.daemon = es
        es.onopen = () => {
          this.daemonWarned = false
          this.streamFails = 0
          store.note({ daemonConnected: Date.now() })
        }
        es.onmessage = (msg) => {
          let m
          try {
            m = JSON.parse(msg.data)
          } catch {
            return
          }
          this.handleDaemonEvent(m)
        }
        es.onerror = () => {
          this.streamFails = (this.streamFails || 0) + 1
          if (!this.daemonWarned) {
            this.daemonWarned = true
            toast(DICT.daemonDown)
          }
          // EventSource 自己会重连；连不上就隔几秒重建一次
          if (this.streamFails >= 2) {
            clearTimeout(this.reopenTimer)
            this.reopenTimer = setTimeout(() => this.openStream(), 3000)
          }
        }
      } catch {
        /* 用不了就退回浏览器模式 */
      }
    },

    /** 补齐 SSE 可能漏掉的事件（/since 按序号返回）。 */
    catchUp() {
      if (store.get().source !== 'daemon') return
      // 还没有 boot（首次接入、或基线还没取到）时不要问 /since：
      // daemon 会因 boot 对不上而把 since 归零，把历史按键全补发一遍。
      if (!this.boot) {
        this.syncDaemonBaseline()
        return
      }
      const since = this.lastSeq || 0
      fetch(`${DAEMON_URL.replace('/events', '/since')}?seq=${since}&boot=${this.boot || ''}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => {
          if (!body) return
          if (body.boot && body.boot !== this.boot) {
            this.boot = body.boot
            this.lastSeq = 0
            this.saveDaemonState()
          }
          this.daemonWarned = false
          for (const m of body.events ?? []) this.handleDaemonEvent(m)
        })
        .catch(() => {
          /* 服务没起来就算了，SSE 会报 */
        })
    },

    stopDaemon() {
      // 切走之前把读取进度落盘，免得下次接回来时重放旧按键
      if (this.lastSeq || this.boot) this.saveDaemonState()
      if (this.poller) {
        clearInterval(this.poller)
        this.poller = null
      }
      if (this.reopenTimer) {
        clearTimeout(this.reopenTimer)
        this.reopenTimer = null
      }
      if (this.reviver) {
        document.removeEventListener('visibilitychange', this.reviver)
        window.removeEventListener('focus', this.reviver)
        window.removeEventListener('pageshow', this.reviver)
        this.reviver = null
      }
      if (!this.daemon) return
      try {
        this.daemon.close()
      } catch {
        /* 忽略 */
      }
      this.daemon = null
      this.daemonWarned = false
      this.streamFails = 0
    },

    /** 开始学习：20 秒内没按键就自动取消，避免一直吞键。 */
    beginLearn(actionId) {
      this.clearLearnTimer()
      this.learning = actionId
      this.learnTimer = setTimeout(() => {
        this.learning = null
        store.note({ learnTimeout: Date.now() })
      }, 20000)
      store.note({ learning: actionId })
    },

    cancelLearn() {
      this.clearLearnTimer()
      this.learning = null
      store.note({ learning: null })
    },

    clearLearnTimer() {
      if (this.learnTimer) {
        clearTimeout(this.learnTimer)
        this.learnTimer = null
      }
    },

    bind() {
      if (this.bound) return
      this.bound = true
      if (store.get().source === 'daemon') this.startDaemon()
      window.addEventListener('keydown', (ev) => this.onDown(ev), true)
      // 输入法上屏（尤其是空格/回车上屏）紧跟一次 keydown，那一下绝不能当成遥控器按键
      window.addEventListener('compositionend', () => {
        lastCompositionEnd = Date.now()
      }, true)
      window.addEventListener('keyup', (ev) => this.onUp(ev), true)
    },
  }
  //#endregion

  //#region 组件：输入面采集（渲染 null，只为了拿到 useInput / inputActions）
  function KeyBridge(props) {
    const React = require('react')
    const dbg = window.__dshRemoteKeymap?.debug
    if (dbg) {
      dbg.bridgeRenders = (dbg.bridgeRenders ?? 0) + 1
      dbg.bridgeProps = { hasInputActions: Boolean(props.inputActions), hasUseInput: Boolean(props.useInput), keys: Object.keys(props).slice(0, 12) }
    }
    const draft = props.useInput ? props.useInput((state) => state.draft) : ''
    const phase = props.useInput ? props.useInput((state) => state.phase) : 'plain'

    // 引擎读最新值：用 ref，避免每次输入都重装监听
    const draftRef = React.useRef(draft)
    const phaseRef = React.useRef(phase)
    draftRef.current = draft
    phaseRef.current = phase

    React.useEffect(() => {
      engine.seatOf({ inputActions: props.inputActions, draftRef, phaseRef })
      engine.bind()
      return () => {
        if (engine.seat?.draftRef === draftRef) engine.seat = null
      }
    }, [props.inputActions])

    return null
  }
  //#endregion

  // 遥控器正/侧面按键对照图：美术源文件是 docs/remote-keys.svg，
  // 客户端插件只能单文件加载，所以由 bin/sync-remote-svg.mjs 把同一份 SVG 内联到这里（避免两份拷贝走样）。
  /* <remote-svg> 由 bin/sync-remote-svg.mjs 从 docs/remote-keys.svg 生成，不要手改 */
  const REMOTE_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 344 480\" width=\"344\" height=\"480\" role=\"img\" aria-label=\"遥控器按键对照：正面与右侧面，标注内置按键编号\"><style>\n    .body{fill:#1b1d21;stroke:#3c4043;stroke-width:2}\n    .key{fill:#262a31;stroke:#3c4043;stroke-width:1.5}\n    .ring{fill:none;stroke:#3c4043;stroke-width:2}\n    .num{fill:#8ab4f8;font-size:11px;font-weight:700;text-anchor:middle;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}\n    .name{fill:#9aa0a6;font-size:9.5px;text-anchor:middle}\n    .cap{fill:#c8ccd1;font-size:11px;text-anchor:middle;font-weight:600}\n    .hint{fill:#8b949e;font-size:9px;text-anchor:middle}\n  </style><text class=\"cap\" x=\"108\" y=\"20\">正面</text><rect class=\"body\" x=\"26\" y=\"28\" width=\"164\" height=\"440\" rx=\"38\"/><!-- 输入源 --><rect class=\"key\" x=\"48\" y=\"48\" width=\"42\" height=\"28\" rx=\"9\"><title>输入源 · 内置编号 426</title></rect><text class=\"num\" x=\"69\" y=\"67\">426</text><text class=\"name\" x=\"69\" y=\"88\">输入源</text><!-- 电源 --><circle class=\"key\" cx=\"152\" cy=\"62\" r=\"17\"><title>电源 · 内置编号 152</title></circle><text class=\"num\" x=\"152\" y=\"66\">152</text><text class=\"name\" x=\"152\" y=\"93\">电源</text><!-- 方向键 + OK --><circle class=\"ring\" cx=\"108\" cy=\"182\" r=\"60\"/><text class=\"num\" x=\"108\" y=\"132\">103</text><text class=\"num\" x=\"108\" y=\"240\">108</text><text class=\"num\" x=\"52\" y=\"186\">105</text><text class=\"num\" x=\"164\" y=\"186\">106</text><circle class=\"key\" cx=\"108\" cy=\"182\" r=\"26\"><title>OK · 内置编号 353</title></circle><text class=\"num\" x=\"108\" y=\"186\">353</text><!-- 返回 / 语音 / 主页 --><circle class=\"key\" cx=\"64\" cy=\"286\" r=\"19\"><title>返回 · 内置编号 158</title></circle><text class=\"num\" x=\"64\" y=\"290\">158</text><text class=\"name\" x=\"64\" y=\"318\">返回</text><circle class=\"key\" cx=\"108\" cy=\"286\" r=\"19\"><title>语音键 · 不发键盘事件，只能用别的键代替</title></circle><text class=\"num\" x=\"108\" y=\"290\">—</text><text class=\"name\" x=\"108\" y=\"318\">语音</text><circle class=\"key\" cx=\"152\" cy=\"286\" r=\"19\"><title>主页 · 内置编号 172</title></circle><text class=\"num\" x=\"152\" y=\"290\">172</text><text class=\"name\" x=\"152\" y=\"318\">主页</text><!-- YouTube / NETFLIX --><rect class=\"key\" x=\"44\" y=\"392\" width=\"44\" height=\"26\" rx=\"8\"><title>YouTube · 内置编号 588</title></rect><text class=\"num\" x=\"66\" y=\"410\">588</text><text class=\"name\" x=\"66\" y=\"432\">YouTube</text><rect class=\"key\" x=\"128\" y=\"392\" width=\"44\" height=\"26\" rx=\"8\"><title>NETFLIX · 内置编号 589</title></rect><text class=\"num\" x=\"150\" y=\"410\">589</text><text class=\"name\" x=\"150\" y=\"432\">NETFLIX</text><!-- 右侧面 --><text class=\"cap\" x=\"268\" y=\"20\">右侧面</text><rect class=\"body\" x=\"242\" y=\"28\" width=\"52\" height=\"440\" rx=\"26\"/><rect class=\"key\" x=\"251\" y=\"92\" width=\"34\" height=\"34\" rx=\"10\"><title>静音 · 内置编号 113</title></rect><text class=\"num\" x=\"268\" y=\"114\">113</text><text class=\"name\" x=\"310\" y=\"112\" style=\"text-anchor:start\">静音</text><rect class=\"key\" x=\"251\" y=\"146\" width=\"34\" height=\"58\" rx=\"12\"><title>音量加 · 内置编号 115</title></rect><text class=\"num\" x=\"268\" y=\"180\">115</text><text class=\"name\" x=\"310\" y=\"179\" style=\"text-anchor:start\">音量+</text><rect class=\"key\" x=\"251\" y=\"212\" width=\"34\" height=\"58\" rx=\"12\"><title>音量减 · 内置编号 114</title></rect><text class=\"num\" x=\"268\" y=\"246\">114</text><text class=\"name\" x=\"310\" y=\"245\" style=\"text-anchor:start\">音量−</text></svg>"
  /* </remote-svg> */

  /** 把内联 SVG 渲染成一张图（编号 = 按键的内置 keycode，绑键时对照用）。 */
  function remoteDiagram(h, width = 300) {
    return h('img', {
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(REMOTE_SVG)}`,
      alt: '遥控器按键对照：正面与右侧面，标注内置按键编号',
      width,
      style: { display: 'block', width: `${width}px`, maxWidth: '100%', height: 'auto', borderRadius: '10px' },
    })
  }

  //#region 组件：设置页
  function KeymapSettings(props) {
    const React = require('react')
    const h = React.createElement
    // 宿主 t() 只有 meta.* 有翻译文件；界面文案用本地字典，按语言自动选
    const t = (key) => props.t?.(key) ?? DICT[key] ?? key
    const Switch = props.Switch

    const [config, setConfig] = React.useState(store.get())
    const [learning, setLearning] = React.useState(null)
    const [diag, setDiag] = React.useState({ lastKey: store.lastKey, voiceProbe: store.voiceProbe, scanning: store.scanning, scanList: store.scanList })

    React.useEffect(
      () =>
        store.subscribe(() => {
          setConfig(store.get())
          setDiag({ lastKey: store.lastKey, voiceProbe: store.voiceProbe, scanning: store.scanning, scanList: store.scanList })
        }),
      [],
    )

    /** 改一处配置并立刻落盘（切换按键来源时同步开关本机服务连接）。 */
    const patch = (next) => {
      const merged = { ...store.get(), ...next }
      store.set(merged)
      if (next.source === 'daemon') engine.startDaemon()
      else if (next.source === 'browser') engine.stopDaemon()
    }

    const startLearn = (actionId) => {
      engine.beginLearn(actionId)
      setLearning(actionId)
    }

    // 学习态 20 秒自动取消；Esc 立刻取消（engine 那边也拦一次，这里只管 UI 显示）
    React.useEffect(() => {
      if (!learning) return
      const t1 = setTimeout(() => setLearning(null), 20000)
      const onKey = (ev) => {
        if (ev.key === 'Escape') setLearning(null)
      }
      window.addEventListener('keydown', onKey, true)
      return () => {
        clearTimeout(t1)
        window.removeEventListener('keydown', onKey, true)
      }
    }, [learning])

    const clearBinding = (actionId) => {
      const bindings = { ...store.get().bindings }
      delete bindings[actionId]
      patch({ bindings })
    }

    const probeVoice = () => {
      const btn = findVoiceButton(store.get().voiceSelectors)
      store.note({ voiceProbe: btn ? { ok: true, text: (btn.getAttribute('aria-label') ?? btn.textContent ?? '').slice(0, 40) } : { ok: false } })
    }

    // 打字键被绑成动作 = 正常打字会误触发（用户最容易踩的坑）
    const conflicts = Object.entries(config.bindings ?? {})
      .filter(([, sig]) => isTypingKey(sig) || isDeadKey(sig))
      .map(([id]) => id)
    const clearConflicts = () => {
      const bindings = { ...store.get().bindings }
      for (const id of conflicts) delete bindings[id]
      patch({ bindings })
    }

    const rows = ACTIONS.map((act) => {
      const bound = config.bindings?.[act.id]
      const isLearning = learning === act.id
      return h(
        'tr',
        { key: act.id },
        h('td', { style: { padding: '6px 10px' } }, actionLabel(act)),
        h(
          'td',
          { style: { padding: '6px 10px', fontFamily: 'ui-monospace,monospace', fontSize: '12px', color: bound ? '#e8eaed' : '#9aa0a6' } },
          isLearning ? t('learning') : bound ? labelOf(bound) : t('unbound'),
          bound && isDeadKey(bound)
            ? h('span', { style: { marginLeft: '6px', color: '#f28b82', fontSize: '11px' } }, `✖ ${t('deadKey')}`)
            : bound && isTypingKey(bound)
              ? h('span', { style: { marginLeft: '6px', color: '#f28b82', fontSize: '11px' } }, `⚠ ${t('typingKey')}`)
              : null,
        ),
        h(
          'td',
          { style: { padding: '6px 10px', whiteSpace: 'nowrap' } },
          h(
            'button',
            {
              type: 'button',
              onClick: () => startLearn(act.id),
              style: {
                marginRight: '6px',
                padding: '3px 10px',
                borderRadius: '6px',
                border: '1px solid ' + (isLearning ? '#8ab4f8' : '#3c4043'),
                background: isLearning ? 'rgba(138,180,248,.16)' : 'transparent',
                color: '#e8eaed',
                cursor: 'pointer',
                fontSize: '12px',
              },
            },
            isLearning ? t('learning') : t('learn'),
          ),
          h(
            'button',
            {
              type: 'button',
              onClick: () => clearBinding(act.id),
              disabled: !bound,
              style: {
                padding: '3px 10px',
                borderRadius: '6px',
                border: '1px solid #3c4043',
                background: 'transparent',
                color: bound ? '#e8eaed' : '#5f6368',
                cursor: bound ? 'pointer' : 'default',
                fontSize: '12px',
              },
            },
            t('clear'),
          ),
        ),
      )
    })

    return h(
      'section',
      { style: { padding: '14px 0', borderTop: '1px solid #2a2e35' } },

      // ── 标题 + 总开关 ──
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '2px', flexWrap: 'wrap' } },
        h('h3', { style: { margin: 0, fontSize: '14px' } }, t('title')),
        Switch ? h(Switch, { checked: Boolean(config.enabled), onChange: (value) => patch({ enabled: Boolean(value) }) }) : null,
        h('span', { style: { color: '#9aa0a6', fontSize: '12px' } }, t('enabledHint')),
      ),
      h('p', { style: { margin: '0 0 10px', color: '#9aa0a6', fontSize: '12px', lineHeight: 1.6 } }, t('description')),

      // ── 三步上手：每一步紧挨着它要操作的那个控件 ──
      h(
        'ol',
        { style: { margin: '0 0 6px', paddingLeft: '20px', color: '#bdc1c6', fontSize: '13px', lineHeight: 1.7 } },
        h(
          'li',
          { style: { marginBottom: '6px' } },
          h('span', null, t('step1')),
          h(
            'div',
            { style: { display: 'flex', gap: '16px', alignItems: 'center', margin: '4px 0 0', flexWrap: 'wrap', fontSize: '13px' } },
            ...[
              ['browser', t('sourceBrowser')],
              ['daemon', t('sourceDaemon')],
            ].map(([value, label]) =>
              h(
                'label',
                { key: value, style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
                h('input', {
                  type: 'radio',
                  name: 'dsh-remote-keymap-source',
                  checked: (config.source ?? 'browser') === value,
                  onChange: () => patch({ source: value }),
                }),
                h('span', null, label),
              ),
            ),
          ),
          h('div', { style: { color: '#8b949e', fontSize: '11.5px', lineHeight: 1.6, marginTop: '2px' } }, t('sourceHint')),
        ),
        h(
          'li',
          { style: { marginBottom: '6px' } },
          t('step2'),
          h('div', { style: { color: '#8b949e', fontSize: '11.5px', lineHeight: 1.6 } }, t('learnHint')),
        ),
        h('li', { style: { marginBottom: '2px' } }, t('step3')),
      ),

      // ── 动作绑定表 ──
      learning
        ? h(
            'div',
            {
              style: {
                margin: '10px 0 0',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid #8ab4f8',
                background: 'rgba(138,180,248,.14)',
                color: '#e8eaed',
                fontSize: '13px',
              },
            },
            t('learnBanner')(actionLabel(ACTIONS.find((a) => a.id === learning) ?? { zh: learning, en: learning })),
          )
        : null,

      conflicts.length
        ? h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                margin: '8px 0 0',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid #f9ab00',
                background: 'rgba(249,171,0,.12)',
                color: '#fdd663',
                fontSize: '13px',
              },
            },
            h('span', null, t('conflictBanner')(conflicts.map((id) => actionLabel(ACTIONS.find((a) => a.id === id) ?? { zh: id, en: id })).join('、'))),
            h(
              'button',
              {
                type: 'button',
                onClick: clearConflicts,
                style: {
                  padding: '3px 10px',
                  borderRadius: '6px',
                  border: '1px solid #f9ab00',
                  background: 'transparent',
                  color: '#fdd663',
                  cursor: 'pointer',
                  fontSize: '12px',
                },
              },
              t('clearConflicts'),
            ),
          )
        : null,

      h(
        'table',
        { style: { width: '100%', borderCollapse: 'collapse', fontSize: '13px', margin: '8px 0' } },
        h('thead', null, h('tr', null,
          h('th', { style: { textAlign: 'left', padding: '6px 10px', color: '#9aa0a6', fontWeight: 500 } }, t('action')),
          h('th', { style: { textAlign: 'left', padding: '6px 10px', color: '#9aa0a6', fontWeight: 500 } }, t('currentKey')),
          h('th', null),
        )),
        h('tbody', null, rows),
      ),
      h('p', { style: { margin: '0 0 14px', color: '#fdd663', fontSize: '12px' } }, t('keyHint')),

      // ── 语音键的行为（与绑定表并列的第二组设置）──
      h('div', { style: { fontSize: '13px', fontWeight: 600, margin: '0 0 6px' } }, t('voiceSection')),
      h(
        'div',
        { style: { display: 'flex', gap: '18px', alignItems: 'center', marginBottom: '8px', fontSize: '13px', flexWrap: 'wrap' } },
        h('span', { style: { color: '#9aa0a6' } }, t('voiceMode')),
        ...[
          ['hold', t('voiceHold')],
          ['toggle', t('voiceToggle')],
        ].map(([value, label]) =>
          h(
            'label',
            { key: value, style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
            h('input', {
              type: 'radio',
              name: 'dsh-remote-keymap-voice-mode',
              checked: (config.voiceMode ?? 'toggle') === value,
              onChange: () => patch({ voiceMode: value }),
            }),
            h('span', null, label),
          ),
        ),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px', fontSize: '13px', flexWrap: 'wrap' } },
        h('span', { style: { color: '#9aa0a6' } }, t('autoPunct')),
        h(
          'select',
          {
            value: config.autoPunct ?? '。',
            onChange: (e) => patch({ autoPunct: e.target.value }),
            style: { background: '#1f242c', color: '#e6e6e6', border: '1px solid #30363d', borderRadius: '6px', padding: '3px 6px', fontSize: '13px' },
          },
          ...[
            ['。', t('punctFullStop')],
            ['，', t('punctComma')],
            ['？', t('punctQuestion')],
            ['！', t('punctExclaim')],
            ['', t('punctNone')],
          ].map(([value, label]) => h('option', { key: value || 'none', value }, label)),
        ),
        h('span', { style: { color: '#8b949e', fontSize: '11px' } }, t('autoPunctHint')),
      ),

      // ── 折叠：遥控器按键对照（正 / 侧面，带内置编号）──
      h(
        'details',
        { style: { borderTop: '1px solid #2a2e35', padding: '10px 0 0', marginTop: '4px' } },
        h('summary', { style: { cursor: 'pointer', fontSize: '13px', color: '#c8ccd1', userSelect: 'none' } }, t('remoteDiagram')),
        h('div', { style: { margin: '10px 0 4px', display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' } },
          remoteDiagram(h),
        ),
        h('p', { style: { margin: '6px 0 0', color: '#8b949e', fontSize: '11.5px', lineHeight: 1.6 } }, t('remoteDiagramHint')),
      ),

      // ── 折叠：高级 / 排错 ──
      h(
        'details',
        { style: { borderTop: '1px solid #2a2e35', padding: '10px 0 0', marginTop: '4px' } },
        h('summary', { style: { cursor: 'pointer', fontSize: '13px', color: '#c8ccd1', userSelect: 'none' } }, t('advanced')),
        h('div', { style: { marginTop: '10px' } },

          h('div', { style: { fontSize: '12px', color: '#9aa0a6', marginBottom: '6px' } }, t('diag')),
          h(
            'div',
            { style: { fontFamily: 'ui-monospace,monospace', fontSize: '12px', marginBottom: '10px' } },
            diag.lastKey
              ? `${t('lastKey')}: ${labelOf(diag.lastKey.sig)}${diag.lastKey.learnedFor ? '  ← ' + diag.lastKey.learnedFor : ''}`
              : t('noKeyYet'),
          ),

          // 按键扫描：把遥控器所有键按一遍，列出浏览器真正收到的 Key / code / keyCode
          h(
            'div',
            { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' } },
            h(
              'button',
              {
                type: 'button',
                onClick: () => engine.beginScan(15000),
                style: {
                  padding: '4px 12px',
                  borderRadius: '6px',
                  border: '1px solid ' + (diag.scanning ? '#8ab4f8' : '#3c4043'),
                  background: diag.scanning ? 'rgba(138,180,248,.16)' : 'transparent',
                  color: '#e8eaed',
                  cursor: 'pointer',
                  fontSize: '12px',
                },
              },
              t('scanStart'),
            ),
            h('span', { style: { color: '#9aa0a6', fontSize: '12px' } }, diag.scanning ? t('scanHint') : ''),
            diag.scanList?.length
              ? h('button', {
                  type: 'button',
                  onClick: () => {
                    const text = diag.scanList.map((x) => `${x.key}\t${x.code}\t${x.keyCode}\t${x.n}`).join('\n')
                    try {
                      navigator.clipboard?.writeText(text)
                    } catch {
                      /* 剪贴板不可用就靠肉眼读 */
                    }
                  },
                  style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid #3c4043', background: 'transparent', color: '#e8eaed', cursor: 'pointer', fontSize: '12px' },
                }, t('scanCopy'))
              : null,
          ),
          diag.scanList?.length
            ? h(
                'div',
                { style: { marginBottom: '12px' } },
                h('div', { style: { color: '#9aa0a6', fontSize: '12px', marginBottom: '4px' } }, t('scanCount')(diag.scanList.length)),
                h(
                  'table',
                  { style: { width: '100%', borderCollapse: 'collapse', fontSize: '12px', fontFamily: 'ui-monospace,monospace' } },
                  h('thead', null, h('tr', null,
                    ['Key', 'code', 'keyCode', 'n'].map((x) => h('th', { key: x, style: { textAlign: 'left', padding: '4px 8px', color: '#9aa0a6', fontWeight: 500 } }, x)),
                  )),
                  h('tbody', null, diag.scanList.map((x) => h('tr', { key: x.k },
                    h('td', { style: { padding: '4px 8px' } }, x.key || '(空)'),
                    h('td', { style: { padding: '4px 8px' } }, x.code || '(空)'),
                    h('td', { style: { padding: '4px 8px' } }, String(x.keyCode)),
                    h('td', { style: { padding: '4px 8px' } }, String(x.n)),
                  ))),
                ),
              )
            : null,

          h(
            'div',
            { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' } },
            h(
              'button',
              {
                type: 'button',
                onClick: probeVoice,
                style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid #3c4043', background: 'transparent', color: '#e8eaed', cursor: 'pointer', fontSize: '12px' },
              },
              t('findVoice'),
            ),
            diag.voiceProbe
              ? h('span', { style: { color: diag.voiceProbe.ok ? '#81c995' : '#f28b82', fontSize: '12px' } },
                  diag.voiceProbe.ok ? `${t('findVoiceOk')}: ${diag.voiceProbe.text}` : t('findVoiceFail'))
              : null,
          ),

          h('div', { style: { fontSize: '12px', color: '#9aa0a6', marginBottom: '4px' } }, t('voiceSelectors')),
          h('textarea', {
            value: (config.voiceSelectors ?? []).join('\n'),
            rows: 3,
            spellCheck: false,
            onChange: (ev) => patch({ voiceSelectors: ev.target.value.split('\n').map((s) => s.trim()).filter(Boolean) }),
            style: { width: '100%', maxWidth: '520px', boxSizing: 'border-box', background: '#1b1d21', color: '#e8eaed', border: '1px solid #3c4043', borderRadius: '6px', padding: '6px 8px', fontFamily: 'ui-monospace,monospace', fontSize: '12px', marginBottom: '10px' },
          }),

          h('div', { style: { fontSize: '12px', color: '#9aa0a6', marginBottom: '4px' } }, t('insertText')),
          h('input', {
            value: config.insertText ?? '',
            onChange: (ev) => patch({ insertText: ev.target.value }),
            style: { width: '100%', maxWidth: '320px', boxSizing: 'border-box', background: '#1b1d21', color: '#e8eaed', border: '1px solid #3c4043', borderRadius: '6px', padding: '6px 8px', fontSize: '12px', marginBottom: '12px' },
          }),

          h(
            'button',
            {
              type: 'button',
              onClick: () => {
                // 只重置「动作绑定」与语音相关设置；按键来源/日志开关保持用户当前选择
                const keep = store.get()
                const next = JSON.parse(JSON.stringify(DEFAULT_CONFIG))
                next.source = keep.source ?? 'browser'
                next.observe = keep.observe !== false
                store.set(next)
                if (next.source === 'daemon') engine.startDaemon()
                else engine.stopDaemon()
                toast(t('saved'))
              },
              style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid #3c4043', background: 'transparent', color: '#e8eaed', cursor: 'pointer', fontSize: '12px' },
            },
            t('reset'),
          ),
        ),
      ),
    )
  }
  //#endregion

  /** 插件入口。 */
  function apply(ctx) {
    // 加载标记：在浏览器控制台敲 window.__dshRemoteKeymap 就能确认插件是否真的加载了，
    // 也方便离线验证脚本（test/browser-verify.mjs）判断状态。
    try {
      window.__dshRemoteKeymap = {
      appendPunctNow: () => insertPunct(store.get().autoPunct),
      needsPunctNow: () => needsPunct(readDraft(), store.get().autoPunct),
        // 与 package.json 的 version 保持一致；改版本时两处一起改
        version: '0.2.0',
        loadedAt: Date.now(),
        slots: [],
        errors: [],
        debug: { seat: false, downs: [], runs: [], learning: null },
      }
      // 调试/自动化接口：设置页之外也能改配置、读最近状态（验证脚本用它）
      window.__dshRemoteKeymap.getConfig = () => store.get()
      window.__dshRemoteKeymap.probeVoice = () => ({
        stop: findStopButton(store.get().voiceSelectors)?.getAttribute('aria-label') ?? null,
        start: findVoiceButton(store.get().voiceSelectors)?.getAttribute('aria-label') ?? null,
        phase:
          [...document.querySelectorAll('[data-voice-activity]')]
            .find((el) => el.getClientRects().length > 0)
            ?.getAttribute('data-voice-activity') ?? 'idle',
      })
      window.__dshRemoteKeymap.beginScan = (ms) => engine.beginScan(ms ?? 15000)
      window.__dshRemoteKeymap.scanList = () => engine.scanList
      // 调试：直接把某个按键交给动作执行器（不起事件），也方便无遥控器时验证动作
      window.__dshRemoteKeymap.press = (key, keyCode) => engine.handle({ key, code: '', keyCode, location: 0 }, null)
      window.__dshRemoteKeymap.whichScroller = () => {
        const el = findScrollBody()
        return el ? { cls: String(el.className).slice(0, 40), top: Math.round(el.scrollTop), max: el.scrollHeight - el.clientHeight } : null
      }
      window.__dshRemoteKeymap.beginLearn = (actionId) => {
        engine.learning = actionId
        return actionId
      }
      window.__dshRemoteKeymap.setConfig = (next) => {
        const merged = { ...store.get(), ...next }
        store.set(merged)
        // 与设置卡片里的 patch 保持一致：切来源要真的连/断本机服务
        if (next.source === 'daemon') engine.startDaemon()
        else if (next.source === 'browser') engine.stopDaemon()
        return store.get()
      }
    } catch {
      /* 没有 window 就算了 */
    }

    ctx.effect(() => ctx.locale.register(CHANNEL, { zh, en }), 'dsh-remote-keymap: dictionaries')

    ctx.effect(() => {
      const el = document.createElement('style')
      el.textContent = `/* dsh-remote-keymap：只约束自己渲染的元素，不碰宿主样式 */`
      document.head.appendChild(el)
      return () => el.remove()
    }, 'dsh-remote-keymap: styles')

    // 监听器立刻装上：首页（还没进会话）dock 槽不渲染，但按键也该能用。
    engine.bind()

    // 输入面采集：composer dock 是 list 槽，可与其他插件共占；渲染 null 不占视觉空间。
    // 每个槽位单独 try/catch：某个槽改名了也只丢一个功能，不连累整个插件加载。
    try {
      ctx.slots.inject('conversation.composer.dock', () => {
        const dispose = ctx.slots.register(
          { name: 'conversation.composer.dock', id: `${CHANNEL}-bridge`, order: 900 },
          KeyBridge,
        )
        return dispose
      })
      window.__dshRemoteKeymap?.slots?.push('conversation.composer.dock')
    } catch (error) {
      console.warn('[dsh-remote-keymap] composer.dock 挂载失败：', error)
      window.__dshRemoteKeymap?.errors?.push(String(error))
    }

    // 设置页：一行配置卡
    try {
      const primitives = ctx.get('primitives') ?? require('@deepseek-ai/dsh-client-ui-primitives')
      ctx.slots.inject('settings.general.item', () => {
        const dispose = ctx.slots.register(
          {
            name: 'settings.general.item',
            id: CHANNEL,
            order: -100,
            locale: CHANNEL,
            inject: () => ({ Switch: primitives.Switch }),
          },
          KeymapSettings,
        )
        return dispose
      })
      window.__dshRemoteKeymap?.slots?.push('settings.general.item')
    } catch (error) {
      console.warn('[dsh-remote-keymap] 设置页挂载失败：', error)
      window.__dshRemoteKeymap?.errors?.push(String(error))
    }
  }

  const inject = ['slots', 'locale']

  return {
    apply,
    inject,
    name: CHANNEL,
    /** 仅给离线单测用（宿主不会读）。 */
    __test: { signatureOf, sameSignature, labelOf, computeDelete, DEFAULT_CONFIG, ACTIONS },
  }
}})
