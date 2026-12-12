/**
 * dsh-remote-keymap — 浏览器端。
 *
 * 作用：把「谷歌遥控器（Chromecast / Google TV）」的按键映射成 DSH 网页里的动作，
 *        主要是省掉打字：语音输入、发送、换行、删字。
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
    title: `Google TV remote voice input ｜ 谷歌遥控器语音输入`,
    description: `Use your Google TV remote in the web UI — dictate, send, newline, delete — so you don't have to type. Three steps:`,
    step1Label: `Step 1`,
    step2Label: `Step 2`,
    step3Label: `Step 3`,
    step1: `Pick a key source —`,
    step2: `Find the action below, click Learn, then press the button once.`,
    step3: `Go back to the chat and press that button.`,
    voiceSection: `Voice key`,
    // ── 系统说明（只做说明，不改行为）──
    osBanner: (name) => `Detected system: ${name}. See which features work here:`,
    osDetecting: `Detected system: detecting…`,
    osColFeature: `Feature`,
    osColHere: `This system`,
    osFeatureShortcuts: `Keyboard shortcut mapping`,
    osFeaturePanel: `On-page button panel`,
    osFeatureVoice: `Remote mic key`,
    osFeatureVolume: `Remote volume key`,
    osFeatureHold: `Hold-to-talk`,
    osFeatureLearn: `Learn a key`,
    osFeatureDaemon: `Local key service (remotekeyd)`,
    osYes: `Works`,
    osNote: `Windows and macOS support is inferred from the code, not tested on real hardware. On those systems the page opens fine, but features marked "not available" have no signal source there.`,
    advanced: `Advanced`,
    remoteDiagram: `遥控器按键对照（1–14 号）`,
    sidebarEntered: `Session list: ↑↓ choose, → open, Esc cancel`,
    rightPanelEntered: `Right panel: ↑↓ scroll, ← / Esc back`,
    rightPanelMissing: `No scrollable panel on the right`,
    remoteDiagramHint: `图上编号 1–14 与下表「当前按键」显示的编号一一对应。这些是**默认绑定**，不是写死的：任何一个键都能在表格里点「学习」换成你喜欢的键，编号会跟着变。`,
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
    cleanFillers: `Remove filler words (嗯/呃…)`,
    cleanFillersHint: `strips 嗯/呃/额… from each dictation result; comma-separated list on the right`,
    fillerWords: `Filler words`,
    fillerWordsHint: `comma / space separated; only standalone occurrences are removed`,
    sourceHint: `In browser mode the input method swallows most remote keys. Switch here after installing the local service.`,
    daemonDown: `Local key service not reachable: start remotekeyd on 127.0.0.1:8941`,
    installHint: `No local service yet? Install it once and you are set; no DSH restart needed.`,
    installBtn: `Need help installing?`,
    installTitle: `Install the local key service (remotekeyd)`,
    installStep1: `1. Open a terminal and paste this whole line:`,
    installStep2: `2. Come back here and switch "Key source" to "Local service"`,
    installPrereq: `Requires Linux (reads /dev/input). Windows / macOS cannot use this feature.`,
    installNote: `The script adds you to the input group, writes a per-user autostart service and starts it. No sudo, and it never grabs your keyboard or mouse.`,
    installCopyCmd: `Copy command`,
    installCopied: `Copied, paste it into a terminal`,
    installHttpNote: `If that URL is slow, use the npm form instead:`,
    installAlready: `Local service is online`,
    installOffline: `Local service not connected`,
    scanStart: `Scan keys (15s)`,
    scanHint: `Scanning… press every button on the remote once`,
    scanEmpty: `Nothing captured yet`,
    scanCopy: `Copy result`,
    scanCount: (n) => `${n} keys captured`,
    conflictBanner: (list) => `⚠ These keys are normal typing keys but are bound to actions, so typing triggers them: ${list}`,
    clearConflicts: `Clear these bindings`,
    clear: `Clear`,
    unbound: `Not bound`,
    scanWhy: `Nothing happens when you press? Scan, then press the remote once — this shows what the browser really receives.`,
    findVoice: `Find voice button`,
    voiceProbeWhy: `Voice key does nothing?`,
    findVoiceOk: `Found`,
    findVoiceFail: `Not found — try another selector`,
    voiceNotReady: `Voice input is still preparing (models downloading). Open the voice plugin once to finish setup.`,
    voiceBusy: `Voice input is still processing the last recording — wait a moment.`,
    voiceSelectors: `Voice button selectors (one per line)`,
    insertText: `Text inserted by the "Insert text" action`,
    reset: `Reset all bindings and settings`,
    resetDone: `Reset done`,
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
    title: `Google TV remote voice input ｜ 谷歌遥控器语音输入`,
    description: `用谷歌遥控器在网页里说话、发送、换行、删字——少打字。三步就能用：`,
    step1Label: `第一步`,
    step2Label: `第二步`,
    step3Label: `第三步`,
    step1: `选按键来源 ——`,
    step2: `在下面的表里找到要用的动作，点「学习」，再按一下遥控器上的那个键。`,
    step3: `回到对话页按一下这个键试试。想换键，再点一次「学习」重新按即可。`,
    voiceSection: `语音键`,
    // ── 系统说明（只做说明，不改行为）──
    osBanner: (name) => `当前系统：${name}。下面这张表说明本系统上有哪些功能可用：`,
    osDetecting: `当前系统：识别中…`,
    osColFeature: `功能`,
    osColHere: `本系统`,
    osFeatureShortcuts: `快捷键映射`,
    osFeaturePanel: `页面按钮面板`,
    osFeatureVoice: `遥控器语音键`,
    osFeatureVolume: `遥控器音量键`,
    osFeatureHold: `按住说话（Hold）`,
    osFeatureLearn: `学习按键`,
    osFeatureDaemon: `本机按键服务（remotekeyd）`,
    osYes: `可用`,
    osNo: `不可用`,
    osPartial: `部分可用`,
    osNote: `Windows 和 macOS 的支持情况是按代码推断的，没有在真机上验证过。这两个系统上页面能正常打开，标「不可用」的功能是因为那里没有遥控器信号的来源。`,
    advanced: `高级`,
    remoteDiagram: `遥控器按键对照（1–14 号）`,
    sidebarEntered: `已进入会话列表：↑↓ 选择，→ 打开，Esc 退出`,
    rightPanelEntered: `已进入右侧面板：↑↓ 滚动，← / Esc 回输入框`,
    rightPanelMissing: `右侧没有可滚动的面板`,
    remoteDiagramHint: `图上编号 1–14 与下表「当前按键」显示的编号一一对应。这些是**默认绑定**，不是写死的：任何一个键都能在表格里点「学习」换成你喜欢的键，编号会跟着变。`,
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
    cleanFillers: `清理口水词（嗯/呃…）`,
    cleanFillersHint: `每段语音识别完自动删掉这些词；右边可改词表`,
    fillerWords: `口水词表`,
    fillerWordsHint: `逗号/空格分隔；只删独立出现的词，不碰词中间的字`,
    sourceHint: `浏览器模式下输入法会把遥控器多数按键吃掉（只报 229），返回键还会变成退格删字。装了本机服务后切到这里，键名永远准确。`,
    daemonDown: `本机按键服务没连上：请确认 remotekeyd 已启动（127.0.0.1:8941）`,
    installHint: `没装本机服务？装一次就一直用，装完不用重启 DSH。`,
    installBtn: `不会装？看这里`,
    installTitle: `装本机按键服务（remotekeyd）`,
    installStep1: `1. 打开终端，复制下面整行粘进去回车：`,
    installStep2: `2. 装好后回到这个页面，把「按键来源」切到「本机服务」`,
    installPrereq: `前提：Linux（读 /dev/input 需要它；Windows / macOS 用不了本功能）`,
    installNote: `脚本会做：把你的用户加进 input 组、写一个开机自启的用户服务、启动它。全程不需要 sudo，也不会独占键盘或鼠标。`,
    installCopyCmd: `复制命令`,
    installCopied: `已复制，去终端粘贴回车`,
    installHttpNote: `如果上面这条拉不下来（国内网络），改用 npm 版：`,
    installAlready: `本机服务已在线`,
    installOffline: `本机服务未连接`,
    scanStart: `扫描按键（15 秒）`,
    scanHint: `扫描中…请把遥控器上的键各按一遍`,
    scanEmpty: `还没捕获到按键`,
    scanCopy: `复制结果`,
    scanCount: (n) => `已捕获 ${n} 个键`,
    conflictBanner: (list) => `⚠ 这些键本来是平时打字的键，却被绑成了动作，打字时会误触发：${list}`,
    clearConflicts: `清除这些绑定`,
    clear: `清除`,
    unbound: `未绑定`,
    scanWhy: `按了没反应？先扫描，再按一遍遥控器，看浏览器到底收到了什么。`,
    findVoice: `检测语音按钮`,
    voiceProbeWhy: `语音键没反应？`,
    findVoiceOk: `找到了`,
    findVoiceFail: `没找到，换个选择器`,
    voiceNotReady: `语音还没准备好（模型在下载）。先打开一次语音输入插件完成准备，再按遥控器。`,
    voiceBusy: `上一段还在处理中，稍等一下再按语音键。`,
    voiceSelectors: `语音按钮选择器（每行一个）`,
    insertText: `「插入文本」动作要插入的内容`,
    reset: `重置全部绑定与设置`,
    resetDone: `已重置`,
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
    { id: 'sidebar', zh: `左侧会话列表（光标在最左时按它进入；↑↓ 选、→ 打开）`, en: `Session list (↑↓ browse, → open)`, repeat: false },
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
    // 语音说完自动补标点：'' = 关；'。' / '，' / '？' / '！'
    autoPunct: '。',
    // 语音结束后等转写文字的静默时长（ms）：文字这么久没再变才插标点
    autoPunctQuietMs: 800,
    // 语音回填后自动清掉口水词（嗯/呃/额…）。默认开：用户 2026-12-10 明确要求
    cleanFillers: true,
    // 要清理的词：逗号/顿号/空格分隔。只删「单独出现」的口水词，绝不碰词中间的字
    fillerWords: '嗯,呃,额,唔,哎,唉,哦,噢,欸,诶',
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
      // 左方向键默认给「侧边栏」：光标不在最左时照常左移（见 case 'sidebar'），
      // 已经在最左还在按左，才跳进左侧会话列表。
      sidebar: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      // OK/Enter 默认发送：`remotekeyd --grab` 独占后浏览器看不到 Enter，不绑就等于「OK 键失效」
      // （2026-12-11 真机：点过「重置全部绑定与设置」后 OK 发不出消息，就是缺这一条）。
      send: { key: 'Enter', code: '', keyCode: 13 },
      // 上下方向键默认翻历史消息（用户 2026-12-10 明确要求：上下要滚主会话，不要滚右侧面板）
      scrollUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      scrollDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      sidebarRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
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
  /** 等一小会儿（让 Lexical 把 DOM 改动提交完再接着操作）。 */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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

  // ── 语音分段自动编号（用户 2026-12-09 需求，规则见 RULES 第二十一课）──
  // 需求：同一段没发送的草稿里，第 2 次及以后启动语音时，给已有的每段语音结果加序号 1./2./3.，新段续号；
  //      点发送或清空草稿后重置，下一段从 1 开始。
  // 设计：只做**文本层面**的编号，不改动 DOM 结构（Lexical 里改结构必炸，见第二十课的教训）。
  //      「哪几段是语音来的」用一个内存计数记着：每次成功回填 +1，发送/清空归零。
  const NUM_PREFIX = /^\s*(\d{1,2})[.．、]\s*/ // 已有的「1. 」前缀
  const voiceState = { count: 0, lastLen: 0 }

  /**
   * 纯函数：把草稿的前 n 个「语音段」补上序号，返回新文本。
   * 段落切分：按换行切，空行原样保留、不算一段。
   * 幂等：已以「数字. 」开头的行不重复加编号。
   * 超出行数（用户手打的部分）不编号。
   *
   * 【2026-12-09 用户确认】草稿里只有 1 段语音时不编号（不写「1.」）；
   * 必须是**已有 ≥2 段**才开始编号，所以 d 是「当前草稿里的实际段数」，不是语音次数。
   */
  function numberVoiceSegments(raw, n, minSegments = 2) {
    if (n < 2 || !raw || !raw.trim()) return null
    const lines = String(raw).split('\n')
    const nonEmpty = lines.filter((line) => line.trim()).length
    if (nonEmpty < minSegments) return null // 只有 1 段 → 不加「1.」
    let seen = 0
    let changed = false
    const out = lines.map((line) => {
      const t = line.trim()
      if (!t) return line // 空行原样保留
      seen += 1
      if (seen > n) return line // 超出的部分（用户手打的）不编号
      if (NUM_PREFIX.test(line)) return line // 幂等：已有编号就跳过
      changed = true
      return `${seen}. ${line}`
    })
    if (!changed) return null
    return out.join('\n')
  }

  /** 草稿被发送或清空时调用：编号重新从 1 开始。 */
  function resetVoiceNumbering() {
    voiceState.count = 0
    voiceState.lastLen = 0
  }

  // ── 口水词清理（用户 2026-12-10 需求）──
  // 需求：语音转出来常带「嗯」「呃」「额」这类没有信息量的口头语，回填后自动删掉。
  // 铁律：只删**独立出现**的（开头、标点/空白之间、结尾），绝不碰词中间的字
  //       （「额度」「额头」里的「额」不能动），删空了就保留原文（宁可不动）。
  const FILLER_SEP = `[，。！？；：、,.!?;:\\s“”"'（）()【】\\[\\]]`
  // 「句首不带标点也敢删」的白名单：这些字基本只作语气词，开头出现就是水词。
  // ⛔ 「额」「哎」「啊」不在里面：额度 / 额外 这类真词会被误删（2026-12-10 实测）。
  const SAFE_LEAD = new Set(['嗯', '呃', '唔', '唉', '欸', '诶'])
  const FILLER_ESC = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  /** 词表字符串 → 去重、长词优先的数组（「呃呃」先于「呃」匹配）。 */
  function parseFillerWords(raw) {
    const words = String(raw ?? '')
      .split(/[,，、;；\s]+/)
      .map((w) => w.trim())
      .filter(Boolean)
    return [...new Set(words)].sort((a, b) => b.length - a.length)
  }

  /** 纯函数：删掉独立出现的水词，收拾残留标点；删空了返回原文。 */
  function stripFillers(text, words) {
    const src = String(text ?? '')
    if (!src.trim()) return src
    const list = Array.isArray(words) ? words : parseFillerWords(words)
    if (!list.length) return src
    let s = src
    // 连续水词（「嗯，呃，」）要多跑几遍才干净
    for (let pass = 0; pass < 4; pass += 1) {
      const before = s
      for (const w of list) {
        const e = FILLER_ESC(w)
        // ① 被标点/空白包着、后面还带逗号的：「，嗯，」→「，」
        s = s.replace(new RegExp(`(^|${FILLER_SEP})${e}[，,、]\\s*`, 'g'), '$1')
        // ② 被标点/空白包着、后面不带逗号的：「，嗯。」→「，」
        s = s.replace(new RegExp(`(^|${FILLER_SEP})${e}(?=${FILLER_SEP}|$)`, 'g'), '$1')
        // ③/④ 句首、句尾直接贴着正文的：「嗯我…」「…吧嗯」——只对白名单里的纯语气词做，
        //     否则「额度」「金额」里的「额」会被误删（2026-12-10 实测踩过）
        if (SAFE_LEAD.has(w)) {
          s = s.replace(new RegExp(`^${e}[，,、]?\\s*`, 'g'), '')
          s = s.replace(new RegExp(`${e}[，,、]?$`, 'g'), '')
        }
      }
      // 收拾残局：开头的标点、重复逗号、「，。」这种组合
      s = s
        .replace(/^[，。！？；：、,.!?;:\s“”"'（）()【】]+/, '')
        .replace(/([，、])[，、]+/g, '$1')
        .replace(/[，、]([。！？；：])/g, '$1')
        .replace(/\s{2,}/g, ' ')
      if (s === before) break
    }
    const out = s.trim()
    return out || src
  }

  /** 把刚回填的那一段从上一段里拆到独立一行（官方语音是在光标处直接追加的）。 */
  function splitAppendedSegment(el, before, after) {
    const b = String(before ?? '')
    const a = String(after ?? '')
    if (!el || !b || !a.startsWith(b) || a.length <= b.length) return false
    if (/\n\s*$/.test(b)) return false // 上一段本来就以换行结尾
    const lines = (t) => String(t).split('\n').filter((l) => l.trim()).length
    if (lines(a) > lines(b)) return false // 已经是独立一行，不用拆
    const segs = collectEditorSegments(el).filter((s) => s.text.trim())
    const last = segs[segs.length - 1]
    if (!last) return false
    // 段节点的两种形态都兼容：文本节点，或 <span data-lexical-text>（里面套一个文本节点）
    const tn = last.node.nodeType === 3 ? last.node : (last.node.firstChild?.nodeType === 3 ? last.node.firstChild : null)
    if (!tn) return false
    // 用「新增的这段文字」反推切点，并要求最后一段确实以它结尾：
    // 对不上就说明文字被插在中间/有别的改动，这时宁可不拆，也不要拆错地方
    const delta = a.slice(b.length)
    if (!delta || !last.text.endsWith(delta)) return false
    const cut = last.text.length - delta.length
    if (cut <= 0 || cut >= last.text.length) return false
    const sel = window.getSelection()
    if (!sel) return false
    const r = document.createRange()
    r.setStart(tn, cut)
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
    const ev = new InputEvent('beforeinput', { inputType: 'insertLineBreak', bubbles: true, cancelable: true, composed: true })
    el.dispatchEvent(ev)
    return ev.defaultPrevented
  }

  /** 只清理编辑器里最后一段的水词（用户手打的前几段一个字都不动）。 */
  function cleanLastSegmentFillers(el, words) {
    const list = parseFillerWords(words)
    if (!el || !list.length) return false
    const segs = collectEditorSegments(el).filter((s) => s.text.trim())
    const last = segs[segs.length - 1]
    if (!last) return false
    const cleaned = stripFillers(last.text.trim(), list)
    if (!cleaned || cleaned === last.text.trim()) return false
    const sel = window.getSelection()
    if (!sel) return false
    const range = document.createRange()
    range.selectNodeContents(last.node)
    sel.removeAllRanges()
    sel.addRange(range)
    const ev = new InputEvent('beforeinput', {
      inputType: 'insertReplacementText', bubbles: true, cancelable: true, composed: true, data: cleaned,
    })
    last.node.dispatchEvent(ev)
    return ev.defaultPrevented
  }

  /**
   * 把草稿里前 n 个「语音段」补上序号，返回是否改动。
   *
   * ⛔ Lexical 写入铁律（2026-12-09 在真实编辑器上逐条实测，别再改回去）：
   *   1. `execCommand('insertText', 'A\nB')` 会**吞掉换行符** → 变成「AB」；
   *      `execCommand('insertHTML', ...)` 同样静默失败。
   *   2. `execCommand('delete')` 和 `execCommand('insertText', '')` 都**删不掉**已有内容
   *      （只标记已插入，文本还在）→ 造成内容叠加（实测出现「2. 第二段第一段」）。
   *   3. `beforeinput(insertReplacementText)` 的 data 里带真换行，也会被吃成字面 `\n`。
   *   4. `beforeinput(deleteContentBackward)` 能真删，但只删「光标前」的内容；
   *      `deleteContentForward` 从开头只删第一段（实测「\n第二段」）。
   *   5. ✅ 唯一稳的路：**逐段替换**——选中某一段的文本 → `insertReplacementText` 换成带编号的文本；
   *      段与段之间本来就有 `<br>`，不用重新插换行，DOM 结构完全不动。
   */
  async function applyVoiceNumbering(n, el) {
    if (n < 2 || !el) return false
    // 第 1 步：纯函数算一遍。算不出改动（同一段、或草稿里只有 1 段）就直接返回，保证幂等。
    const draft = String(el.innerText ?? '').split('\n')
    if (!numberVoiceSegments(draft.join('\n'), n)) return false
    // 第 2 步：DOM 里的段（非空）→ 用它算每段该挂的编号 d。
    // ⛔ 不能直接用 innerText 的行号：空行不算一段，但 DOM 里每一行都是一个 span，
    //    两者会错位（innerText 的第 2 段在 DOM 里可能是第 3 个 span）。
    const segs = collectEditorSegments(el)
    const numberedDoms = []
    let k = 0
    for (const s of segs) {
      if (!s.text.trim()) continue
      k += 1
      if (k > n) break
      numberedDoms.push({
        node: s.node,
        text: s.text.trim(),
        numbering: k,
        currentText: s.text,
        already: NUM_PREFIX.test(s.text.trim()),
      })
    }
    const pending = numberedDoms.filter((d) => !d.already) // 幂等：已有编号的段不动
    if (!pending.length) return false
    const sel = window.getSelection()
    const hadSelection = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode))
    let changed = false
    // 正序替换：每替换一段就重新取一次段列表（DOM 会变，旧的节点引用会失效）
    for (const d of pending) {
      if (!d.node.isConnected) continue
      const range = document.createRange()
      range.selectNodeContents(d.node)
      sel.removeAllRanges()
      sel.addRange(range)
      const ev = new InputEvent('beforeinput', {
        inputType: 'insertReplacementText', bubbles: true, cancelable: true, composed: true,
        data: `${d.numbering}. ${d.text}`,
      })
      d.node.dispatchEvent(ev)
      if (ev.defaultPrevented) changed = true
      await new Promise((r) => setTimeout(r, 40))
    }
    if (hadSelection) {
      // 把光标放回末尾，别让用户下次输入跑到前面去
      const end = document.createRange()
      end.selectNodeContents(el)
      end.collapse(false)
      sel.removeAllRanges()
      sel.addRange(end)
    }
    return changed
  }

  /**
   * 把 Lexical 编辑器里的「段」拆出来：一段 = 一个文本节点（span[data-lexical-text]），
   * 段与段之间是 `<br>`。
   * 返回 [{ node, text }]，顺序与屏幕上一致。
   */
  function collectEditorSegments(el) {
    const segs = []
    const walk = (node) => {
      if (!node) return
      for (const child of Array.from(node.childNodes ?? [])) {
        if (child.nodeType === 3) {
          const t = child.textContent ?? ''
          if (t) segs.push({ node: child, text: t })
          continue
        }
        if (child.nodeType !== 1) continue
        const tag = child.tagName
        if (tag === 'BR') continue // 换行标记，不算一段
        if (child.getAttribute?.('data-lexical-text') === 'true') {
          segs.push({ node: child, text: child.textContent ?? '' })
          continue
        }
        walk(child)
      }
    }
    walk(el)
    return segs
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

  /**
   * 遥控器按键的「图上编号」1..15（与对照图一致）。
   * 之前图上写的是 Linux 内置键码（353/172…），和学习后显示的键名对不上，
   * 用户要求改成从 1 开始的顺序编号（2026-12-10）。键码 ↔ 编号来自你这次实测的 15 个键。
   */
  const KEY_NUMBERS = { 103: 1, 105: 2, 353: 3, 106: 4, 115: 5, 108: 6, 114: 7, 158: 8, 172: 9, 113: 10, 588: 11, 589: 12, 152: 13, 426: 14 }
  /** 浏览器 keyCode → 图上编号（旧绑定没存 raw 时用它兜底，用户不必重新学习）。 */
  const KEY_NUMBERS_BY_KEYCODE = { 38: 1, 37: 2, 13: 3, 39: 4, 175: 5, 40: 6, 174: 7, 166: 8, 172: 9, 173: 10, 588: 11, 589: 12, 152: 13, 426: 14 }
  /** 浏览器只给键名、不给键码时（例如合成事件）按名字兜底。 */
  const KEY_NUMBERS_BY_NAME = { BrowserHome: 9, BrowserBack: 8, Enter: 3, Escape: 8, GoBack: 8, Back: 8 }

  /** 这次按键对应图上的第几号（找不到返回 0）。 */
  function keyNumber(sig) {
    if (!sig) return 0
    // 遥控器经本机服务送来的事件带 raw（Linux 键码），图上编号就按它；浏览器直收的键没有 raw，退回 keyCode/键名
    return KEY_NUMBERS[sig.raw] ?? KEY_NUMBERS_BY_KEYCODE[sig.keyCode] ?? KEY_NUMBERS[sig.keyCode] ?? KEY_NUMBERS_BY_NAME[sig.key] ?? 0
  }

  function labelOf(sig) {
    if (!sig) return ''
    const parts = []
    const num = keyNumber(sig)
    if (num) parts.push(`按键 ${num}`)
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
  //#region 右侧面板导航（2026-12-10 新增）
  /**
   * 「主对话 → 右侧面板」：光标已经在草稿末尾还按 →，就进右侧面板；面板里 ↑↓ 滚动、← / Esc 回输入框。
   * 面板不按具体类名找（会随版本变），只用几何 + overflow 判断：视口右侧、能纵向滚动、够大。
   */
  const rightNav = { active: false, panel: null }

  /**
   * 找右侧边栏的滚动容器。
   * 2026-12-10 实测（用户选 B：文件/详情面板）：
   *   · 常驻 DOM：`div.P3OORG_panel` / `div.P3OORG_panelBody`；tab 版是 `div._tabHost_123xe_164`
   *   · 关闭时整块被推到 left=1400（视口外），所以「是否可见」必须用 left/right 判，不能只看 width
   *   · 里面真正的滚动容器常常是 `_paneBody_*`（overflow:auto），外层是 overflow:hidden
   */
  function findRightPanel() {
    const W = window.innerWidth
    const vis = (r) => r.left > W * 0.5 && r.left < W - 60 && r.width > 200 && r.height > 150
    const cands = []
    for (const el of document.querySelectorAll('div,section,aside,main')) {
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      if (!vis(r)) continue
      const isBody = /panelBody|_paneBody_|_body_/.test(String(el.className))
      const scrollable = /auto|scroll|overlay/.test(cs.overflowY) && el.scrollHeight - el.clientHeight > 20
      if (!isBody && !scrollable) continue
      const room = el.scrollHeight - el.clientHeight
      cands.push({ el, score: room > 0 ? 1e9 + room : r.width * r.height })
    }
    cands.sort((a, b) => b.score - a.score)
    return cands[0]?.el ?? null
  }

  /** 右侧边栏的开关按钮（aria-label 实测：「打开右侧边栏」/「收起右侧边栏」）。 */
  function rightPanelToggle() {
    for (const b of document.querySelectorAll('button,[role="button"]')) {
      const label = `${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''}`
      if (/打开右侧边栏|展开右侧边栏|打开右侧面板/.test(label)) return b
    }
    return null
  }

  function enterRightPanel() {
    const panel = findRightPanel()
    if (!panel) {
      const toggle = rightPanelToggle()
      if (toggle) {
        // 面板还没开：替用户点开它，再等一下重新找（渲染是异步的）
        toggle.click()
        setTimeout(() => {
          const opened = findRightPanel()
          if (!opened) {
            toast(DICT.rightPanelMissing)
            return
          }
          enterRightPanelWith(opened)
        }, 450)
        return true
      }
      toast(DICT.rightPanelMissing)
      return false
    }
    enterRightPanelWith(panel)
    return true
  }

  /** 右侧栏刚打开时常常停在「空面板 / 新标签页」状态，要先点一下「新标签页」才会出现卡片列表。 */
  function openRightLauncher() {
    const panel = rightNav.panel || findRightPanel()
    if (!panel) return false
    const empty = /空面板|新标签页/.test(panel.textContent || '') && rightPanelRows().length === 0
    if (!empty) return false
    for (const b of panel.querySelectorAll('button')) {
      const label = `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`
      if (/新标签页/.test(label)) {
        b.click()
        return true
      }
    }
    return false
  }

  function enterRightPanelWith(panel) {
    rightNav.active = true
    rightNav.panel = panel
    panel.setAttribute('data-remote-keymap-right', '1')
    try {
      panel.focus({ preventScroll: true })
    } catch {
      /* 不可聚焦也无妨，滚动不需要焦点 */
    }
    toast(DICT.rightPanelEntered)
    // 空面板 → 自动打开「新标签页」选择器，让 ↑↓ 立刻有东西可选
    if (openRightLauncher()) {
      setTimeout(() => markRightRow(rightPanelRows(), (rightNav.index = 0)), 400)
    } else {
      setTimeout(() => markRightRow(rightPanelRows(), (rightNav.index = 0)), 250)
    }
  }

  function leaveRightPanel() {
    rightNav.active = false
    rightNav.index = -1
    for (const el of document.querySelectorAll('[data-remote-keymap-active]')) el.removeAttribute('data-remote-keymap-active')
    if (rightNav.panel) rightNav.panel.removeAttribute('data-remote-keymap-right')
    rightNav.panel = null
  }

  /**
   * 右侧边栏里可上下选的「行」。
   * 实测（用户选 B：文件/详情面板）：面板本体是卡片网格（文件 / 上下文 / Git / 新建终端 / 任务管理 / 侧边对话 / 更多），
   * 不可滚动，所以 ↑↓ 应该是在卡片之间移动，而不是滚页面；打开某个 tab 后若出现可滚动容器，再退回滚动。
   */
  function rightPanelRows() {
    const panel = findRightPanel()
    if (!panel) return []
    const all = []
    for (const el of panel.querySelectorAll('button,[role="button"],a,[tabindex="0"]')) {
      const r = el.getBoundingClientRect()
      const text = (el.textContent || '').trim()
      if (!el.getClientRects().length) continue
      if (r.height < 40 || r.height > 170 || r.width < 80) continue
      if (text.length < 2 || text.length > 40) continue
      // 面板工具栏（分栏/全屏/收起/新标签页）不算「选项行」
      if (/分栏|全屏|收起右侧边栏|新标签页|关闭|更多操作/.test(text)) continue
      all.push(el)
    }
    // 去掉被同类祖先包住的重复项（卡片里常套 button）
    return all.filter((el) => !all.some((other) => other !== el && other.contains(el)))
  }

  function markRightRow(rows, index) {
    for (const el of rows) el.removeAttribute('data-remote-keymap-active')
    for (const el of document.querySelectorAll('[data-remote-keymap-active]')) el.removeAttribute('data-remote-keymap-active')
    const row = rows[index]
    if (!row) return
    row.setAttribute('data-remote-keymap-active', '1')
    row.scrollIntoView({ block: 'nearest' })
  }

  function handleRightKey(ev) {
    if (!rightNav.active) return false
    const panel = rightNav.panel
    if (!panel || !panel.isConnected) {
      leaveRightPanel()
      return false
    }
    const key = ev.key
    const swallow = () => {
      if (typeof ev.preventDefault === 'function') ev.preventDefault()
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation()
    }
    // 开始打字 → 退出右侧模式（否则方向键会被一直吞掉）
    if (typeof key === 'string' && key.length === 1 && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      leaveRightPanel()
      return false
    }

    const rows = rightPanelRows()
    rightNav.rows = rows
    if (rows.length) {
      if (rightNav.index < 0 || rightNav.index >= rows.length) rightNav.index = 0
      switch (key) {
        case 'ArrowUp':
        case 'Up':
          rightNav.index = Math.max(0, rightNav.index - 1)
          markRightRow(rows, rightNav.index)
          swallow()
          return true
        case 'ArrowDown':
        case 'Down':
          rightNav.index = Math.min(rows.length - 1, rightNav.index + 1)
          markRightRow(rows, rightNav.index)
          swallow()
          return true
        case 'ArrowRight':
        case 'Enter':
          {
            const row = rows[rightNav.index]
            swallow()
            row?.click()
            // 打开 tab 后焦点回到面板，方便继续用 ↑↓
            setTimeout(() => {
              const fresh = findRightPanel()
              if (fresh) {
                rightNav.panel = fresh
                rightNav.index = 0
                markRightRow(rightPanelRows(), 0)
              }
            }, 500)
          }
          return true
        case 'ArrowLeft':
        case 'Escape':
          leaveRightPanel()
          focusComposer()
          swallow()
          return true
        default:
          return false
      }
    }

    // 面板里没有可选行（例如打开了长文件预览）→ 退回滚动
    const step = Math.max(80, Math.round(panel.clientHeight * 0.35))
    switch (key) {
      case 'ArrowUp':
      case 'Up':
        panel.scrollBy({ top: -step, behavior: 'smooth' })
        swallow()
        return true
      case 'ArrowDown':
      case 'Down':
        panel.scrollBy({ top: step, behavior: 'smooth' })
        swallow()
        return true
      case 'ArrowLeft':
      case 'Escape':
        leaveRightPanel()
        focusComposer()
        swallow()
        return true
      default:
        return false
    }
  }
  //#endregion

  //#region 左侧会话列表导航（2026-12-10 新增）
  /**
   * 用遥控器方向键在左侧会话树里走：
   *   进入（默认绑左方向键）→ 焦点落到当前选中的会话行
   *   ↑ / ↓             → 在会话行之间移动（不打开，只是移焦点）
   *   → / Enter         → 打开这一行（会话=切换；工作区=展开/收起），然后焦点回到输入框
   *   ← / Esc           → 放弃，焦点回到输入框
   * 类名带哈希（`YDXeBa_sessionRow`）每次构建都会变，所以用属性/子串匹配，
   * 并在找不到时退回到 role="treeitem" 的可见行。
   */
  const sidebarNav = { active: false, rows: [], index: -1 }

  function sidebarRows() {
    const leftEdge = Math.max(280, Math.round(window.innerWidth * 0.34))
    const pick = (sel) =>
      [...document.querySelectorAll(sel)].filter((el) => {
        if (!el.getClientRects().length) return false
        const r = el.getBoundingClientRect()
        // 只看左侧边栏里的行：右侧还有「会话地图」等面板，类名长得一样，混进来就会
        // 变成「按上下键在右边栏里跑」（2026-12-10 真机反馈）。
        return r.left < leftEdge
      })
    const ours = [
      ...pick('[class*="_sessionRow"]'),
      ...pick('[class*="_projectRow"]'),
    ]
    if (ours.length) {
      // 按视觉位置排序（树是纵向的），避免 DOM 顺序和显示顺序不一致
      return ours.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    }
    return pick('[role="treeitem"]').sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
  }

  function enterSidebarMode() {
    const rows = sidebarRows()
    if (!rows.length) {
      toast(`没找到左侧会话列表（侧边栏可能是收起状态）`)
      return
    }
    sidebarNav.active = true
    sidebarNav.rows = rows
    // 优先停在「当前会话」那一行，否则停在第一个会话
    const selected = rows.findIndex((el) => /_selected\b/.test(String(el.className)))
    const firstSession = rows.findIndex((el) => /_sessionRow/.test(String(el.className)))
    sidebarNav.index = selected >= 0 ? selected : firstSession >= 0 ? firstSession : 0
    focusSidebarRow()
    toast(DICT.sidebarEntered)
  }

  /** 每次按键重新取行（React 会换节点），并保持当前序号不越界。 */
  function refreshSidebarRows() {
    const fresh = sidebarRows()
    if (!fresh.length) {
      leaveSidebarMode(false)
      return
    }
    const label = sidebarNav.rows[sidebarNav.index]?.textContent
    sidebarNav.rows = fresh
    if (label) {
      const idx = fresh.findIndex((el) => el.textContent === label)
      if (idx >= 0) sidebarNav.index = idx
    }
    sidebarNav.index = Math.min(sidebarNav.index, fresh.length - 1)
  }

  /** 给当前行描个框（不依赖 DOM 焦点，focus 失败也看得见）。 */
  function markSidebarRow() {
    for (const el of document.querySelectorAll('[data-remote-keymap-active]')) {
      el.removeAttribute('data-remote-keymap-active')
      el.style.outline = ''
      el.style.outlineOffset = ''
      el.style.borderRadius = ''
    }
    const row = sidebarNav.rows[sidebarNav.index]
    if (!row) return
    row.setAttribute('data-remote-keymap-active', '1')
    row.style.outline = '2px solid #8ab4f8'
    row.style.outlineOffset = '-2px'
    row.style.borderRadius = '6px'
  }

  function focusSidebarRow() {
    const row = sidebarNav.rows[sidebarNav.index]
    if (!row) return
    try {
      row.focus({ preventScroll: true })
    } catch {
      /* 行不可聚焦也无妨：markSidebarRow 负责让用户看见 */
    }
    row.scrollIntoView({ block: 'nearest' })
    markSidebarRow()
  }

  /**
   * 蓝框落到哪一行，主会话就跟着切到哪一行（不用再按 →）。
   * 220ms 防抖：连按 ↑↓ 只在停下时真正点击，避免来回切会话卡顿。
   */
  function scheduleSidebarOpen() {
    if (sidebarNav.openTimer) clearTimeout(sidebarNav.openTimer)
    sidebarNav.openTimer = setTimeout(() => {
      sidebarNav.openTimer = null
      if (!sidebarNav.active) return
      const row = sidebarNav.rows[sidebarNav.index]
      if (!row) return
      if (/_projectRow/.test(String(row.className))) return
      row.click()
      // 切会话会重渲染列表：只把索引夹回合法范围（不按文本重找，重找会因文本重复/异步而跳位）
      setTimeout(() => {
        if (!sidebarNav.active) return
        sidebarNav.rows = sidebarRows()
        if (sidebarNav.index > sidebarNav.rows.length - 1) sidebarNav.index = sidebarNav.rows.length - 1
        markSidebarRow()
      }, 260)
    }, 220)
  }

  function leaveSidebarMode(refocus) {
    if (sidebarNav.openTimer) {
      clearTimeout(sidebarNav.openTimer)
      sidebarNav.openTimer = null
    }
    for (const el of document.querySelectorAll('[data-remote-keymap-active]')) {
      el.removeAttribute('data-remote-keymap-active')
      el.style.outline = ''
      el.style.outlineOffset = ''
      el.style.borderRadius = ''
    }
    sidebarNav.active = false
    sidebarNav.rows = []
    sidebarNav.index = -1
    if (refocus) setTimeout(focusComposer, 0)
  }

  /**
   * 侧边栏模式下吞掉方向键。返回 true 表示这次按键已处理。
   * 注意：只有在这个模式里才抢 ↑↓←→，正常打字时光标移动不受影响。
   */
  function handleSidebarKey(ev) {
    if (!sidebarNav.active) return false
    // ⚠ 不要用「焦点还在不在树里」当退出条件：DSH 用 React 渲染，行节点会被替换，
    // 进入侧栏后的第一下 ↑↓ 就会因为 activeElement 对不上而退出（真机表现：行上有框，但按 ↑↓ 不动）。
    // 现在只在三种情况下退出：打字、Esc、鼠标点到别处；行列表每次按键都重新取。
    if (typeof ev.key === 'string' && ev.key.length === 1 && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      leaveSidebarMode(false)
      return false
    }
    refreshSidebarRows()
    const stop = () => {
      // 本机服务路径没有 DOM 事件（ev 是按键签名），只需吞掉后续处理
      if (typeof ev?.preventDefault === 'function') ev.preventDefault()
      if (typeof ev?.stopPropagation === 'function') ev.stopPropagation()
    }
    switch (ev.key) {
      case 'ArrowUp':
      case 'Up':
        sidebarNav.index = Math.max(0, sidebarNav.index - 1)
        focusSidebarRow()
        scheduleSidebarOpen()
        stop()
        return true
      case 'ArrowDown':
      case 'Down':
        sidebarNav.index = Math.min(sidebarNav.rows.length - 1, sidebarNav.index + 1)
        focusSidebarRow()
        scheduleSidebarOpen()
        stop()
        return true
      case 'ArrowRight':
      case 'Enter':
        {
          const row = sidebarNav.rows[sidebarNav.index]
          // 工作区行（分组标题）：点一下只是展开/收起，不退出侧栏，让用户继续往下选会话
          if (row && /_projectRow/.test(String(row.className))) {
            row.click()
            stop()
            setTimeout(() => {
              if (!sidebarNav.active) return
              sidebarNav.rows = sidebarRows()
              sidebarNav.index = Math.min(sidebarNav.index, sidebarNav.rows.length - 1)
              focusSidebarRow()
            }, 300)
            return true
          }
          leaveSidebarMode(true)
          if (row) {
            row.click()
            // 切换会话是异步渲染的，等一拍再聚焦输入框
            setTimeout(focusComposer, 120)
            setTimeout(focusComposer, 400)
          }
        }
        stop()
        return true
      case 'ArrowLeft':
      case 'Escape':
        leaveSidebarMode(true)
        stop()
        return true
      case 'Home':
        sidebarNav.index = 0
        focusSidebarRow()
        stop()
        return true
      case 'End':
        sidebarNav.index = sidebarNav.rows.length - 1
        focusSidebarRow()
        stop()
        return true
      default:
        // 在会话列表里开始打字 / 按其他键：退出模式并把焦点交还输入框，
        // 这一次按键交给页面自己处理（返回 false，不吞）。
        leaveSidebarMode(true)
        return false
    }
  }

  /** 侧边栏模式下用鼠标点了别处 → 退出模式（否则方向键会被一直吞掉）。 */
  function installSidebarOutsideGuard() {
    const onPointer = (ev) => {
      if (!sidebarNav.active) return
      const t = ev.target
      if (sidebarNav.rows.some((row) => row === t || row.contains(t))) return
      leaveSidebarMode(false)
    }
    document.addEventListener('pointerdown', onPointer, true)
  }
  //#endregion

  /** 当前可编辑的输入面（可见的那个）。 */
  function activeEditable() {
    // 只要真正的对话输入框：侧栏搜索框也是 input，混进来会把焦点抢到搜索框上。
    const all = [...document.querySelectorAll('[contenteditable="true"]')]
    return all.find((node) => node.getClientRects().length > 0) ?? null
  }

  /**
   * 光标是否已经在这个输入框的最前面。
   * @returns {boolean|null} true=最左；false=还有内容可左移；null=焦点不在输入框里
   */
  function composerCaretAtStart() {
    // 只看「真正有焦点」的那个编辑器：页面里可能同时存在别的 contenteditable（设置页、隐藏编辑器），
    // 用 activeEditable() 取到的未必是焦点所在的那个，会导致误判成「不在编辑器里」。
    const focused = document.activeElement
    const el = focused?.getAttribute?.('contenteditable') === 'true' ? focused : null
    if (!el) return null
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return true
    const range = sel.getRangeAt(0)
    if (!range.collapsed) return false
    if (!el.contains(range.startContainer)) return null
    try {
      const probe = document.createRange()
      probe.selectNodeContents(el)
      probe.setEnd(range.startContainer, range.startOffset)
      return probe.toString().length === 0
    } catch {
      return false
    }
  }

  /** 光标是否在草稿最后面（= 再按右就该进右侧面板）。 */
  function composerCaretAtEnd() {
    const focused = document.activeElement
    const el = focused?.getAttribute?.('contenteditable') === 'true' ? focused : null
    if (!el) return null
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return true
    const range = sel.getRangeAt(0)
    if (!range.collapsed) return false
    if (!el.contains(range.startContainer)) return null
    try {
      const probe = document.createRange()
      probe.selectNodeContents(el)
      probe.setStart(range.startContainer, range.startOffset)
      return probe.toString().length === 0
    } catch {
      return false
    }
  }

  function focusComposer() {
    // 切换会话的瞬间页面上可能同时存在新旧两个编辑器，要挑「看得见」的那个，
    // 否则焦点会落到已卸载的旧节点上（遥控器切会话后打字没反应就是这个原因）。
    const el = activeEditable()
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
      // 右侧「会话地图」面板里也有带 message 类名的节点，且往往更高更宽，
      // 不排除就会「上下键在右边栏滚动」（2026-12-10 真机）。
      if (el.getBoundingClientRect().left > window.innerWidth * 0.5) continue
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
    // 【2026-12-10 修】旧版用 ^(停止.*) 兜底，把「停止生成」这种**中止正在运行的回合**的
    // 按钮也认成了「停止录音」：用户在命令跑到一半按主页键，插件点下去就把命令停了。
    // 现在只认和录音有关的文案，并且优先在语音活动容器 [data-voice-activity] 里找。
    const VOICE_STOP = /^(停止并识别|停止并转写|停止录音|停止识别|停止转写|结束录音|结束识别|停止听写|Stop recording|Stop and transcribe|Stop dictation|Stop listening|End recording)/i
    const NOT_VOICE = /生成|回答|响应|运行|执行|会话|任务|重试|generat|respond|response|execut|session|retry/i
    const isVoiceStop = (el) => {
      if (!el || el.disabled) return false
      if (el.closest('nav,[role="navigation"],aside,[role="menu"]')) return false
      if (el.getClientRects().length === 0) return false
      const label = String(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '').trim()
      if (!label || NOT_VOICE.test(label)) return false
      // 在语音活动容器里的「停止」一定是录音按钮
      if (el.closest('[data-voice-activity]')) return /停止|结束|stop/i.test(label)
      return VOICE_STOP.test(label)
    }
    const stopSelectors = [
      'button[aria-label="停止并识别"]',
      'button[aria-label="停止并转写"]',
      'button[aria-label="停止录音"]',
      'button[aria-label="结束录音"]',
      ...(selectors ?? []).filter((sel) => typeof sel === 'string' && /停止|结束/.test(sel)),
    ]
    for (const sel of stopSelectors) {
      if (!sel || !sel.trim()) continue
      try {
        for (const el of document.querySelectorAll(sel.trim())) {
          if (isVoiceStop(el)) return el
        }
      } catch {
        /* 选择器写错就跳过 */
      }
    }
    for (const el of document.querySelectorAll('button,[role="button"]')) {
      if (isVoiceStop(el)) return el
    }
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
  /** 选区快照：判断「按了左键之后光标有没有真的动」。 */
  function caretSnapshot() {
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return null
    const r = sel.getRangeAt(0)
    return { n: r.startContainer, o: r.startOffset }
  }

  function sameCaret(a, b) {
    if (!a || !b) return false
    return a.n === b.n && a.o === b.o
  }

  /** 按行移动光标（上/下方向键）。Chrome 支持 Selection.modify 的 line 粒度。 */
  function moveCaretByLine(direction) {
    const el = document.querySelector('[contenteditable="true"]')
    if (!el) return false
    el.focus()
    const sel = window.getSelection()
    if (!sel || !sel.modify) return false
    const before = caretSnapshot()
    try {
      sel.modify('move', direction, 'line')
    } catch {
      try {
        sel.modify('move', direction, 'lineboundary')
      } catch {
        return false
      }
    }
    const after = caretSnapshot()
    // 只有一行时上下键不会动，返回 false 让调用方决定要不要做别的
    return !sameCaret(before, after)
  }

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
      // 【2026-12-09 实测结论，改之前务必读完。真机页面 127.0.0.1:3000 逐条验过】
      // DSH 输入框是 Lexical 编辑器，下面这些路**全部无效或有害**：
      //   ① execCommand('insertLineBreak')      → 返回 true，文字完全不变（静默失败，最坑）
      //   ② execCommand('insertText', false,'\n') → 同上，返回 true 但没效果
      //   ③ execCommand('insertHTML', false,'<br>') → 同上
      //   ④ 合成 KeyboardEvent(Shift+Enter)      → Lexical 丢弃 isTrusted=false 的键盘事件，无效果
      //   ⑤ 合成不带 Shift 的 Enter              → ☠️ 会直接发送消息，用户写一半的内容被发出去
      //   ⑥ range.insertNode(<br>)               → 把 <p> 结构拆坏，文字错乱
      //   ⑦ 合成 ClipboardEvent 粘贴 '\n'        → ⚠️ 看着像成功（innerText 里确实有 \n），
      //      但实测 DOM 是 <span>AAA\n</span>，那个 \n 是**字面字符**不是换行；光标落在末尾，
      //      后续输入会跑到它前面变成 "AAABBB\n" —— 假成功，别用。
      // ✅ 唯一正确路径：派发 **beforeinput** 事件，inputType='insertLineBreak'。
      //    实测 Lexical 会接管（defaultPrevented=true），DOM 变成
      //    <p><span>第一段</span><br><span>第二段</span></p>，光标正确落在换行之后。
      //    这条路径不依赖 isTrusted，也不改 DOM 结构，等于让编辑器自己执行换行。
      const target = activeEditable() ?? document.querySelector('[contenteditable="true"]')
      if (target) {
        if (document.activeElement !== target) target.focus()
        try {
          const evt = new InputEvent('beforeinput', {
            inputType: 'insertLineBreak',
            bubbles: true,
            cancelable: true,
            composed: true,
          })
          target.dispatchEvent(evt)
          // defaultPrevented 说明编辑器确实接管了这次输入，换行已经发生
          if (evt.defaultPrevented) return true
        } catch {
          /* InputEvent 构造失败就走下面的兜底 */
        }
      }
      // 兜底：非 Lexical 的普通输入框（设置面板里那种），insertLineBreak 在这里是有效的。
      document.execCommand('insertLineBreak')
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
    /** 这次按键是不是真的 DOM 事件（浏览器模式）。本机服务路径为 null。 */
    sourceEvent: null,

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
            engine.voiceStoppedAt = Date.now()
            // ⛔ 不要加 if (config.autoPunct)：编号也靠这里计时，关掉补标点不该让编号失效
            engine.expectVoicePunct()
            return true
          }

          // ② 中间态（申请权限 / 转写中 / 出错反馈）：此刻没有可点的目标，安静跳过，
          //    等用户下一次按键再说——不要报错，用户会以为遥控器坏了。
          //    例外：feedback（上次录音出错了）官方会显示「重新录音」，
          //    这时按语音键应该重新开一段，而不是什么都不做。
          if (vPhase && vPhase !== 'idle') {
            if (vPhase === 'feedback') {
              // 【2026-12-09 修】feedback 是「上次没识别出来」，官方的重试按钮文案有多种写法，
              // 之前只认 4 个写死的词，认不到就**静默返回** → 用户按了键毫无反应，
              // 还以为「语音插件坏了」。现在：认不到按钮就直接点「开始录音」重新录一段。
              const retry =
                findButtonByLabel([
                  '重新录音',
                  '重试录音',
                  '重新说一遍',
                  '重试',
                  '再试一次',
                  'Retry recording',
                  'Retry',
                  'Record again',
                ]) ?? startBtn
              if (retry) {
                retry.click()
                if (dbg) dbg.runs.push({ actionId, ok: true, retried: true })
                return true
              }
            }
            // 【2026-12-09 修】中间态（requesting / transcribing 等）以前完全静默，
            // 用户连按几次都「没反应」，会以为设备坏了。现在给一条toast说明正在处理，
            // 但仍然不重复触发，避免打断正在进行的转写。
            if (vPhase === 'requesting' || vPhase === 'transcribing') {
              toast(DICT.voiceBusy)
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
          // 【2026-12-10 修】编号从来不出现在真机上的根因：以前「这一段之前是什么」是在**停止**时
          // 才快照的，可官方语音在录音过程中就把文字流进草稿了 → 停止后草稿不再变化，
          // 「这次有没有回填」判定为否，段数永远停在 0。改为**开始录音时**快照。
          engine.voiceDraftBefore = readDraft()
          engine.voiceStartedAt = Date.now()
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
          // 发送成功 = 一条草稿的终点：分段编号从 1 重新开始
          resetVoiceNumbering()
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
        case 'sidebar': {
          // 规则：光标不在最左 → 只左移一格；已经在最左 → 才跳侧边栏。
          // 两种来源要分开处理：
          //   · 浏览器模式（ev 有值）：返回 false 让编辑器原生处理左移，体验最真；
          //   · 本机服务模式（ev === null，--grab 独占）：浏览器根本收不到这个键，
          //     必须自己 moveCaret，否则「返回 false」= 什么都不发生（2026-12-10 真机 bug）。
          const focused = document.activeElement
          const inEditor = focused?.getAttribute?.('contenteditable') === 'true'
          if (inEditor) {
            // 两个判据取并集（缺一会漏）：
            //   ① 光标前面已经没有文字（toString 长度 0）——处理「首行是空段落/有个 <br>」的情况；
            //   ② 左移一格后选区没变——处理「已经在文档最前」的情况。
            // 之前只用 ①，用户按了没反应；只用 ② 时，空段落会把光标挪一下但仍没文字，也要算「到最左」。
            const before = composerCaretAtStart()
            const snap = caretSnapshot()
            const moved = moveCaret('backward', 'character')
            if (before === true || !moved || sameCaret(snap, caretSnapshot())) {
              enterSidebarMode()
              return true
            }
            return true
          }
          // 焦点在别的输入框（设置页搜索框之类）：不抢
          if (focused && /^(INPUT|TEXTAREA)$/.test(focused.tagName)) return false
          enterSidebarMode()
          return true
        }
        case 'sidebarRight': {
          const focused = document.activeElement
          const inEditor = focused?.getAttribute?.('contenteditable') === 'true'
          if (inEditor) {
            const before = composerCaretAtEnd()
            const snap = caretSnapshot()
            const moved = moveCaret('forward', 'character')
            if (before === true || !moved || sameCaret(snap, caretSnapshot())) {
              enterRightPanel()
              return true
            }
            return true
          }
          if (focused && /^(INPUT|TEXTAREA)$/.test(focused.tagName)) return false
          enterRightPanel()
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
          // 翻页幅度：0.3 × 可视高度（2026-12-11 用户：50% 一下跳太多、中间有断档看不见内容；
          // 保留 70% 重叠，上下连续翻页时不会漏读）。用 instant 滚动，避免「连按叠加速度」越翻越远。
          const delta = body.clientHeight * 0.3 * (actionId === 'scrollUp' ? -1 : 1)
          try {
            body.scrollBy({ top: delta, behavior: 'auto' })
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

    /**
     * 本机服务模式下的方向键默认行为（返回 true 表示已处理）：
     *   ← 光标左移一格；已经在最左 → 进左侧会话列表
     *   → 光标右移一格
     *   ↑↓ 在侧栏模式里选会话（非侧栏模式不处理，免得误抢）
     * 用户如果自己把方向键绑了动作，这里让位（actionFor 命中就返回 false）。
     */
    handleDaemonArrow(sig) {
      const key = sig?.key
      if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown') return false
      // ⚠ 顺序不能反：↑↓ 现在默认绑了「翻历史」，先查 actionFor 会让侧栏模式永远收不到 ↑↓
      // （0.4.7 真机：蓝框出现但按不动，就是这个原因）。
      if (sidebarNav.active) return handleSidebarKey(sig)
      if (rightNav.active) return handleRightKey(sig)
      if (this.actionFor(sig)) return false
      if (!activeEditable()) return false
      if (key === 'ArrowLeft') {
        if (composerCaretAtStart() === true) {
          enterSidebarMode()
          return true
        }
        return moveCaret('backward', 'character')
      }
      if (key === 'ArrowRight') {
        // 光标已在草稿末尾 → 进右侧边栏（用户选 B：文件/详情面板）；否则照常右移一格
        if (composerCaretAtEnd() === true) {
          enterRightPanel()
          return true
        }
        return moveCaret('forward', 'character')
      }
      return false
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

      // 侧边栏导航模式：先截获方向键，别让它们落到输入框/页面滚动上
      if (ev && handleSidebarKey(ev)) return
      if (ev && handleRightKey(ev)) return

      this.handle(sig, ev)
    },

    /**
     * 执行按键对应的动作。
     * ev === null 表示按键来自本机按键服务（daemon 直接调用，不经过合成 DOM 事件），
     * 因为页面自己的处理器会在 window/document 的 capture 阶段吞掉 Enter 之类的键。
     */
    handle(sig, ev) {
      this.sourceEvent = ev ?? null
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
        this.releaseVoice(config)
      }
    },

    /**
     * 松开语音键 = 结束录音。
     * 单独抽出来，是因为「松开」有两个来源：
     *   ① 浏览器路径：window 的 keyup 事件（onUp 里调）
     *   ② 本机服务路径：daemon 转发物理键的松开事件（handleDaemonEvent 里调）
     * 以前只有 ①，而本机服务只转发「按下」，于是按住说话永远等不到松开 → 录音不会停。
     */
    releaseVoice(config) {
      // 录音中麦克风按钮已变成「停止并识别」
      // 只在真有停止按钮时点它；没有就安静跳过，不要去点「开始录音」把录音重新开一遍。
      const stopBtn = findStopButton(config.voiceSelectors)
      if (stopBtn) {
        stopBtn.click()
        this.voiceStoppedAt = Date.now()
        // ⛔ 同上：编号与补标点互不依赖
        this.expectVoicePunct()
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
    /**
     * 一段语音回填完成后的收尾：拆行 → 清水词 → 补标点 → 编号。
     * 抽成独立方法是为了能在真实页面上被验证脚本直接调用（见 __test.finishVoiceSegment），
     * 逻辑与定时器里调用的**完全同一条路**，不是另写一份。
     */
    async finishVoiceSegment(before, now) {
      const cfg = store.get()
      voiceState.count += 1
      const el = document.querySelector('[contenteditable="true"]')
      // ① 先拆行：第二次说的往往粘在第一段尾巴上，不拆开就没法按段编号
      // 【2026-12-10 修·真机】拆行是异步提交的（beforeinput → Lexical 下一拍才重建段落）。
      // 原来拆完立刻编号，读到的还是「一行」，于是编号被静默跳过——用户看到的正是
      // 「换行成功、编号没有」。所以拆行动作发生后必须先等 DOM 落地。
      const didSplit = Boolean(el && voiceState.count >= 2 && splitAppendedSegment(el, before, now))
      if (didSplit) await sleep(200)
      // ② 清口水词（只动刚进来的这一段）
      if (el && cfg.cleanFillers) {
        cleanLastSegmentFillers(el, cfg.fillerWords)
        await sleep(60)
      }
      // ③ 补标点
      if (cfg.autoPunct) insertPunct(cfg.autoPunct)
      // ④ 编号（幂等，重复调用不会变成 1. 1. 1.）
      // ⛔ 无条件调用，不能包在 if (autoPunct) 里：编号与「补标点」是两个独立功能，
      //    用户把标点设成「不补」时编号照样要工作。
      if (el && voiceState.count >= 2) {
        const want = voiceState.count
        await applyVoiceNumbering(want, el)
        // 兜底：真机上 DOM 提交偶尔晚一点，10 秒内重试一次，避免「编号偶尔不出来」
        if (!/^\s*1[.、]\s*\S/.test(String(el.innerText ?? ''))) {
          await sleep(300)
          await applyVoiceNumbering(want, el)
        }
      }
      return voiceState.count
    },

    expectVoicePunct() {
      const cfg = store.get()
      const mark = cfg.autoPunct
      // 【2026-12-09】即使没开自动标点，也要盯这次回填——分段编号需要知道「这一段是什么时候落进草稿的」
      const quietMs = Math.max(200, Number(cfg.autoPunctQuietMs) || 800)
      this.punctWatch?.stop?.()
      // 【2026-12-10 修】优先用**开始录音时**拍的草稿快照：官方语音在录音过程中就流式写草稿，
      // 停止后再拍快照会拍到「已经有文字」的版本，导致这次回填被判成「没变化」，段数永远不涨。
      const before = typeof engine.voiceDraftBefore === 'string' ? engine.voiceDraftBefore : readDraft()
      engine.voiceDraftBefore = null // 只给这一次用
      let last = readDraft()
      let lastChange = Date.now()
      const started = Date.now()
      const timer = setInterval(() => {
        const now = readDraft()
        if (now !== last) {
          last = now
          lastChange = Date.now()
        }
        const grew = now.length > before.length
        // 【2026-12-09 修】以前只认「变长」。但第二段语音可能被插到光标处（长度可能不变），
        // 用户中途删几个字也会让长度不增反减 → 漏计一段，编号就不出现。
        // 改成「内容变了就算」：只要和开始时不同，就说明这次真的回填了文字。
        const filled = grew || (now.trim() !== before.trim() && now.trim().length > 0)
        const settled = Date.now() - lastChange > quietMs
        // 【2026-12-10 修】「变了且安静下来」就算完成；不再要求 grew（录音中途就写进草稿的情况 grew 为假）
        if ((filled && settled) || Date.now() - started > 20000) {
          clearInterval(timer)
          this.punctWatch = null
          // async：拆行要等 DOM 提交，不能同步阻塞在这里（fire-and-forget 即可）
          if (filled && now.trim()) void this.finishVoiceSegment(before, now)
        }
      }, 250)
      this.punctWatch = { stop: () => clearInterval(timer) }
    },

    /**
     * 迟到的转写兜底：20 秒窗口过了才出文字的（网络慢、长句），
     * 在页面重新获得焦点/切回前台时再检查一次，仍然缺标点就补上。
     */
    latePunctCheck() {
      // 先做一次「草稿被清空 → 编号归零」的兜底：用户可能直接选中删除或用了别的发送方式，
      // 那种情况下不会走 case 'send'，靠这里复位，免得下一次语音一上来就是「2. 」。
      if (voiceState.count > 0 && !readDraft().trim()) resetVoiceNumbering()
      const mark = store.get().autoPunct
      if (!mark) return
      if (this.punctWatch) return // 正常窗口内还在盯，交给它
      const waited = Date.now() - (this.voiceStoppedAt || 0)
      if (!this.voiceStoppedAt || waited < 20000) return
      if (waited > 5 * 60 * 1000) return // 太久不管，免得给用户后打的字补标点
      if (insertPunct(mark)) this.voiceStoppedAt = 0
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
      // raw = 遥控器物理键的 Linux 键码（103/105/353…），对照图上的 1–15 编号就是按它编的。
      const sig = { key: m.key, code: m.code ?? '', keyCode: m.keyCode ?? 0, raw: m.raw ?? 0, location: 0 }
      // 本机服务会转发物理键的「松开」事件（phase='up'）。
      // 「按住说话」要靠它结束录音；以前服务只转发「按下」，于是录音永远停不下来。
      if (m.phase === 'up') {
        try {
          this.handleDaemonRelease(sig)
        } catch (err) {
          store.note({ daemonRunError: String(err) })
        }
        return
      }
      // --grab 是独占设备：浏览器一个方向键都收不到，所以「没绑动作」时要由
      // 这里补默认行为，否则用户按方向键光标纹丝不动（2026-12-10 真机反馈）。
      if (engine.handleDaemonArrow(sig)) return
      try {
        engine.handle(sig, null)
      } catch (err) {
        store.note({ daemonRunError: String(err) })
      }
    },

    /** 处理来自本机按键服务的「松开」事件（当前只有「按住说话」用得上）。 */
    handleDaemonRelease(sig) {
      const config = store.get()
      const dbg = window.__dshRemoteKeymap?.debug
      if (!config.enabled) {
        if (dbg) dbg.runs.push({ actionId: 'voice-release', ok: false, skipped: 'disabled' })
        return
      }
      if (this.learning) return
      const act = this.actionFor(sig)
      if (dbg) {
        dbg.runs.push({
          actionId: 'voice-release',
          ok: true,
          matched: Boolean(act),
          action: act?.id ?? null,
          mode: config.voiceMode,
          held: this.voiceHeld,
        })
      }
      if (!act) return
      if (act.id === 'voice' && config.voiceMode === 'hold' && this.voiceHeld) {
        this.voiceHeld = false
        this.releaseVoice(config)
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
      installSidebarOutsideGuard()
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
  // 客户端插件只能单文件加载，所以由 bin/build-diagram.mjs 把「用户那张正面+侧面照片」
  // 加好编号后内联到这里（data URI）。换照片/挪编号只改那个脚本里的 KEYS，不要手改下面这行。
  /* <remote-diagram> */
  const REMOTE_IMG = "data:image/jpeg;base64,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"
  /* </remote-diagram> */

  /** 把内联的照片图渲染出来（编号 = 按键的内置 keycode，绑键时对照用）。 */
  function remoteDiagram(h, width = 380) {
    return h('img', {
      src: REMOTE_IMG,
      alt: '遥控器按键对照：正面与右侧面，标着每个键的内置编号',
      width,
      height: Math.round((width * 1430) / 812),
      style: { display: 'block', width: `${width}px`, maxWidth: '100%', height: 'auto', borderRadius: '10px', border: '1px solid var(--dsw-alias-border-l2)' },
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
    // 本机按键服务是否在线：null=还没探过，true/false=探测结果。每 15 秒刷新一次。
    const [daemonOnline, setDaemonOnline] = React.useState(null)
    const [installOpen, setInstallOpen] = React.useState(false)

    React.useEffect(() => {
      let alive = true
      const probe = () => {
        fetch(`${DAEMON_URL.replace('/events', '/healthz')}`, { cache: 'no-store' })
          .then((r) => { if (alive) setDaemonOnline(Boolean(r && r.ok)) })
          .catch(() => { if (alive) setDaemonOnline(false) })
      }
      probe()
      const timer = setInterval(probe, 15000)
      return () => { alive = false; clearInterval(timer) }
    }, [])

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

    const rows = ACTIONS.flatMap((act) => {
      const bound = config.bindings?.[act.id]
      const isLearning = learning === act.id
      const row = h(
        'tr',
        { key: act.id },
        h('td', { style: { padding: '6px 10px' } }, actionLabel(act)),
        h(
          'td',
          { style: { padding: '6px 10px', fontFamily: 'ui-monospace,monospace', fontSize: '12px', color: bound ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)' } },
          isLearning ? t('learning') : bound ? labelOf(bound) : t('unbound'),
          bound && isDeadKey(bound)
            ? h('span', { style: { marginLeft: '6px', color: 'var(--dsw-alias-state-error-primary)', fontSize: '11px' } }, `✖ ${t('deadKey')}`)
            : bound && isTypingKey(bound)
              ? h('span', { style: { marginLeft: '6px', color: 'var(--dsw-alias-state-error-primary)', fontSize: '11px' } }, `⚠ ${t('typingKey')}`)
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
                border: '1px solid ' + (isLearning ? 'var(--dsw-alias-state-business-primary)' : 'var(--dsw-alias-border-l3)'),
                background: isLearning ? 'rgba(138,180,248,.16)' : 'transparent',
                color: 'var(--dsw-alias-label-primary)',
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
                border: '1px solid var(--dsw-alias-border-l3)',
                background: 'transparent',
                color: bound ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
                cursor: bound ? 'pointer' : 'default',
                fontSize: '12px',
              },
            },
            t('clear'),
          ),
        ),
      )
      // 「插入一段文本」要插什么，就地填：只有绑了这个动作时才出现，不用跑去高级区找
      if (act.id !== 'insert' || !bound) return [row]
      return [
        row,
        h(
          'tr',
          { key: `${act.id}-value` },
          h(
            'td',
            { colSpan: 3, style: { padding: '0 10px 8px' } },
            h(
              'div',
              { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
              h('span', null, t('insertText')),
              h('input', {
                value: config.insertText ?? '',
                onChange: (ev) => patch({ insertText: ev.target.value }),
                style: {
                  flex: '1 1 220px',
                  maxWidth: '320px',
                  boxSizing: 'border-box',
                  background: 'var(--dsw-alias-bg-layer-1)',
                  color: 'var(--dsw-alias-label-primary)',
                  border: '1px solid var(--dsw-alias-border-l3)',
                  borderRadius: '6px',
                  padding: '5px 8px',
                  fontSize: '12px',
                },
              }),
            ),
          ),
        ),
      ]
    })

    // 「第一步 / 第二步 / 第三步」样式的徽标：蓝底蓝字，和琥珀色的排错框区分开
    const stepBadge = (label) =>
      h(
        'span',
        {
          style: {
            flex: '0 0 auto',
            marginTop: '1px',
            padding: '1px 9px',
            borderRadius: '999px',
            fontSize: '11.5px',
            fontWeight: 600,
            lineHeight: '18px',
            whiteSpace: 'nowrap',
            background: 'var(--dsw-alias-state-business-tertiary)',
            color: 'var(--dsw-alias-state-business-primary)',
          },
        },
        label,
      )

    // ── 系统说明（只做说明，不改行为）──
    // 为什么要有这块：插件本身是纯浏览器 JS，三个系统都能装、都能开设置页；
    // 但 remotekeyd 只读 Linux 的 /dev/input，所以 Windows / macOS 上「遥控器硬件相关」的功能没有信号来源。
    // 不写清楚的话，非 Linux 用户会以为插件坏了。这里只做**说明**，不改变任何功能。
    const detectOs = () => {
      try {
        const p = String(
          (typeof navigator !== 'undefined' && (navigator.userAgentData?.platform || navigator.platform)) || '',
        ).toLowerCase()
        const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '').toLowerCase()
        if (/mac|iphone|ipad|darwin/.test(p) || /mac os x/.test(ua)) return 'mac'
        if (/win/.test(p) || /windows nt/.test(ua)) return 'win'
        if (/linux|x11/.test(p) || /linux/.test(ua)) return 'linux'
        return 'other'
      } catch {
        return 'other'
      }
    }
    const osName = (() => {
      switch (detectOs()) {
        case 'linux':
          return 'Linux'
        case 'win':
          return 'Windows'
        case 'mac':
          return 'macOS'
        default:
          return '未知系统'
      }
    })()
    const osIsLinux = detectOs() === 'linux'
    // 每行：[功能名, Linux 上, 本系统上]
    const osRows = [
      [t('osFeaturePanel'), true, true],
      [t('osFeatureShortcuts'), true, true],
      [t('osFeatureLearn'), true, osIsLinux],
      [t('osFeatureVoice'), true, osIsLinux],
      [t('osFeatureVolume'), true, osIsLinux],
      [t('osFeatureHold'), true, osIsLinux],
      [t('osFeatureDaemon'), true, osIsLinux],
    ]
    const osPanel = h(
      'div',
      {
        style: {
          margin: '0 0 12px',
          padding: '10px 12px',
          borderRadius: '8px',
          border: '1px solid var(--dsw-alias-border-l2)',
          background: 'var(--dsw-alias-bg-layer-1)',
          fontSize: '12px',
          lineHeight: 1.6,
        },
      },
      h('div', { style: { fontWeight: 600, marginBottom: '6px', color: 'var(--dsw-alias-label-primary)' } }, t('osBanner')(osName)),
      h(
        'table',
        { style: { borderCollapse: 'collapse', fontSize: '12px', margin: '0 0 6px' } },
        h('thead', null, h('tr', null,
          h('th', { style: { textAlign: 'left', padding: '2px 14px 2px 0', color: 'var(--dsw-alias-label-secondary)', fontWeight: 500 } }, t('osColFeature')),
          h('th', { style: { textAlign: 'left', padding: '2px 0', color: 'var(--dsw-alias-label-secondary)', fontWeight: 500 } }, t('osColHere')),
        )),
        h('tbody', null, osRows.map(([name, , ok]) =>
          h('tr', { key: name },
            h('td', { style: { padding: '2px 14px 2px 0', color: 'var(--dsw-alias-label-primary)' } }, name),
            h('td', { style: { padding: '2px 0', color: ok ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-tertiary)' } }, ok ? t('osYes') : t('osNo')),
          ),
        )),
      ),
      h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px' } }, t('osNote')),
    )

    // 扫描按键 = 「第 2 步绑不上」时的第一诊断手段：按一遍遥控器，看浏览器真正收到了什么。
    // 放在第 2 步旁边，而不是藏进「高级」——它解决的就是第 2 步的问题。
    // 琥珀色小框：和上面蓝色的「第一步/第二步/第三步」徽标拉开，一眼能看出它是「出问题才用」的
    // ── 本机服务安装引导（用户点「不会装？看这里」才展开）──────────────────
    const INSTALL_CMD = 'curl -fsSL https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/tools/install-daemon.sh | bash'
    const INSTALL_CMD_NPM = 'npx --yes dsh-remote-keymap-install-daemon'
    const copyLine = (text, okMsg) => {
      const done = () => toast(okMsg)
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done))
      } else {
        fallbackCopy(text, done)
      }
    }
    const fallbackCopy = (text, done) => {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch { /* 走下面的人工复制 */ }
      document.body.removeChild(ta)
      done()
    }
    const codeBox = (text, key) =>
      h(
        'div',
        { key, style: { display: 'flex', gap: '8px', alignItems: 'stretch', margin: '6px 0' } },
        h(
          'code',
          {
            style: {
              flex: '1 1 auto', minWidth: '0', padding: '8px 10px', borderRadius: '6px',
              background: 'var(--dsw-alias-bg-inset, rgba(127,127,127,0.12))',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11.5px',
              lineHeight: '1.55', wordBreak: 'break-all', userSelect: 'all',
            },
          },
          text,
        ),
        h('button', { type: 'button', style: { flex: '0 0 auto', cursor: 'pointer' }, onClick: () => copyLine(text, t('installCopied')) }, t('installCopyCmd')),
      )

    const installPanel = installOpen
      ? h(
          'div',
          {
            style: {
              marginTop: '8px', padding: '10px 12px', borderRadius: '8px',
              border: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.28))',
              background: 'var(--dsw-alias-bg-elevated, rgba(127,127,127,0.06))',
              fontSize: '12px', lineHeight: '1.7',
            },
          },
          h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, t('installTitle')),
          h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px' } }, t('installPrereq')),
          h('div', { style: { marginTop: '8px' } }, t('installStep1')),
          codeBox(INSTALL_CMD, 'cmd'),
          h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px' } }, t('installHttpNote')),
          codeBox(INSTALL_CMD_NPM, 'cmd-npm'),
          h('div', { style: { marginTop: '8px' } }, t('installStep2')),
          h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px', marginTop: '8px' } }, t('installNote')),
        )
      : null

    const scanPanel = h(
      'div',
      {
        style: {
          marginTop: '8px',
          padding: '10px 12px',
          borderRadius: '8px',
          border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent)',
          background: 'var(--dsw-alias-state-warn-tertiary)',
        },
      },
      h(
        'div',
        { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
        h(
          'button',
          {
            type: 'button',
            onClick: () => engine.beginScan(15000),
            style: {
              padding: '4px 12px',
              borderRadius: '6px',
              border: '1px solid ' + (diag.scanning ? 'var(--dsw-alias-state-business-primary)' : 'var(--dsw-alias-border-l3)'),
              background: diag.scanning ? 'rgba(138,180,248,.16)' : 'transparent',
              color: 'var(--dsw-alias-label-primary)',
              cursor: 'pointer',
              fontSize: '12px',
            },
          },
          t('scanStart'),
        ),
        h(
          'span',
          { style: { color: diag.scanning ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-state-warn-label)', fontSize: '11.5px', lineHeight: 1.6, flex: '1 1 260px' } },
          diag.scanning ? t('scanHint') : t('scanWhy'),
        ),
        diag.scanList?.length
          ? h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  const text = diag.scanList.map((x) => `${x.key}\t${x.code}\t${x.keyCode}\t${x.n}`).join('\n')
                  try {
                    navigator.clipboard?.writeText(text)
                  } catch {
                    /* 剪贴板不可用就靠肉眼读 */
                  }
                },
                style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', fontSize: '12px' },
              },
              t('scanCopy'),
            )
          : null,
      ),
      diag.scanList?.length
        ? h(
            'div',
            { style: { marginTop: '6px' } },
            h('div', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', marginBottom: '4px' } }, t('scanCount')(diag.scanList.length)),
            h(
              'table',
              { style: { width: '100%', borderCollapse: 'collapse', fontSize: '12px', fontFamily: 'ui-monospace,monospace' } },
              h('thead', null, h('tr', null,
                ['Key', 'code', 'keyCode', 'n'].map((x) => h('th', { key: x, style: { textAlign: 'left', padding: '4px 8px', color: 'var(--dsw-alias-label-secondary)', fontWeight: 500 } }, x)),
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
    )

    return h(
      'section',
      { style: { padding: '14px 0', borderTop: '1px solid var(--dsw-alias-bg-layer-1)' } },

      // ── 标题 + 总开关 ──
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '2px', flexWrap: 'wrap' } },
        h('h3', { style: { margin: 0, fontSize: '14px' } }, t('title')),
        Switch ? h(Switch, { checked: Boolean(config.enabled), onChange: (value) => patch({ enabled: Boolean(value) }) }) : null,
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' } }, t('enabledHint')),
      ),
      h('p', { style: { margin: '0 0 10px', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: 1.6 } }, t('description')),

      // ── 当前系统可用功能说明（纯说明，不改行为）──
      osPanel,

      // ── 三步上手：每一步紧挨着它要操作的那个控件 ──
      // 编号写成「第一步/第二步/第三步」而不是 1./2./3.：中文里读起来更清楚，也不会被当成普通列表。
      h(
        'ol',
        { style: { margin: '0 0 4px', padding: 0, listStyle: 'none', color: 'var(--dsw-alias-label-secondary)', fontSize: '13px', lineHeight: 1.7 } },
        h(
          'li',
          { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '10px' } },
          stepBadge(t('step1Label')),
          h(
            'div',
            { style: { flex: '1 1 auto', minWidth: 0 } },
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
            h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px', lineHeight: 1.6, marginTop: '2px' } }, t('sourceHint')),
            // 本机服务的在线状态 + 安装入口。只在选「本机服务」且探测不到时提示，避免打扰用浏览器模式的用户。
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '6px', fontSize: '11.5px' } },
              daemonOnline === null
                ? null
                : h(
                    'span',
                    { style: { color: daemonOnline ? 'var(--dsw-alias-label-tertiary)' : 'var(--dsw-alias-label-warning, #c98a00)' } },
                    daemonOnline ? `● ${t('installAlready')}` : `○ ${t('installOffline')}`,
                  ),
              daemonOnline === false
                ? h(
                    'button',
                    { type: 'button', style: { cursor: 'pointer', fontSize: '11.5px' }, onClick: () => setInstallOpen((v) => !v) },
                    installOpen ? `${t('installBtn')} ▴` : `${t('installBtn')} ▾`,
                  )
                : null,
            ),
            installPanel,
          ),
        ),
        h(
          'li',
          { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '10px' } },
          stepBadge(t('step2Label')),
          h(
            'div',
            { style: { flex: '1 1 auto', minWidth: 0 } },
            h('span', null, t('step2')),
            h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px', lineHeight: 1.6 } }, t('learnHint')),
            scanPanel,
          ),
        ),
        h(
          'li',
          { style: { display: 'flex', gap: '10px', alignItems: 'flex-start' } },
          stepBadge(t('step3Label')),
          h('div', { style: { flex: '1 1 auto', minWidth: 0 } }, t('step3')),
        ),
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
                border: '1px solid var(--dsw-alias-state-business-primary)',
                background: 'rgba(138,180,248,.14)',
                color: 'var(--dsw-alias-label-primary)',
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
                border: '1px solid var(--dsw-alias-state-warn-primary)',
                background: 'rgba(249,171,0,.12)',
                color: 'var(--dsw-alias-state-warn-label)',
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
                  border: '1px solid var(--dsw-alias-state-warn-primary)',
                  background: 'transparent',
                  color: 'var(--dsw-alias-state-warn-label)',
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
          h('th', { style: { textAlign: 'left', padding: '6px 10px', color: 'var(--dsw-alias-label-secondary)', fontWeight: 500 } }, t('action')),
          h('th', { style: { textAlign: 'left', padding: '6px 10px', color: 'var(--dsw-alias-label-secondary)', fontWeight: 500 } }, t('currentKey')),
          h('th', null),
        )),
        h('tbody', null, rows),
      ),
      h('p', { style: { margin: '0 0 14px', color: 'var(--dsw-alias-state-warn-label)', fontSize: '12px' } }, t('keyHint')),

      // ── 语音键的行为（与绑定表并列的第二组设置）──
      h('div', { style: { fontSize: '13px', fontWeight: 600, margin: '0 0 6px' } }, t('voiceSection')),
      h(
        'div',
        { style: { display: 'flex', gap: '18px', alignItems: 'center', marginBottom: '8px', fontSize: '13px', flexWrap: 'wrap' } },
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('voiceMode')),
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
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('autoPunct')),
        h(
          'select',
          {
            value: config.autoPunct ?? '。',
            onChange: (e) => patch({ autoPunct: e.target.value }),
            style: { background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '3px 6px', fontSize: '13px' },
          },
          ...[
            ['。', t('punctFullStop')],
            ['，', t('punctComma')],
            ['？', t('punctQuestion')],
            ['！', t('punctExclaim')],
            ['', t('punctNone')],
          ].map(([value, label]) => h('option', { key: value || 'none', value }, label)),
        ),
        h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, t('autoPunctHint')),
      ),

      // 口水词清理：开/关 + 可编辑词表（用户 2026-12-10 需求）
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px', fontSize: '13px', flexWrap: 'wrap' } },
        h(
          'label',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
          h('input', {
            type: 'checkbox',
            checked: Boolean(config.cleanFillers),
            onChange: (e) => patch({ cleanFillers: e.target.checked }),
          }),
          h('span', null, t('cleanFillers')),
        ),
        h('input', {
          type: 'text',
          value: String(config.fillerWords ?? ''),
          placeholder: '嗯,呃,额',
          onChange: (e) => patch({ fillerWords: e.target.value }),
          style: { flex: '1 1 180px', minWidth: '140px', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '3px 6px', fontSize: '13px' },
        }),
        h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, t('fillerWordsHint')),
      ),

      // 语音键按了没反应时用：先确认插件到底有没有在页面里找到那个按钮
      h(
        'div',
        { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px', fontSize: '13px' } },
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('voiceProbeWhy')),
        h(
          'button',
          {
            type: 'button',
            onClick: probeVoice,
            style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', fontSize: '12px' },
          },
          t('findVoice'),
        ),
        diag.voiceProbe
          ? h(
              'span',
              { style: { color: diag.voiceProbe.ok ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)', fontSize: '12px' } },
              diag.voiceProbe.ok ? `${t('findVoiceOk')}: ${diag.voiceProbe.text}` : t('findVoiceFail'),
            )
          : null,
      ),

      // ── 折叠：遥控器按键对照（正 / 侧面，带内置编号）──
      h(
        'details',
        { style: { borderTop: '1px solid var(--dsw-alias-bg-layer-1)', padding: '10px 0 0', marginTop: '4px' } },
        h('summary', { style: { cursor: 'pointer', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)', userSelect: 'none' } }, t('remoteDiagram')),
        h('div', { style: { margin: '10px 0 4px', display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' } },
          remoteDiagram(h),
        ),
        h('p', { style: { margin: '6px 0 0', color: 'var(--dsw-alias-label-tertiary)', fontSize: '11.5px', lineHeight: 1.6 } }, t('remoteDiagramHint')),
      ),

      // ── 折叠：高级 / 排错 ──
      h(
        'details',
        { style: { borderTop: '1px solid var(--dsw-alias-bg-layer-1)', padding: '10px 0 0', marginTop: '4px' } },
        h('summary', { style: { cursor: 'pointer', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)', userSelect: 'none' } }, t('advanced')),
        h('div', { style: { marginTop: '10px' } },

          h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginBottom: '4px' } }, t('voiceSelectors')),
          h('textarea', {
            value: (config.voiceSelectors ?? []).join('\n'),
            rows: 3,
            spellCheck: false,
            onChange: (ev) => patch({ voiceSelectors: ev.target.value.split('\n').map((s) => s.trim()).filter(Boolean) }),
            style: { width: '100%', maxWidth: '520px', boxSizing: 'border-box', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l3)', borderRadius: '6px', padding: '6px 8px', fontFamily: 'ui-monospace,monospace', fontSize: '12px', marginBottom: '10px' },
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
                toast(t('resetDone'))
              },
              style: { padding: '4px 12px', borderRadius: '6px', border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', fontSize: '12px' },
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
        version: '0.5.0',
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
      // 调试：模拟「本机服务」送来一个按键（--grab 独占时浏览器收不到真键，只能这样验）
      window.__dshRemoteKeymap.simulateDaemonKey = (sig) => (engine.handleDaemonArrow(sig) ? true : engine.handle(sig, null))
      window.__dshRemoteKeymap.debugSidebar = () => ({ active: sidebarNav.active, rows: sidebarNav.rows.length, index: sidebarNav.index, atStart: composerCaretAtStart(), el: document.activeElement?.className?.toString().slice(0, 40) })
      window.__dshRemoteKeymap.debugRight = () => ({
        active: rightNav.active,
        found: findRightPanel()?.className?.toString?.().slice(0, 50) ?? null,
        rows: rightPanelRows().length,
        index: rightNav.index,
        top: findRightPanel()?.scrollTop ?? null,
        max: findRightPanel() ? findRightPanel().scrollHeight - findRightPanel().clientHeight : null,
      })
      window.__dshRemoteKeymap.enterRight = () => enterRightPanel()
      window.__dshRemoteKeymap.scanList = () => engine.scanList
      // 调试：分段编号的纯函数 + 把编号真的写进编辑器（验证脚本用它）
      window.__dshRemoteKeymap.__test = {
        numberVoiceSegments,
        stripFillers,
        parseFillerWords,
        cleanLastSegmentFillers,
        splitAppendedSegment,
        finishVoiceSegment: (before, now) => engine.finishVoiceSegment(before, now),
        voiceState,
        readDraft,
        applyVoiceNumbering: (n) => applyVoiceNumbering(n, document.querySelector('[contenteditable="true"]')),
        voiceState: () => ({ count: voiceState.count, lastLen: voiceState.lastLen }),
        resetVoiceNumbering,
      }
      // 调试：直接把某个按键交给动作执行器（不起事件），也方便无遥控器时验证动作
      window.__dshRemoteKeymap.press = (key, keyCode) => engine.handle({ key, code: '', keyCode, location: 0 }, null)
      // 调试：模拟本机按键服务发来的「松开」事件（按住说话靠它结束录音）
      window.__dshRemoteKeymap.release = (key, keyCode) =>
        engine.handleDaemonRelease({ key, code: '', keyCode, location: 0 })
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
      el.textContent =
        `/* dsh-remote-keymap：只约束自己渲染的元素，不碰宿主样式 */
         [data-remote-keymap-active] {
           outline: 2px solid #1a73e8 !important;
           outline-offset: 2px !important;
           border-radius: 10px;
           background: rgba(26,115,232,.10) !important;
         }`
      document.head.appendChild(el)
      return () => el.remove()
    }, 'dsh-remote-keymap: styles')

    // 监听器立刻装上：首页（还没进会话）dock 槽不渲染，但按键也该能用。
    engine.bind()

    // 迟到的转写：切回标签页/重新聚焦时补一次标点（正常窗口内由 punctWatch 负责）
    const onBack = () => engine.latePunctCheck()
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    ctx.effect(() => () => {
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
    }, 'dsh-remote-keymap: punct-late-check')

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
    __test: { signatureOf, sameSignature, labelOf, computeDelete, DEFAULT_CONFIG, ACTIONS, numberVoiceSegments, stripFillers, parseFillerWords, splitAppendedSegment },
  }
}})
