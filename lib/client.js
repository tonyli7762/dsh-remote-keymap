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
        version: '0.4.14',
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
