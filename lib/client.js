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
    remoteDiagram: `Remote button chart (numbered 1–15)`,
    sidebarEntered: `Session list: ↑↓ choose, → open, Esc cancel`,
    rightPanelEntered: `Right panel: ↑↓ scroll, ← / Esc back`,
    rightPanelMissing: `No scrollable panel on the right`,
    remoteDiagramHint: `The 1–15 numbers on the chart match the “Key N” labels in the table below. The mic button (black, #8) sends no keyboard event — bind any other button as the voice key.`,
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
    remoteDiagram: `遥控器按键对照（1–15 号）`,
    sidebarEntered: `已进入会话列表：↑↓ 选择，→ 打开，Esc 退出`,
    rightPanelEntered: `已进入右侧面板：↑↓ 滚动，← / Esc 回输入框`,
    rightPanelMissing: `右侧没有可滚动的面板`,
    remoteDiagramHint: `图上的编号 1–15 就是表格里「当前按键」显示的编号，一一对应（例如按 ⑩ 主页键，表格里显示「按键 10」）。语音键（图上的 8 号黑键）本身不发键盘事件，随便绑另一个键当语音键即可。`,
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
  const KEY_NUMBERS = { 103: 1, 105: 2, 353: 3, 106: 4, 115: 5, 108: 6, 114: 7, 107: 8, 158: 9, 172: 10, 113: 11, 588: 12, 589: 13, 152: 14, 426: 15 }
  /** 浏览器 keyCode → 图上编号（旧绑定没存 raw 时用它兜底，用户不必重新学习）。 */
  const KEY_NUMBERS_BY_KEYCODE = { 38: 1, 37: 2, 13: 3, 39: 4, 175: 5, 40: 6, 174: 7, 166: 9, 172: 10, 173: 11, 588: 12, 589: 13, 152: 14, 426: 15 }
  /** 浏览器只给键名、不给键码时（例如合成事件）按名字兜底。 */
  const KEY_NUMBERS_BY_NAME = { BrowserHome: 10, BrowserBack: 9, Enter: 3, Escape: 9, GoBack: 9, Back: 9 }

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
  const REMOTE_IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAQDAwMDAgQDAwMEBAQFBgoGBgUFBgwICQcKDgwPDg4MDQ0PERYTDxAVEQ0NExoTFRcYGRkZDxIbHRsYHRYYGRj/2wBDAQQEBAYFBgsGBgsYEA0QGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBj/wAARCARnAoADASIAAhEBAxEB/8QAHQAAAQQDAQEAAAAAAAAAAAAAAQACAwQFBgcICf/EAGcQAAEDAgQDBQIICQUNBAcBEQEAAhEDBAUGITEHEkEiMlFhcROBCBQzQpGhscEVIzRSYnKistEWJHOC8BclNTZDU2NkdJKjs+EmVIPCGCc3REWT0/FlhKQJOFZ1tChHVWd2lcPi4//EABsBAQEBAQEBAQEAAAAAAAAAAAABAgMGBQQH/8QAPBEBAQABAgQEBAUDAwIFBQEAAAERAgMEBSExBhJBUWFxgZETIqGx8BTB0TKi4RUjQnKSsvEHUmKCwjP/2gAMAwEAAhEDEQA/APe8nxRbqdUOUpzRG6M9znaN0TBJ3TyQdk2IKsaEAQnEQE2QEpB2VTBJJIFwCyonukpgc6N0Z5mwnRCJkGnm0KPKImEkuYREopsmYlLfdEiUNWFEp4bomF24T+cdCmwJRSADhqkAAjPmhOhVgU6jzToBTYPKAkHcogpQToE0SRKUFxlENgyoEdAgnF0BCOZsomBQgeCAlphOkEwimSfFOBkaocg3kpEAblA5DdAHXdE6oFO+qXI0DQIEQJ6pCppqtAOPK6AnNcSN00gv1TgIELIIaANE124KdIBTJ5iiZSNMhNd3kA0gImC4KxL1KByo7JJvLqlWQ5KJS5RARBUUCSNkJJ6pOSExstJaHXVOOgKcg7urJDRMJQS7ySCOoK0pcgQJ5TAR5p2QIkKBcxJglHkCAEBEOAEFRKSEyS07IpAaopJJyaeqBT5pJAHwThoESIz2iWoFvLqEeSHFydzA6KxQDg7TVIBLYQiHSFQkYSG6EiYUtBOyaRKdugXBphQACEUA4EopQkRshPmiNlaFCCMgppUMgTB0SLjG6c0Sly+aeiZAARKKSB13RQ5xMJw12TBTKc2WTKAkGEGnsyiXSNEyD4IJJSdslEIEoA3TdEnRDcJO2VwERKQEbpw2TX6jRZgM9EwoQU4OEaqp3Jo0lOkHqgdW6JgB8EXCRNDTKI7qdOiAIO1EJHXRIabIlAMKMJwcFVub22tgDXqta7o0CXH3bpn0IsFA6LEVcaqultrbD9eqY/ZGqq1Rd13c1zdPc06cjOy0Is05ZqtiNnbHlr3NNj/zC7U+7dVK2M24M06Vap6Nj7VjqVvQpAhjQpCjWEr8Yu+aaFkOWNC9+3uATDieK1Nea3pDwDCSPpKjPqgs+aL5Rdc4g7e9cPRrR9yHt78N/wAIVvob/BJJPNFmmGe2xGZ/CNU+oH8ERd4qwyL8H9am0p8HwTSDOyvmieU5uKY0zvGzq+rS37CnHMNcfLYc7lG7qdQH6iPvUUeSHLJTKeVco5lwwnluBWtj41WGPpEhZO1vbK9ZzWl1Rrt8abw77Fr1SjTe0gtEFVKuGWrnB/s4cNnDcKp5W6OHRMLDOi1KmcTtBzWuIVYGzKv4xv16q3b5luaJFPErER/naBke9p1H1oYbI3TROKp2eJWN+yba4a9w3bqHD1B1Cs8p8lpCLZMoBpDgU9LQomBJlNiCnDdNdqUXBeKI0QGiJMhAeZBNbMp3OFIAUQ6ECZShO7EmD580CnDYIKNQBARMEIHVBFINiQkNCngoO1KJgD6pjh2kiSOiQfAQtORBTHbotMboZPOybPmnkiEw7IUubyRnRMRLxGiJKdMocsGU1kgQjUcxlNznGAASVa0KQ6LAX17dQPZ1HUwdYaVjTe4gB+W1x6OUXytycYCZ86VzzGsexewsA+jf1vaVHsp09iS5zg0bjxKv/hXG6Mt+PPe4aS6m0g/UiYbqTCDhzCVp7cyYyw/jaVvVA/QLT9qnp5wc13LcYa8edN4d9RAUi4bS1usp3MJWFtc14LcPFJ12KFQ6BtdpYJ9Tp9ayzIdBaeYeI1CqHxqnfNQSHRaCGkpBqTvJBpJKyD3UucJr5lNRlIgdU4bBBaaEGBCB1Ca4SiCRus5AOjtEQZCPONpQ6yrIHHZBJNDhKgIgpECEjoUJkQtM5Fx7O6QRiElI0UCE2BKPzUgpQdkgAkNkjogJ3UcnxKkBEKG4uaFtR9pXqtY3xPX0CCRsEaqnd4jbWv4uS6q7amyCff4epWMrX11e8zWTbUD/APMcPX5v2qNjKVCny0mBo3gIsiate3lyI5vYUz/mz2j7/wCEKFtOkzWCXeJMk+qRqEhNJ05iQPVS1cJQ4EmGgCOiHN0WNvsZw3DKBrXl3SptHi4BYv8AD2L4kWjAcHqVKTh+VXBFKkPOXan3AplpsvM1mpcFWr4jZ0GF9a5pNA8XBYU4Fid22cTxotB71KzpgfQ98/uhWLbLOBWtQVG4eyvUGvtbt7q7p/ryB7gFMivcZ0walVNKjWNzUHzaANQz6NkqP+UON15fY5Xv6jdO1Wa2iP23D7FsLWtptDabGMaOjGho+pECDKLlr/xzN9V/ZwvD6AP592HR/ugompm8iQMIaZ29rUP/AJVniAU3lgJgywTqucwOy3CHeH4x4/8AKmsxPOVF/wCMwSwrj9G6A+pwCzycGgiUMtffmbFrcTe5Vv2NJ79Jnth+wSVNTzpghIZXc+2efm1WlhHudBWaLQBIJUVSmyq3lqMa8HQhwlDJ9viVhdNmhc03dd1PIOoII8lg62WsFuHOqGxbRqnX2tu40XT6sIUdLCcTsT/MMZrVGA6Mu2B8f1hB+1KjYCBMQmFgMhwBHgVhTjmJWLi3FMJe+kN7i1/GNHqO8PeFkrDFMOxFpda3dN52LS4Ag+CsMGV7Ck94qMPs3jZzenp4Kehi+L4e3kqAX9IdXOh7R69ff9KsupERpumOpwqzhk8NxqyxNpFGoWVm96jU7Lx7uo8wsg3vLT7nD6VYhwHJUGoe3QqW3xzEML5ad+w3duNBUb8oP4omG3IEqtZ4hZ4hb+2tLhtVuxjdp8COhVj1Rmid0gkBKRECFpR05UCPAIjZEQp2AaBGqMaoJwUylJAoayUQDKsUvFE6BAglNAIdJcSp6gpwiUkkAeBynbZQ67qVwlIAQgQGglB47JACTu74INnxJQOJ1R0hI7oEiVQiBHRM+cnpJQGugqpfOPI2mDq4z7h/YKy6eZUq3buXDwAChO7GXLSXtCqFmuoWQqsPNMKMs0WXRgLq1ZcZlwunUEsompdOHSWNhv7TmlX3Umx3dUylTa/NNcjelagR+s7/AP1V91OSgxzqLSe6FWrWjCNNCsuaeqhdSEELQwFaxadgCdtfBVKdS/w1/Ph97WoTs1h0+g6fUtifR+hUri2a4RE+ZRMJbTPd5bOFPFbNtZo/ytA8ro82nQ/UtvwzG8Mxi29rh92yrHeZMPb6tOoXN7uya4loGsLC1aVe1uBVol9N7dWvpktIPqEZsdw55T2gTsuaYNxFqUKlO2x+kHNMN+NUhqB4vb1930Lottd213asuLWvTrUniWvYZBHqiJI7RnxTgAlICG70TJIO7qOw1TQdd1pTmx1QeJ2KHKdUWN3lZDOV06p+w1Ty0QmHdaD4HgonCCncxQiTqsshPMnBmkoOaGjROaZC0uDdQZlOSIEaJR5qQ6nKMkyiUo1VXsAJJT9EjAErEXWI1KlZ1tZnYdutGg8h4nzWRLf4iKLjQtw2pXid+y39b+CxkPfUNxXqGpUd+cNB5AdEeVtNkfWdST5lMqPJOglTLchz3gAwoyTG8qC4uaVvS56xAb4ytYGLYvmGqaGXWMZah5ZUxCqSKTIOvKBrUd+iNPEhRWZxPMGHYVbl9xcMa4nlAmZPgBuT5DVYsMzNj1T2jQcGw/pVuWzWqj9GkD2R5vIPkslheXrHCbr47D7vECCPj1wQ57QejBtTH6vvJWUmTqgxWG5ZwfDrj417B19eHe7vj7V4/VB7LP6oCzMk94k9NUydEQtYBLhCbzeSRaCUeUKYA5vJIOnokWhNPZGkkpgSMa+rVFOkwvedgFZNvSYX020q99cMBLqNtAAI5eyXEhoPaaQCRIMxAKxmYcfw/JuWr3FMXF9SsrSgLi8uranJJL2tZbtJM873OiRo0akslrl47zzxXzTnetcWj7j8F4E+q99LBrKKdBoc4P8AxnKB7V3M0PLnT2i4gNmF6XkPhve5rfNpvl0Tvb/aet9cZnTve2fh805zt8F+XvqvpP3+Hz6/J69q52yC2ty0c15MfSO76mO0w4eg1+1W6mLYKy3pXNy24sLS4BNvfktq2tZktDH+2Y5zGtfzt5ecsL50EyB8/Vs2VM/5oyb7WhhGIc+H3Ei6wu7aK9pctdyh7X0nadprQ0uEO5ZAIXq+I8AaJo/7G5m/Hpn69cfZ8HZ8U6/N/wBzTifDr+n/ADHuS5oVbZ/LUEg9142coY8lpGSM+YbiuD4dieGWl6zLGJ3HxCvavbzNwK+HLy0g8QTQqF7eQgcrCWt7POKbN6q0n0LqpQqbtO/iOhX864zgtzhdy7e5Ovx+HeX+fGZllex4XidO/o82nr/O8BAyEUl+V+lGWg6wFjb7BMPvagqvomlXHdr0DyPHvG48jIWWDRCa5soMKy5x7CCIeMUtBux2lZo8ujvpHoVmcPxbD8UY74vV9nWaYdQqdkt+nVNc2W+axuIYRb4g1r3seyuw9i4pO5ajPET1HkZCDPub2iIUdSiypTLXCVrlHMN7gZdTzC32+Hs0ZiNMa0x/pW/Nj87VvpstnpvpXFBtxbPbWovEtqNIIIUwXswlawuLS6+PYbXfRrt/N2cPAjqPJZvBsyUryqLK9Z7C80A/MqfqzsfL6JQcxUL/AAu3u6JDmAP6EaQkZsbkDGiAJJK0vCcw3eG3NOwxuqatE9ll04dpnk/xH6X0+K3MPDmhzToRIKuUwckmguKciEmlxBgBEkjZO5R1QBplE7JbbJSYQIJQN0uYpsy6EC5iPREOnolvKBPKESH/ADSoi+DonB0gohgQpoPNuj3ZKIEIGeiKAdJGidHogGiU6ECIgJnN5J8g6JQgZqTOypUxzl1T84z7lcrOLabiPBVqLeWkAPAaKVYrPZ2k32ciFZc08yaWGFHVgsPaH49jFTl1a+lS+hpdH7SyLmdYVbA2lz8WqxPPfvE+PK1jfuWTc3dGVIsJnRRFm+ivubooXMGuiCi6npsFVqUwTsPoWTLNNgoH0x4JkYW4ojm5uUaDwWKu7fmbzfctkqUw6QVQuLXsGHaQrBot9Zuk6Ag6zCjwTM2K5YvTVs3c1uTNS1eew/z8j5j3ytiubXQSfFa1iVkO1BWoxXZct5mw3M+Gi5sqhbVaB7a2ee3SPgfEeBGhWeG68v22I3+AY5TxLDqppV6egcBuDu0+IOmh8B4BdyyXnewzZh/KTTt8QpD8fa837TfFp+rYqsyNsOyYnhzXJcoUwYOGoQJ13QJjRICVMEAF0jUp2nKjpEJoB5iikEQQm+1CGsygfpy6owITZR5hCuEyMygkkkUBuk5waCSRpqlzRosbeXL6lU21FxAB7bxpA8B5qUgXt2+u429Dma3Z7wfqH8VTEUqQY0aAJ7iKIhrQBtAVZ1WT2lMtzoDiSTJWIxvHbLBbB91dVmta3QAHUnyHU+Sjx7MFphNnzVHF1V7hTo0mavqvOjWtHUk6AKtguA3DsQbj2YuStiG9C3B56dmI6dHVPF2w2H5xiqVrguI5hq/HMxNq2tiRNHDp5alQHrWI7o/QGviei21jadKhTt6NOnSo02hlOnTaGMY0bBrRoAPBEROiDu8gLiOUIDdBEbqwFFvdRSVCSSSQAqSzaKmLUGu2Dub6BKjlS2Dw3G6IJgO5m/UUZ1dnnf4TmZLs3WCZTYaZtatM43WrMY1vt3VHPp0gREzTptLZ5u1zDQcoXArK6NjidteihRrmhVbVFKuznpv5SDyub1aYgjwXbvhIYLffhHLuZGWtZmGts3YLzPaZbWt61UEuIloDweZmskNcSBC4hZ2/xzEbe09vRoe2qNp+2ru5adOTHM49GiZJ8F/dvDena08s25o7dc/PNz/Pt0fy3m+rXeM1XV36Y+0w9OjNGJ5u+BJmbFcVbasqtr+xp0rWg2jTpsbVow1rW9NT5ry4vUWDYPgOHfBkxjh1X4lZDdil7XNWnWZjLDQAL6btXEc0ww/NPRebMawv8C4/dYX+EbDEPi7+T41h9b2tCrpux8CR5wvzeG9W1p1cTt7cxLrtkxZ+XEmY/Rzma7p2deu5vlkvX1zXReBd5Xvs34lw/cWC0zPY1bc1X02v+K16VN9WjcAES5zCHQA5urg6ZaF6mwjF/wCUGSMv5hc2Kl9Y06lQeDi0Ej6S5eV+AttcWvE2tnN9vVfheWsPusRvnU2Eks9hUYGM+b7Q8xIa4iQx2ui9NZSsKuE8JspYXXaWV6eH0zVYd2uLGkg+8ke5eP8AHOnb/qrdPf8ALn53zS/pNH0w9B4Yuv8ACk1dvzfbpj9fN+rNJqcgNyvBPWHN21QIkpT5oSgB6o7BKUidFMiJzAXytaOGXuV7ht5lYD4qSXV8IJim5vU0Z0Y79HRp8jqtod3U0gk6pkDBMbw3MmHG7wx7hUY4trW1QQ+k4btI3BHUK9AIWm43lqvUxL+UGXrltjjVPlJJH4q7A+ZVA12ENeNW6bjRZrLuaKGYGVbO6omxxi2dyXNlV0e10T7wRq1w0cNQVRdvLGldUuV7QXHQKhhuL1suXLbLEHl+HHaod6Hh/V8unos05pD9QRqql7ZMuqEconfVTKYbWC1zA9rgWkSCNinSPFaPguK1MEvWYbfvHxGoeWk93+QcehP5p0jw9Nt2gdDoqxZg5M5ydE8OEQmhmvVEyTSSdUdefyS7m6IcCVpSTfnpxKDTJUwHDYoJyYTqpEtER5JISlOqtJQbMp5Q80d0wpkndPBkIR5JTAUTB3KBrKU+abzg6Iwiobn5I/QgGwErnuMb+c8D7/uUupbI8EqxAW6oFmimjxQIgTCy3liMApgYRUeB37qu71/GOH3LIOZMqlgA/wCztufzi9/0vcfvWThFwquZooSzdXXDVROYCNkVULQq9RuquOaoHslGVFzBroqdZnZPosm5qqVWQFYMBcUgT2gsDiFsCCGt1PitruKUuJgdVh7y38R0WpUw0HE7Rwaez03Wv22IX2C4xTxHDrg291RMsqN1+kdR5LecSt+ZpkfWtMxWzADngajoFWcPQuR84WWbsD9vSLad7RDRdW4+YTMOH6JgwfIjotoDpK8j5dzNiGVsxUcTsXS5hipSfo2qwnVp9fHoYK9TYFjFlj+AW2L4e/moV28wndp2IPmCCPclSsmQCgdG6Ie0Ep0hwUwGc7ttE9vdQ5dU4SBCiQyE4apsO8fqSlwWlOIhN+anOkhIDRZTAg+KB8kY8lXvK7be3Lt3HRjZ7x8Feyor25cwewpT7Rw7w+aPFUA5tGnHL2kWy0GrVMvdq53iVBUdLpWL1akQuc51RxMx6rB5hx60wPDX3Vy49GsYNXPcdA1o3JJgADxWQxTELfDbF9xcVW02gElx2Gi17K+HXWMYhTzhizGtaZOGWjm60WHT2zwfnuHdHzWnxOhpZy9l+5p4kMxZgYx2KuBFCiTLbFhEcrfGoQe073DqTsZncmVI4knXVNIEQjSPm1mEo1T+UeCELTJsaogapIjdAUkkkCSPVJI7IGqKqXsLa1Mw9jg5p8wpYhAgEaok6tS4h5fwnMGW75mLXVKyy/i3I+5uxbNqPwy/bytpXTnEyKZY0Uqng3l1Y01HryTnHI+ZciY9UwrMWG1bch7mUbkNJoXIbBLqTyAHCHNPiJAcAZC9usrVrKo91JjatGoIqUXiWuC16pldlPBq+GZOvsIp4ZcFz35ZzFaC6sfaOe180xzBzO02eUFzJJIYCZXsfDvibVy+fha+um+l/eXri/OYvTrOtvmucclnE/n0zr7zr9Me36z4+niFZPAcu47mjGWYTl7CrrEbx8H2Vuwu5QXBvM47MaC5sucQBOpC9PP4NYYytyDgfg9Qfnszfd8v10wfqWctsjYyctvy5jOI4HlHLT+cVcFyzTca15TPKA2vc1O293KwNe5rQXgu5jBgew4jxpw+nRna04vxum/pp1arfl0+cef2fD27dWNdz8pf/wCpJPn1+TVsnZAtaNJvDLDr61xCyt7lt9nTEmUGmnUq0y11GwpVDq5rXMJfIkSdWlzqY7BXuPjuIPrt0pjsU/1R/aVj7C3scPwOhgOX8Np4bhNEcraDNC/zcdyTuZJJO5KyDGBjQAv5hzLmOvjd3z6us/e3vbj7Sekkno9vwXB6eH0Ynft8p/O/vc05JJJfNfuxkIShFA6bIpEIR5JSUpKmEySSWvMkoZEtBaNlquZct1MQezFsJufiON2jZtroTyPbMmjVaO9Tdr5tMObrodqB6IFkhaL1YnKWaW5ktqtjfW9XD8Zsn+xubO4I5g4dQRo5pGrXDRwgjqthj5pGoWj5oy7cXN1Qx7Ai22xuy+RfzcjblnWhV6FpOodu10EaFwdsWVczWubcvHEKVOpQvKLjSu7Sq3lq0agMOa5vRwOhHl6KYVPiOH07ukQ4AkiCCJBTst41VpXDMDxAk1IPsKrj3wPmHzA28QFfc3masDj2Gl9AXFAOZVYeZr2mC13QjzCqVvRBiZTmnqsLlvG2Y3hhNUBt5QPs67CI1jvAeB/iOizfojGBIkJvLGqemuCJkCJCQEapNTp0S91Dm8wmkEnRItMohwboUyEGlECEZQ5wgXMJ5TujCaRL5CegSRCSSBobBlOQO2iZ2kEdxrWpD9KfqKm2CgqCbikD0kqc7KUNQfHs3TtCKZWPLbVHHo0n6lGuyhgTYy3Yid6QP06rI8qp4KyMvWIPSgz7Ar0IvmRuGswo3COinI1hMe1FlyqPGuyic2OisPao3iN0aU3jXZVajZbsrzgFWqDRGWMrM1OixV1SlpPgNlmqoHMfVY+5YOU6bhWDU7+jIOn0LUsVo6uhq3u9pToANlq+J0uyQRK1Kza5riDTRrOdBGvgt84RZ7/AOYW4NiNZzcOv3hgc49mjVOjXeQOgJ22J2WpYzRPM5wAha7UqezcN5W2Xt9rebUBOnlOohc94Q50bmjJbLS5c44hh/LQrFxn2jY7D/eND5grobocPNZA9ozzSALtUCzTZPpwGgLKSkg4SEZ9Uh0VsUmjSEQAimExKBOIbJJ0CwRqPv774yWxTZIZPQePv/gr2IV4pCi09t+/kFVqVBb0RSa2DH1LNuWpEVxVDjyt0A0VapUa1vM4xCcTOq1DOmNXdtb0cKwim2tid7UFta0zsajtAXHo0aucYMAFSOjHVW/y7za7DTL8Ew9zX3zgYFepuy3nqNnPH5sN+cugyAIBn0WOwHArbLmW7fCbd7qvs5dVrOEGtVcZfUI8XEk+QgdFeQE7oJEGEkZySSSU+a0Dp5oJJIlpJITCUoonZNRlBAkkkkAIBGqgqWdKqe00KwkOiJlR/BzAOVrnBvgCYUlLD6NMyGBXEkUwMa1sAJ2nmidk1ARsigNkT1QNPVNMJxMhCETIJeqSSKB2QRjRA6GFKkPHdRTWkRCMqlptVst0HVc9zK65yLmX+6Fh4cLIhtPG7YCWmlMC6HXmZID/zma7sE9ElQ1qTKrDTqMY9hBBa8SHA6EEdQfBFZG3uLe9tKd3aVG1KFUczXMMjXXdCs0PoubEyFzXh7cDJecbjhje1Htw2ow3eA1HyW+wkB1AEnvUiQ2D8x1M+K6aWlpLSg1V1Wrl7MDMUotmnHJcU/wA6nOp9RuPo6rotKqyrSbVY4OY4Ag+IK1HGbNtzYPBbJiD6I5IxGq6yq4JcumpZn8USdTSO30HT0hGbG5IHZJvdSKMmkTskBATghOqBSBumuEnRJwkpwI2QMb3k6JTigOiAjQBBGdUpQIaIHqkSOaEYQBs9U/TzTdjKUoIKn5Wz0U3zFBU1vG/q/ep/mKd1hqr3x5cLuXeFJx+oqwqeLHkwK9d/oH/YVFPw8cuE2rYiKTB9SsqO2YW2VFumjGj6lIgSa5OTXFFkRO7yhepnd5Qv3RVWp31XqqxU3UD9lMCjVGpVC4bIGuyyNUalUqzdT6KjC3TZDitYxJmhW23LRyHRa3iDJBWkrQMapdkmNgVpN2IqhdCxenLXehWh4nTDKogbrpOzNbFw1ze7KGfbW9qPIsbgi2u2j8xx0d/VMH0nxXrqk5rmBwcC06gjqF4QLgJB1BXrbhHmY5l4YWT69Tnu7IfFK/iS0Dld72lvvlTVEb9zABMaO0k5OboFgGEHaDRN505h5mmfFKGy7wRLoZzOMAJOMNVDEKxbbezB1qHl/imVitL7qu+4cOz839UbKpXqufUlwHuVyoG0rTkEy4bqhEDUrOW52QXNZtC1fUeYa0SVp2ULKrjuccSzZdlptrNzrDDmeD9rip9TaY9H+KdxDxi8ssF+I4WwPxG7qMs7QESDWquDWE+QOp8gVtuC4PbZey1ZYFZOc+hZUhRFR5l1UjvPd+k4y4+ZQWzumjdFDwVwEdkETsmJgOQO6CSoU6IykBojAQAoIlBAkkkkCSQLmjcqjfYtYYcxz7u5ZSAEw52qJV9IHVc7xvjTkTAQfjuLUhA3NRrY+laZcfCt4Z2906l+FLJxbppcD7lMmHeUlwCl8Lnhg+ryVMQtqY8XVwPtW64Hx64ZY65jaOPUaXMJk1A4D3hVXSTsgoMNxTCMZoCthGJ215TI0dSqB32K2+i5pgiETCOfNIlGJQ05UUkkkkSgd0E6PJDSEICa7dOQgyikNgihslOuyEFA7pwARgINK4h4BiWL5ep32AU+bHsKqi/wtpfy+0rtB/FT0FRpdTP6wJ2W3ZazBY5uyXhuZcNdNG7pBxaRDmHYtcOjgRBHiE+rSbUYWn3LRcj1K+WeLuOZKqMDcOxYOxvC3dA8nluaXq18P9Kw8EHRqoJYWrVL2pUwTMNri1IENY6Kg/OpnRwP2+oC26oIcRKwuN2XxnD3idRqEG8U3sqUWVGEFrmggjqCnHZarkXE6l3l34jcPDq9k72XmafzD9GnuWzucQ5HO9BcEmnWCi3tAoP7IBWg8gKJxPMEi4pzROpKANEJySSyEkmtJJT4QMmEdUnDVOGwRn1DXqkidt1EZ5kaNd+Vf1YUyh1+MgE9FM7ojUCFjscJGXL4/wChcPqWRlY3MBjLN3HVkfSQpSMhT0pAeAARQGkhFQJMenHZNdqpbhYjKhqKYqCondVZ+4UD+6p37hQP7qoqVVSr9PRXaqpVdj6IMbWEtIWAv26FbA+Yd71gr6CFqDTMVYO1PmtAxhhDnEiNdF0TFW6H3rRMZbqukZvRqzwZXWOAmZmYTn52B16hFDFaRYzwFZg5m/S0PHrC5Q86lWcDxKpg+ZLDFaRcHWtdlYcpg9kzH3e9O7L3boBMphkmRsqlpc0ryxo3dB4fRrU21abwdHNcAQfoKtsiIKx2EuiaYA0ROiadVDImI1WLq/jsSJaTy0xyj13P2hZKs4U6D6hEho5isTah3sjUJ1cS4+p1RrT3MvKnM7l6hU3vFOmXHYDVPrv5qriD/wBVjMXvWWOD1rioQGtaSZ8hKxHRpOHCtmjj0COV2H5btRc1nTM3VeWUWj0pis4+BLF02psBpA2XOuCzHXnDytmqoHB+P39fEAT1pB3sqPu5KYcP1l0F3eVSgmk6omOqRAIWkCRCaiQfDRBAkkkkBB0RkJqSBHqkkkiepKteX9rYW7q91WbTY0SSfBV8YxezwfDal3d1mU6bASXOOgjx8F5/fVzb8IHGLmlg+IV8vZGtXmjc4yB+NunA9plsx2jj0LyOVs7OMgFZrNPHC5v8y/yR4c4NcZixuoYFGyHNyfpPeYaxn6TiB5qhbcFOIWca3xribnupg9B55nYZl4h9Zvka7wWD3Nd6rreVcs5ZyPl9mC5Rwalh1oAPavkvrXBgdurUPae7fUnrpAWeZ3lMDQ8B4EcJMADDaZKs76sNfjWLOde1XeZ9oSJ9AB5LfsOwXBcMpexsMGw+1pn5lC0p02/sgKelq2ZiFMxzZADuYjrG6oVbDMLvKRo3mG2Vek7QsrUGPafcRC03HuB3CXNNOq7EMiYMKrwQK9pQFtUafEPpcp+tb2xgDiXagjZWKbWBhJ7PMYEaAQEHmfGPgx5nyxcDFeEXEHErJ7BP4Lxqp7ek49A2s0BzR+sHb7puB/CCzPkHMlvkzjdlq4wiu88ltiYHPb3MQCWVWyHHXbfyC9QNAJntCDELFZkynl7N+AXGC5mwezxSxrNIdb3dIPafA+R8xBHQhBXwzEMNx7CaWJ4Le07q3qN5g5jgZHl4qVw8V5WxvKnED4LeNVM05Wu77MfDj2rfjVi9zqlzhLHHvf6SmNubf87xXpTJ2bsv8QsnWuZcuXtK4pV2BzmU3h3KfQbHyRMsoki4Qd03ZFpEoIlL5qJIRKbKPqmooEmdAkCZ1CcQl85EycNkUJ0Tm6ooGYXM+LT6+X8NwriDZtcamW79l5clvedZ1PxVyPQMcH/+GF00rG45h9riuA3eF31NtS1u6L7euwiQ6m9pa4fQSgzhqUrijTurdwfRrsFSm4bFpE7qG5YKjOQiZWjcE8ZrYrwPw2yvanPfYJVq4NdOJkmpbvdTk+oa0+9b3UB3CkGsYDefgjiAKDw4Ub4excTs14ktP2j+sF0rQbrluZ21bWpTvaA/GUnCqCN5BkLpVpc072woXdJ0061NtRh8QRIWsMVYnwTYJdMIjVEnl1UQkkA7606EASRhBAkgRKSBGpM7IC4EnRAAjdIP02RnmCJgNDojA5YTToiHaEx0RUBE3bvd9isAaKDe8d7vsVg9xZ7NGk6rFZjg5dqtHznsb9LwsosXj/8AglgOxuKIj/xGoMr4oJRLiEkyvQDsmkiE/pCidoFmtTsaSFDUiE9x1UTz0RIrvUNSOXzUz1XetCrVVWrsfRWqqp1XaH0QYytsQeqwd2s5XMx71g7vY+qsGp4rEHXxWjYy3UFbzig0PvWk4wOyfJdI51qFY/jCPBQNOkKauYuXBQDZbg9bcEcaOM8IrOlVdzV8Pe6ycSZPK0yz9gtHuXQwDzFeffg340WX2N4A95PMxl3TaT4Hkd9rF6DbLjK52B8+aUgbpJRKyyp4lVmw9m3eo4N925+oFV2g07Ak7HZHE3Ft3b0oEauj6AhcnltGsUrrpjGub2z5rmfGvF6+G8McQpWXMbu4p/FrZrd3VKh5G/W5v0rpk9rVcb4jXJxfjbkHKjDzNucYZcVWD/N0AaxJ8pY1Rt13BMFtst5VwvLlmIt8LtKNjTI6tpsDAffCtP1InopqhJcXeOuiruPmjJHUaIA9Cm82sET70eSDIOh6lXIM6Jqd49Y6pqoSSaTqiO8JIA9VMgpIA6CdPJFUICSoLq5ZbW76rnhoYJMqcnwXHeOGdbzB8Bt8v5eIfj2NV2Ydh9I/Pr1DDZ6wJk+iDW8VbiXGrifcZOt677bJ2Dua/Hb2k/kNZ89i0puGpe7dxGjWzqCWrtdKjZ2VjQwzDLS3ssPtKbaNva27AynSY3QNaBoAFgsl5Nwvh5kHD8pYTUNY2zXVLy8d37y6eeatWd4lziY8AANgs63WUEzBKs0wBsq7FYZuAdJ1HmgsN2DD1CnYI16HZQU9N9eilbAOwAQWWOcNZAkQPI+Pmp6TuYhruad9eqrsPMSd9ZVhsBoMgE+HVBaY8GiDzgGZOn9vBShvNsS7zUFMahg7JHX7lZaQ4QiVFXt6VxQfRr021KbwWua4SHA7gjwI6Lxxm7CMS+ChxkpZzy2K1ThpmC8FO9sWtluFV3n5vQU3Hbw210n2eGywrCZsyrgucsmYnlnMNjTvcMxC3db3FGo2ZaRuPBwOoO4IBGqIq297Z4rhVti+G1W1rO7pNrU6jDIIIlOIleffg2YvjmU82Zn+DznSu+pfYBV9vhFzUd+VWTtabx4yCPQyDqCvQUFriHaEI0aQmz5px6pnXVS0FN2KSQMlIWCDqkTCXzkHa9VUwQcD1UgOmihAgqRqKkGyhrtmmT5KYbJlQdkkoOX8NWnL/wAIziLlFxLLXF6NpmWzb0l7fY146fKUiT+sutuJAXHcxXgwP4W3DrE55KOK2d/gdU7AuhtWnPvLl2Sq3lLm+CkGvZipirZPLvBZPh5dm6yPb0n9+1e+39wPZ/ZIVbF6fPZPETp4Kjw0uQ28xqxJ7tWnWDfCQWn9xWM6nQtkY5ggddiiNArWS5AhzAdU6QUzlUBmeqXLOqUIhwG5WkyaSQUOeSW+KLiHHRNAIeHQsqcGaJw00QDtEtTqiZIiUgOXdESN0j2oRVdut671H2Kw6YVdn5Y7+3QKcqVoFjMcg2Vs3xvKH/MCyaxWOz7GxAO99Q/fCgyo7zvVE7pvziU4rMXBpUbipConK2NeiJ3eUL1M7vKF6hFaooXkqaooHrSKtUmVSqnsn0VyoRJVKvsfRBj63dCwl2s3X0p+iwl2QtDVcSBMrS8Xbo5briJ73vWmYsZ5lqMVpF3pdOIVdjuwCVZvR/OnKoASIXSRHQeC+Iuw7jVhBGlO69paVPMPYSP2mNXrouLXFoJEFeGcs4icKzphGIAx7C9ovJ8ucT9Ur3MWuLi/oSsau4lhycCQkE16iYYq/c2rjIaD3KY+kk/9EL88vI3yTYDsarDzA/ZCOIa1QsusUSQASei4phbDjXw6bIT+LwXLd3dEjYVKlSjRHv5XPXaaulJx8lx7hLSZffCj4mYu4AvtMPsLNjvAVKlZ7h+w36lmGXaw4Acs7eCic3WR9amcHGBSJkHSPNV3+2Eh0A+MaLSxGWkOiJ807lkDmJIBmJSceoIdrsBt/FPPY1eCI8QslBwJgySRtOqZBDtjKPOHaNP1pEySNZ6QNVZUNBDnu0EkCJOoTiIEDrvKjI5QABGsGOiXamHdNN5VEkTrqlGqQ8CNtwnRqgjqO5KTndACVwHJtO14gfCoxrNF0x9S0yPa+ys2nui+uQ5pd5llLmA83zuAu445cfFMDuriYFOk5xMx0XG/g32Rt+AuIZrqNb8azPj97fl8amkyoaNMfRTJ96DqhI5tFIzZVmSSJVlghqCwDEKVgHMHdVC3WPJTsBlrWglziAAOpQWKTH1Htp02F73HQBXmW1vTr+wr3Dn1gWB1K2Y6o5nOSGl0TytMHUwNDroViMfzXgGSMDvMQxm+FCjZcnxlzKZNSvUe0llvR2aXkCSJ7LYcQ0O5x5Mzjxpzjmqxdg9rcnBMDh1NuH2VR3NUYecH21Ynnquc15D5Ia8jmLZ1XpOS+GuJ5n+bT+XTO9/x734fevicy51tcF+W3N9p/Ok/mHtRtmG3Pshh1/y/572lLl+jmn6lWtMQwq9um2tpelt37IVxZ3dJ9CvyEkB/s3hrw2QRJG4K+dy6rlbjfj1s20wfPJrZlwOncMrF9Wq9t9akFx9pQuGua/n7fznGWjkBaCV6DjPAW7t6PNs7nnvtjF+mbZb8M6fm+TseKdOvVjc0+X65n1xJj7V7IaXB5pvBDhuOqs03AmC2CBC0rK2bbXFMQtsGq4xSxRl5bfH8GxZlMsF9QDi17H9kNFxTIh7RBAc13K0y1u4MfEyNdiF4Hf4fVs67o19L/P58Hq9ne072nzaVxnpCc7upjDDQn7hcXTs8sfCZtK+QeJ3D/jXho5W4ZiDMIxNw3daV3S2fJr+b/eC9CVn0rhtG8t3c1G5ptrNI8HCVpXwjMtuzP8HHNuFNEmphlZzBHz6Y9tTI8+ek1Hg5mD+VnwZsk5jdVD6tfDKTap3h7RyO/aaUI27rCZ85EnWUh0RoAE0kg6J6bEoCDIS5SkE6EDIKezQapQgHCYQSJtT5MpSWjtNLfUJO1YVLRwf4Qtw/B6nD/M7HcjsOzZaAvHzW1WvYftC9DVyDUe5ux1HoV53+FjR//Z0vL5gPPY4nh92D4ct0wT+0u/2FcXmXsOuwDFa1pVPpYCkFe+E2zz1halkWsKHFi9tZhtayeQPEte0j6i5bhciaD9OhC0PLk0+OVjGgfSrNP+7P3KxK7M0gBBxnQJASAU5oCtjBgkHVO5gESAmHcpAiZEIcpnUaIkbFO3bCYAEJ0aaJgGp1Tholga4GdkQeUCUXbbqM69VEylJlIbpjT4ozrpqioKf5Y+PKfoCsOUFMfzqofEqdwUrRqxmMD8fhrd5u2GPQE/csoFi8W1xDCmeN19jHFZoyQP3JSkBCCvZqdROoUTlI48oURdos5ysRu7yhepnFV3u1SIgqaqvU0Kne7XZV6rvJXrkVKiqVuvorb1TuDEKjHXJhpPmsFdn7FnLr5J3qsFemPoViZa1iOxWmYv3XLcsQdo7Rabixlrl0kZrTL78rcqje6rd8P50VUGjVuVEbiWsc4GC0FwPpqve1hetusItbxjTFaiyoAenM0H714Lew8hAOsL23kS5F9wuy3d8xPtcMt3Enx9m0H61jV1GzzqgRIT+VNdI2WBhWf4brk/n/AHBK9JNYz7kmf4XrH9Mj6kr35YrOW4x1dxFB/oVyHgO723Fni5cASfjtlRjybSef/MV1y5+Rqfqlcd+D+4ji1xcpyAW4jZO186L1YruDo1O52gKR1NjLmiytRrV69V4Y2lTYSGDUh1Q7NaA10EnxAkkAlntKdJ9xTptq1QRTosM8pqEwJgEhoJBJgwJPReVOO3EzE8Ux27yDh91TbhdhWDMQrW7HUjiN2wAVHPDtQxj2lrWSR2AZcAzl+5yPku5zXf8AwtFxJ3vpJ/PT1+WbPk815lp4Lb8179v5/e+jsmYOP2QstXfxCpij8TquaC9uXKLK1O2dygn8dUc1lUHmgFo05XcwB0VPBfhD5IxnEqGGMxrEsJc94m6x+wpvovBPLyA0Kg9mZcDzv7IDXT0XmjK/DTPOc7N13lrLtze2zXFhr8zKVPmG4DnkAnXoVRzPkzNGTL+nZ5nwa4w6rVBdTNSHMqAb8r2ktdEiYOkhf0Hb8Kcot/ppuZ3Pnpz/AOnH89fd5LVzvj//APa6PyfK4+73BZYxaXte3sr61p4bdXNJlS1urV5r2F8HtLh7C4DWhxgOPKQ10AkNLIJsuoVKFd9F4PM3WCdIXjrhfxCOVcTdgGOtbeZRxWqxmI2lYvijqIuaRZLmVGQHS3U8oiHBjm+s8CrYpVsr7LuYrhtzjmCFjX3bKbqYvrdzZp1wCNC6HNMEgPpvEwvEeIPD+rlm53zO8vvPX5YuJZn1lneyen5RzacXp69+3yv98+l+F+uQjSQAPJO05JjfqgJmSD6eKI0gA6Hp4LzT7hzY9mTMmdCnKMAh07nxUrmgu0I2lSwavn6saPDvGao3baVD9S1DgpbC3+Cfw9pCAH4b7Y+r3uf/AOZbrne1N1kHFbdol1S1qMHqWmPrWlcEbht58EvIFWn/AJPDzbu6w6nUcw/W1JBuYbBgKZvdUQkKRqonZuslhDaZxM1ahAbQpmqSdhGn3z7li27hX8OpOum4jZsMOrWb2g9ZOn3q6ZLZKxrtmm4ebvhI5uvr3OFnkgl9KjhFJte7Y2o9zKt3WaKjnCXHmY1rwGS0FvNUGxC5Jl3ELLCsyW1/iGCUMZoU+abGu9zWVXFpDeYt1IDiHR1iOq3v4QFN9XjheY0xh+JYvZ2l/ZVHDlNWiaDGBxae03tU3iHAHTbZaVlfLd/mrHhhWF3VlQu/ZmpSF3cCgKhEdlrjpzGdBpsV/eOUbezs8q25emm6c3rjrZnV17zrb8Y/lvH6tzXx2vHWzVifKdv0+70blfBMEzNw/wAwXPFLhZgmSrSzYPi9/RsTh9QyHTHN2i5pDY6OLogrywvXfDihnLKGWMwV+N+O0nYJWohtK3xW/ZePqb83KeZ0giByzJMQF5HrGkbmoaDXNpFxLGuMkCdAV+Hw5rt3+J0zVnTnTiy26O3Xy2+v/wB3V+rm+mTa2bZjVi5zJNXf1x6eztvB7N16/h/jGAFzn3GWnNzRhtV73htGlScG3dLR0dqlUeGs5YLqtQkgkEernPa66a5hltVgqAjYrxhwjY+1wDiHjVdpFi3LVfDDUb2j8YunsZQpho7RL3NIkCB1IXsNlJ1pRsbN7pfRtqbHGdyBH3Lw/jTZ29HF26J1z+t06bf84+OfV6bw3u69WzJq69P73/4+nwZZlTTdPDnElU2VBEFTNqGNwvGZeksywmeaTbjIeI0KmrH0XsI8i0hca+CXcOrfAxy9Sdp8XuLmgPQV3x9q6zxHv6dhw4xO6e6BSt6tU+jabnfcuW/BWw2rhnwMcotrjlqXhuLwNOh5X3FQtPvEH3oYdYSR0TfnIooDYpBGQN0Ddk4OMS4Qmu12Kt4XbC6vSXiWUxJn5x6T5Hf3J3+aWyTNWLLDnVXNqXIeGnusA1PgSeg+36lz7MfH/htlbEPiFG/r4s8tHOcCpMrMomAdarnNY+ebTlmC1wMHRcd+EHxVxHHs0XuRMKuPZYJh1b2V0afM115cMjm55A7DHgtDdQS3mk9jl4th+H3uK4rbYZh1u+4u7mo2jRosGr3OMABf0jkfgvb3NmcTx+rEsz5Z0xPjf7dMet7x4vmfiLXp3Ls8NO1xn/H+ftPV60wr4QuTsbxWlh1pmDEcFfUqN/nOYcOp1bdwJ5fZg0KjSwy4HneeUBrp3C263zjbfhC1w3NeHUsIqXrabrHF7KqbjDL4vaXMbTuOVo5iGu7Lw0kAcpcCCfHWbuH2b8iOs25rwj8Hm8DzQ/nFKrz8nLzfJudEczd/FZnhpn1mW72rlrMdGliGTcYe2lilhc8xZTBIHxinygubUZAPZ1PKNnBjm/q43wjwm9sXf4HV5pj0sucd/LZ6/C5lvTM7uHDc+39vd/D4meW/HM+8vp8Z8+rrvwrbepa/BozNTrNgzaFpGod/PKOoXYsrvJ4d5eJ64Zb6+P4sLkGY8rZhzjwkzlwBzBfi5x/DrWjd4LiJa5n4QoMqNq09Hbw6m2m4yQCdyW8y67lym6jw/wABpP0czDrdp91ML+bcVw94fcui3PrL6Welnze14ffm7p82MX1+F9ly4n2L/Rc/ww8nGbCj41Ht086b1v8AWP4hx8lz6yn+6/hB8bg/uOX5Y66nawNEojZJhDh0SfoFWS9UEJ0SaSTqECJ00SZMaomJQJIOgQGPJNkynJQEgREhNACcdk0NPNJKuEwRAAQBgqQjRNIEHRRUNMzXPqpzqN1XpfLn1KsHZStGrG4nDsUwnyuHH/huWSWMxH/DOFD/AEzz/wANygyMlEBBKCpVgPULipnKByjVRvcYVdxMqd6rv0WkQ1N1XqbKZ6gd3UFd6pXPzVcqqlc7NQY+6+Sd6rA3+w9Fm7onkI9Vgr13ZHorErWcRJAK03FSeVy3DET3lpuKnsuW4zWoXpPxiZVVurVPdu/HnZQAQ0LrEHXzXsnhhUJ4M5ZjQNw+k0DyAj7l426hewuFZJ4L5bE/+5t+0rGqYG/EwJQkOTyNNkwjyXNKw1MTi9b9coX2lYp7dMUfA/yrky/+XIG0rLrOzGXAmk/9UrifBWvRsfhN8W8LdzB1ehh140T0DXtJ/aau31Gyx0dRC4JlGp+BP/xguK2NTlDcZys4t17z6dZp09zSrIO55rxCphmQMSxCxead9ZYVf4laVxqGVadIhruU6O+U2cCPJeAl9AMctaGI5ZZh11UdTsb32uEXtVjHOqNpXLTTBpwDDjUdR7TgWgFxI6jwlmLAcRyvmvEMvYtT5LyxrOo1IDg10HR7eYAlrhDmmBIIPVf1PwBubf4e7on+rpfp1/bP6/F4TxTo1+fRq9Ov9v3/ALfBawmpmrMAsMm4RWvrpj65dbYfReQw1HbujadNXHYDcBdw+EHitphnCrKfD/EL9mI5ksm0a15Wa7nNMNolh5idZeXAidSGydwtb4PcTOHfDzLd47E8Jxt2YbovpuxGyo0ansqUDlDPaPEGdTLSCYmQAFqGd77hpidtVxDLNzne5xyvce0r1sedbOpvaQeYzT7XNPL5RK+5u7e5xPMtHn2rp29u2yyf6tV7230n631fN0a9Gzwery65deudZntJ6Set/Zoq9ecIMRrV7Dh7eXTjVucRwLEMPrVNg6lZ3TG27S0dnsMfUExJ5jJK8kW1tcXl7Rs7O3q3FxWe2nSo0mF76j3GA1rRqSSQAAvZHD/AXZezhh+WW1mXFtk3AnUrusGv/Lr2oK9VrXlrQ+mGsYWw2QHiSTt+Pxrubf8ATadF79b9PLZ/7rp+rt4d06/xrqnbpPrmX9pW8UwAzl8NE6C0jl0KbQA9i0u7ztdSpoHM8AN5N4GkH+0aL+Ov6OjHM0QToT46pwI5YMeO8Qmgcobu4ep+hOa2PnfSgq4iwVbCowgFpaZ+hcg4AsfhuRM4cP6/ZuMrZkumU6exFtXf7ekY8CHmCuz1W8zC0jQiFyC7qU8gfCiwrGbwFuD51tRgV5VE8jLyiC+1c7oC5gfTH6gCDoJKe1OuaLre7fRcDLTBlNajKVgkqe3uDY4jRu4Ja0w8Dq06FQN3Cm5Q5sFGmhcW+H91nHCmZetKlsL+1qVL7LtavXfN7TeC+4spceRrm8rHUztyNa0BrWVHryVc21xZ3tazvLerb3FF7qdWjVYWPpvaYLXNOoIIIIK93VG2lzhjsJxm2dcWJe2pTewkVLZ7TIqMcDzNc09oObqI0Wq5lyBXx7BKNnimBWme7GkxtC3xVl0LPGbamC8a1HDkuC0PkNeWAuEvDiS5e/8ADfimcJt/0+910/OSzPfv0697LZ1zjOcTyHOeR3e1/i6Olx3x0+EuOsx2zi9MfN42V7BsGxTMOPWuC4LZVb2/un+zo0KQ1cd9zoAACSTAABJIAK77/cUyZ7X2f8jOLc+PNh0fTzQt6wfJGYWYA3DbTCrDhdgT/Zvum4VeG5xW6c1z3cjrqByt7ekczhBAPKS1ep4vxdw23t52u/xskn0ltvyk+dnd8PY5DvateNz9M5/XpPnftWLyNlAWz8O4c2Vzb3eE4DdjFsy4la1aop3WIgnktACeVzaQbSc7Qgmm2WsdIPXW1xc3tS5IIDjDQegGyxGF2GF4TgdDL+W8OZh+FUNmsEOqH85x3JO5J1PVZZjeRsBfybmfH6uM3brt9e99be9+vt6TE9HvuB4T+n28X/4k7T+d+641yk59AqzX+KL6oZSNR2wXzcP2uO/CgzLUwrgJi+H2oBxDFWNwuyaN31rhwpAD0a559y6Nl7A6GVOH2XcqW4Ap4VhtvZiBHcptaT6mJXIsYtBxT+FPgWDVHipgWS4x7EerX3JltrR9QZqEeDfNdrqO56hcTMmZWw2NUIOqckdlMCPdA7opJgDUapuK313hHCbM2MYfW9jeWuH3VzQq8odyPZRLmmCCDDhMEQnnZT0rC2x3KWL5dvKlVlC9pVLWs+lAeKdWnyEtJBHNvqQQu/D6tOnd0atfbMy48Rp1Xbs098Pnsu18ObSy4b8LLri9izKVXFLrnssvWz4P4wy19Yjyhw9Gu/OC5PmLAcRyvmvEMvYtT5LyxrOo1IDg10HR7eYAlrhDmmBIIPVbRgHGTiRlfLltgOBZj+KYfbBwo0fidCpy8zi49p1Mk6uJ1PVf3rmezu8bw+nTw1l06rLc2zzae+MyXv09O2X8s4Lc0cNu3VvZlkuMTONXvi2duvr3w6j8KWrUr4VkStVcXVKltcOc49SRQJK85rtvF3jqM9ZRsMv5efiNraVKcYtTvLei0XD2upvplrmlxADmOOnLuN1xe2tri8vaNnZ29W4uKz206VGkwvfUe4wGtaNSSSAAF+bw1sb3Dcu0bXEafLZdXr6Zt69Jj9emL64nbnG7t73F6te1q80uP2k/nx+70jkbEqrcS4KY7XeX3t9Z4jg1xVGnPbUKhbQZyjQcsjUCT1JXe7kNp3JoMaGsp9kNHQdFxjLOXX2PGzJHD+3rU7mlknCa17iNcNeeW7uu09geWtDmy+m5mk8pMyQeXslV4qX1aoNnOkL+UeItejXvadWn1mqz5ateq6f9tmPhh7vk+nVp29U1fCfWaZL+ucq1YfiXDyWg2vZ4uYL53J/dK3+t8k9c/pH/ANbeCeV1/wCUrz+H2K7SOyNOqJEhIDRCddlcOXqXKUC6BCPOeaIRjmGoUMGh3iniCE0tRBhFyBMBJpMJrgSeqcBAAWkydCBn5qHMSYToUUBMInYpQkdioK1ITVd+sVYPVQUtKjv1ip5mUaNWMvzOPYWP03/uFZI7LGXZ/wC0uGjwbVd9QH3rKyMkenuS5gAhP3IHZYslakJzgQonbJx2TXbKyYRA4qu/ZWHhVqugWmkL1WeYapnk+CrPMtRlFUdosfcEw1XqmxVGuOy1BjrozTPqsFekAe5Zy6+Td6rA3wGmvRaZrWcROhWnYp84LbsSOh1WnYoYc5ag1G7ANwVA3uBTXRmuVC3uBdJGfUV694V1OTgxlzqTZj95y8hbkeq9d8LWh3BrLev/ALmP3nKaoOjk6Jp2CJ3Q2euSVhhP4VfH+dcm33yye0/30f8A0jky+j22gA1UrrOymdivOvEkOyx8MjhRmx/Zt7q5r4JXfAg+2YCwE/7/ANC9FDQkea4D8K2wuGcHv5T4ez+e5fxG0xii/wDNNKpDj/uvcpKPQl1b2vsbmwxGk24sLykaFem8aFrhBkeEEgriXE/hjY5hu7Cwu7qnhWZ+elY4fjN4XutscpcsMbcVQHFl01rY5nfKGA2eYNpdowfF7LNGT8MzFZO9pQxC1p3NF4/NewOj61FXotFjVw6/sqOI4dVbD7W4YHsLfCDOnkZX1OWcz3eX7s3dq36fzrn1n7XFn4OO4HRxejy6p/P7X4/26PC+aMmZoyXiTbHM+CXWHVX/ACbqgDqdWA0nkqNJa+OZs8pMEwYKq4Dl3Hc0YyzCcvYVdYjePg+yt2F3KC4N5nHZjQXNlziAJ1IXtSjgFthbSzLWeMyZeoFrKTbKoW3tGk1gIaKba7answAYhpA0GmgiO4wK9v6VOnjXFfM95RpvFUU8Np0rFzyARDqlCm1xGp7PMBsegXv9Pjufh9dOnzf/ALf+3y2fTz/V5S+GL5+9x9P3z/8Ay4zknINPIWZhTu7S0zLxGDKVXDsBol1S2wrnbzfGbyqAGhzOjQd+QtJ52vZ3LL2XbXKGV6WWbe6q3l5VqG6xLEKzy6pdV3GXvcTqSTEz0AGuqdgmF4PlzCfwRk7BaeD2pHbqBs1nnxc4kknzJJ9FlbegGAMPaJEHUcx+ndeK5vzrc4/Xc29cZ+nbp6SdenXv1tel5byzRwumdMWdp/fPrf5JB5WtpCnGjtw6RCRYOXmMzEeqkB5qIl3MOrZ3TYaDzjuN1BjWF8N9UubWSGkechINAaHN2OqcWdoyGuMSQYMJNPI2GRtPpogIAcAQNhqtZz5k+2zxkm7y/Xqi3NZoNK5aJdb1WuD6dVvgWPa1wiNo6lbGyZJEu5gI10nZPg8jnTHhrug0TImYsTzdlCtRzFaCxzbgL/wfjVmNnPb3bimY7VKq2HtO0Ejos3sYWGzblnFqGZLXPuS+RmZLKl8XrWlSpyUcVtJ5jbVjsCC4upvI7LtO64xk8GxXDcz4QcVwhlzQDKjqFzYXTOS4sqze9RqM1hwnzBBBBIIKJhcaNAVIwpjdE750oYTNaHCHDdM+J8tUVKFR9J/5zHFp+kIsPRWGlFMnFOTl/Cd1H9IZ+lMbZl1b2lao+q/857i4/SVbGycNkCptDQAFImDdPGpgalA9mvgFz/ipn+hlHLIo2tJ95i17Uba2FhR1qXNd5hjGjzP2E7BZHPefMJyRlutfX9w1r9G06YMue4mGtaNySSAANSTAWs8O8j4zVzKeJ/ECmWY9WY9mF4a4T+CaDxykuO3t3t0Md1p5RPaJDPcNMjDIGRnWd9dfHcwYnXOI43fDUVrl4ALGnoxjQGNHg3zK207p5dA393ioy7XVAR4JpKBOvqlHkgSZJ5t08AbAIEgboGEnmQoXbrDERcQXUiOWo0dWlI7oFnOCCEO7n/GHhPg2dfiWJ4bc0MKx2q+la0b+45zbYg09lrK9QBxZVEBrXu1cS1mpLQzzBmjJmaMl4k2xzPgl1h1V/wAm6oA6nVgNJ5KjSWvjmbPKTBMGCvbVOrc2TKlJtNlxavBD7eqJY4HdUxaWdFtQYDmnH8s84YwW9PlurdjWCA2lTrNqNptAMRT5BoNNAva8j8Xb3Bbc2dz82mdJnPT5WS3HwxfhiPMcy8P6OI1Xc0dLfWev06ZvxzPjl4nwHLuO5oxlmE5ewq6xG8fB9lbsLuUFwbzOOzGgubLnEATqQuv5ZypYcLsdacUtrbM3EhwpnCct2vNWpWFR7eYVrl4Abzs35QeyOVwMOa9na77Ab7FKNOji3GLM76DKgqhmG0aNk90AiDUo0g4jU6ExsY0CWEYVlnI2DPoZHy/Ssqj2kVLyuOetU8uYkk69CYHgvocy8Zad/buidr6ac9fnqs03HvJpzf8A7o/Jwfh67eqavX3uOny0y3r8bfo13IYwzh1mzDuHNe+fiWecwUqmNY3XLzUdQotDoL3nU81QloJ1cTUdpoF08CJI+rVebfg8F+bPhLcWOIdy59cW9SnhVCs4zMEtP1Ugf6y9IyT1K8DxPEa+J3bu7tzbc16zY2NOxtzb0TEhlb5Fy57T04tYJ/tX3FdBrfIO9Fz5n/tYwQ/62PsK4OtdrmCnQhu0FEaKsFyhKYRkKJ0l5hQPOpQgkSmgEbpwOkLQbJ5tSnEpupBSAIOqB8BJKdE2BMyshxmEIMJbapwdolgrUu84/pH7VMoKBlziOrj9qnWWgKxlyJzVYjwo1j+4suN1iK2ucbUfm2tU/tMUtWL0nxSTpEH3JqkUolNLdE8ApOMMOivcVqjXnRob6kqlWdVaNaTXDxa7X61cLzKhd3VOy4Yv45QfUNPm5Xj5jtD9Cjc8EeKdi+G0cStXMqFzag+Te0w5h8Qeh/sVo1lma6s8x1Mu4yYuaXap1tm12E6O9RsR4jwIWkbi8qnX+apHVOYAhQViC30Vgx133S3rusDfdPRZ+4ZUqMcWU3v/AFQSsBf6GDofAqphquJbFadiu7luOJbFaZi3dct6Wa1KuT8ZKjb3U+v+UFRs7gXSIcNHBevOF45ODeW/OzB/aK8hr1/wyYRwYy0dv5kw/TJWNQ6Goz8rHSFImkAGVzGGp9rFKn9IQhfD8ajSMYjU/pXIX3yhKNxRLu2tW4iZbpZt4cYxl6q1pbf2lW1k6wXsLQfcSFtJgGVHWYyrbupu2c1ZVyD4HuZ7jHPg32eAYm1zcTy5cVcJuqD+/SdTceVp8IBj+qu6VWtOupiASF5S4dX9bhj8PnM2UK7vZYTnW2/C1sIhpuRPNy+ZPtfpC9ZVyWsJadDpp9q0MXXt6b3doDTceCDbQMbHKKekAyrZDTsOUAQOnvCDiHta5wI5TMAAoIAxlPm0DidoMEFLlcQQGzO8aqQy5p7IDvX+KDWtDjD+UnbxE+HigbU3hpI0nbbzQa38U6JDNNR0+n7E4BxAHidT9iQjl53kAES5pCBcpFImRpMeMmPqTQ0ODjsAYGm4UnKQ3tMG5cQfPVJhaGnnd29YaTsOkoIxAOgAPjOo/gkNKjjBEfnAaeacSDU7MQdNDsdwmtjk1Jgjsun+0+CBQ1z+YnnB2larjGVrhuMfyiyrdtwvG2U203VX0y+heMbMU7imCOcDUNcIeyTBiQdpmHmC5zd4dsfNLbSARtDht/bxQaxb5mw+piNLCsyWr8t4vWn2VK4dzW90RuKFaA1568ujwPmrL1LWvSeQ6k4gGOZokKTEMKw7FsNfZ4rZ0ry3qEB9Cu0Oa4DbQ/b0Wuuypi2EAOyjma7sWNEfg3Egb22I0gNJIqs/33D9FBnGjXZSsMFYCnimcrYBt/k+3vQDBqYbesdp4htX2ZHulFucKDTyXeVcy2lSf8phdZwPo5rXNP0oNlB0TmmVqdXPFMMc2zyvmW9qzAZTwi4A/wB4sDR7yo6mLZ9vBy2WTm2DHDSpiV7SpkeraZqO90BBtj7ilTbzVHho6T19FpGNcQadTF6+W8q2VXHcbY3mqWlq4ctsJ0fXqd2kJ/OMnoCl/IXFsZuHVs55qubmi7/4ZhANpQPk+rJqv/qlg8ltuDYJg+XsKbhmCYZbYfaNdz+wt2BoLurnHdx8zJPig0vKHDWva47TzjnvE247mRri+1Y1vLaYYDsKLDq6oASPaug69kNG/QnOJcZJJJnXqk6oS/b6oTD3p8UCkmZACBRTSQBvqgD+id7o96QghI7GEDSAd0HdERuUHboGHZPZsmpzdAUBIBGqYaFNx1AT5B0S0CmQwWtIHuhaJxXzba5M4Y4zmF/K42dq91KmTHPVIApt97iFvvtNei8xfCXubzNWN5T4UYK9r8Rx3EWEsae5TDg0OcPzQ53N/UPgqOjfBeyi7K/wZsMvrnmOIZgr1MYunu3dzkNp+72bGH1cV2AaGFHbYdZ4NhNlguHUzTtLChTtqLT0axoaPqClHRBFX+Rd6LnrCf7quC67XjfvXQ6/yJ9Fzof+1TBf9samB29p7EJIAdo+qK05+ofORBQ3KRIAUqQSZTeUzzaI7uCdGiimg8sBFIjUJIGPBmQUW6tkpyBAKBxiFETroFIg6AJhBXt9veVOeqgt9veVOeqy1CEzusS8znRnlZP+t7f4LKjxWJBJzrUH5tiD9NQ/wRqRkQREQnNBKZonNcVjATyWGmPznR9qiryHR5KZ2r6X633FQXLvxhC16GOqBMdsnSo3HRRq1DU1C41xmpfEDhWOUjy1KV0ym8j82oeU/tch9y7K5ci49tA4avIBL/bUOWN5+MU4hIy2bJ9xcY/hVIUjzvAh7zoG+ZWx3uKZbyzhNbEsVu7SztKJDX4hiQLW1HeydUAoNiaxgCAzeSAXOaQMA5tvwx4P1bvEadGrRsLb41idOox/86rPBbStmuaCGg1CxpceYARzNIeXDx9m/N+O54zXcZgzBde2uqvZYxsinQpgnlp02/NaJOm5JJJJJJ9f4c8M6uaW7mu40T1+PtPp19pmdLnp53nHOZwWNGmZ1X0/v/Pj2emrr4TGQmVxQa/NFX2LuR1eysrdlGvGnO1tV5e1p3AMEAidVsGAcTst8QWOZg1XDsVuJluA4nTFnfhgY8n2bi51Os8mnIDSwNa4czmxr50b8H3i69ge3KMgiQfj9r/9VaDjOD4jl/HrrBcXtvi99avNOtS52v5HeEtJB9xXrp4X5Pxem7fCb0uqe106vvJ6fKz5vgXnPH7F8+/t2ab7yz7W/wB8vWWYMrWuJ4PVxrKouDToCbvDLum6lc2p5Q+HMeA4aEGDrBBEgrj+Ld1y3HhbxDzDmrC6tfsXmbst2wrh/JUfXxvDWk+1tn8oh1VrnMNN5klzgI7VRzm8V8FsrHE7TH8Fcx+D4zRF1bOp90EgEgeRDmuH60dF/Peacs18v37ta/T6/L7zt9r1lev5fx2nituatPr/AD7z/n1cir/lBUTHQwBS1/ygqBvdX4H7j+YHSF7I4aFjeDmWgYA/B9L7F42G69i8PtOEmWRr/g2j+6Fi3I6Ag5GQgYK5DCUv8IVD/pXfaUL35dGjpdu/pXE/Shen8aVK6eii4hHQgaIH5RFQedPhU5bvbTLuCcU8vtdQxnKd628Fan1t3ECo0+IBDHenN4r0FkbNdjnzhzg2abAsFK8osqFgM+zeRDm+4yPcocbwuyxrALzCsRtmXNpc0X0a1B4kVGOaWuafUEhedPgzZhueG/FLMfATMNzUNO0uDXwmvW3q0natd/Wbyn15lpK9WcnMwkgDeZ8E3lPLzENII7u2qsljnOEAsG5UDmcw7hPMfSB4oqAzz8jSJadXxtCaecEjUxqRGo96lc1rQI1E9JOnVDlcHmGbazzII3nkBaWkgx3R/aEARADg+Bu50TPiiQDHMeux3PvQ5WvaSWsJGsgkgeIQDtEczgCCdmzOqTWtDJAG8eCc0ODQ8NOunMdwfD+3ik6SztAgEES4jQdUDIaGQ6A12+mpKBLvaSZbGkJ2j+WJiYIP2olnNTDnbd2Oo13lBG4zL2ntjpEphl41Mx12n3JxbqA6S2NS3+3p9SJPdkQRt5aSgb11MbaeHmhUb2mgu0cdSnGQSQPSNJQeBzA8h218P7aIGlzXOkASTEDSFK2qWxLjPiJUYaJB5Q0TvO6Y4gu3cD0BOwQSPfJMkmNNSom8oqF3LB8wj0hIFACOnVIyI2MpTzOiCI+tCIDoOv2IDp5oAGE5xEzEeUQmoGl0PjxCGhOqcduhHgQm6E6t96B0JdIQlo0SnzQAblNduDPTVOjtTBTD1QNJ13RB0QSQODtUeYEpiIMAklTHUVcRrtt7VziQ3rMxA8ZXnfgFbP4mfCXzVxiuKRqYTgw/BeE1XA8rnxALPINc95/pgsl8JXPlzhWRxlTARXr41jz/AIhQoWpms5juy7ljYukMHm5de4WZFpcMuDODZNp+yNzQp+2vX0xo+4eeZ5nqAeyPJoVG3OcXPLjuUhshuiNlMiO4P4l3ouU5hxJ+DZrw/E6TWOfRumOaH7GSBBXVq/yLvRcZ4hn8fbn/AFml++FR6AwXFKeM4Hb4jSaWCq3tMPzXAw4e4grJHdalw9cX5MbrMV6g+ufvW1+qsYopDolHkmO5gICmUPMQmSfFNkzqVLyyJQBpJ3RTT2TARaZ3QN1hPbtqjCCJgTEJjzDZROoSc38V7kVXoCD9anPVRUSFI5ZbkObssPS1zvdk68tlTH0vf/BZYEDdYq2IObsSI6W9EfW9ZvdV0lOamkFPZ0QJ2lSl+sT9RVe5J9qVYeD7en7z9SrXJ/GlWtIJ80xx0Uo2Ubt1GUTu6tC4gWTMTv8ALtjUAdTqYxYl7Ts5rbqm4g+oaVvrlzDiri1PAv5PYtWcRStsZsX1T+gLmnzfsymkan8KPEa34Ay9Z21Qstb2/vbi4pntc9ah7OgxwJ1bDXPECAZkgnVeaV6v+EJlW8zDky7xC2BqXOW6/wAcZQo039uxuWt9o8kNIc9tWk92haG02kuGxPlS3fRp3dKpcUfbUmvBfS5uXnbOokbSNJX9y8Ibmi8s06dHfTbn63M/22P5jz/RqnGW6u1kx9sX9ZXpHMGJ8HeNvErDcOq4vmWzxM2zbC0uKdGmy2qEFzhIcC+SXEaho2XEOIGTLzIOf73LN5cNufYcr6Vw1vKKtNwlro6HWCPEHfdb7lnN/A/LOZLfNFnlnNxxK2PtKFlVuKNS2pvjQ80h5joTPotBz9nK9z9n29zNfUGW7q/K2nQYeYUqbRDWz1MDU9STtsryjh+I4fiPwtuapsTT214z5s+mPh39DmG7tbu159d03dt/8Oe2PXP/AMrfCnELzDON+VLmxreyqvxOhbudyh006rxSqDUHdj3CdxMiDqu85ztrY8ATZ2tLko4HmK7w+3aXFxZQp1qzGMkkkw32Yk69lce4J5cp4txJZmHEalW2wTLTPwzf3TGuPIKPbY0Q10kubPLoS1lSNQur50urq1+DxgVHFqdOji2O4hXxqvSptLWt9q+pVc0AkkR7Zg1J2Oq8v463NGrck0/6p5Zf91n2n2z8X2vDGnVNOb2uf7Z/nw+DiNwYqkqECAFLcEc5UfRvov57h7Atl7Q4dMb/AHI8skxP4MoH6WBeLztsvZ+Qg6lwty0wf/wq2n/5YWdXYbqgTCKB1WBhqB/nT/N7vtQvflZCVqZvHTtzH7U26JFSFK3FQjtSkgXSZiEJMJIpy85/CayTiFlZ4bxlyfSc3Hsrv9tctogh1zZyHPBjfkguHgHOXosGQoriiytQfSexr2uaWlrgCCCIgg7hUY3hXxBwvijwtscy4dUY99SmG16Yd3HgbFbi9jms53ENkRr5rxXglW7+Ct8JB2H3AezhzmaoalrVJJZa1DHNSPgWkiPFpafzo9qUbqhiFjQurOq2tQrMFSnUZqCDqCEZ7VWcOWrE9J01kpFg3Dg7qZ6KZwcKh7Y02Lt9uiiJ5jyCpykDmHKd/cjSItBDiAY5Sdemn/2ojmeARq0ECTpqYEhOHOXdrw0EaAJoHMOyZDvztv8A7UEY17WpLx3ZmB5+G5QcWkDc6CBH1BOqQ5wBYOWZM7n+xSIExBJkf/agZPK5vKJ6uneZj7EqgLiNeyPr2Tuh7emoGmyadA3SHDWCgQaDD3E8uug38kw8sl3a1PZEIl3LAguEboOJZALpAOg80AknR0Bs7gdU0AyAQS4xMnZPALmgAQI6dB1QcBzFrWiZP2IGh/Z5uUOB6RMoEgzO+/1okjkDvFEw09ufcgZyRtJQ5dRuJ9xTpl3K069QiW6GC0RrqgYW8oaJIIEIOPZEaOGoPUFGIE+cx9sJakxptKBkmT2TprqEhod9ET2Tyl09fTVCCT7pQLpCG3VN5iHbTHRGTzEH1QKAd0dYMQhOnh6pbCR1QMBk+aLhHWQm90xMoEzogU6oSml2uxQB1QPnVYbM2PWWAZeusQvrqnb0aNJ1SpUqGAxoEklZOtXFCkajtl5X4p47jPGbizacFclV2exdU9ri97TPMKVNjhzT05WaE+Ly1vigynAjAb7inxrxHjbjtuWYLhVT4rgdGsJL6oB7UHYMDuYn898fNXqgkuMnWfFYvLmXsIyjlHD8s4FRNLDrCkKNFrjLnRu5x6ucZJPUlZNSgfOTggiN1JBHX+ScuL8RDD7fx+MU/wB8LtNc/inLifEafbUT/rVL98LQ7Pw4/wAU6rfC5ePqC28gytR4cmcs3B/1p32BbcjF7m826cBLUuUeSBJaYCIBZqkZ8UuYyiBJRMkB46onsjZB5LdkA4ndDI8x8CiNQkg4wijGsJpBh2vRPG6a4wxx8iggtx2Br0+5TOCjoCKbfGB9ikdqpejUMOyxVlrmjFjG1OgPqcsqdli8OHNjuLv/AE6TfoZP3qZw1V89U5u4TU5u4WZ1ocTNzTEfNcfsVS5+WKtf++U/1HfaFUuSTXKWiKUxycmvQQvMLiXwgzzZRtKcnXELb3/jAu11CVw/4QD4wXCmHZ2I2/7xTSNtyfc1c2ZBw5zrejeY5hFGpQbb3byKWI2zmcj7er0LXN5dwRzMpvIMFq4vm3gtWvsSxbEuGlOte2tm5pvMv3M08Rw1zmOeWFjvlmaQx7HOLzo3n5S89RyFScMq0a1F7qdRryWvaYII8CtrxGtg2MOoVczYdXF9bgi3xbDqjre6oyCDFRjmuaCCZDTBB2Xo+S8+3uW6vy6un3n1nT44xZZm9+z4/MuU7fFzrOv2+1/t2/d4luba4s72tZ3lvVt7ii91OrRqsLH03tMFrmnUEEEEFbhlDhVnHOdk/E7GypWGDUmOqVcYxN/xe0YxofLuciXAFjgS0O5T3oGq9UMdc0qDKNjxmxuhQpMaxrLywtq1QNAjtPdQ5nnTVxJJ3JKwmJW2Sa158ezTj+Yc8VhUbWZaXjuSzZUa3la4UGhlMaSJ5TMkxJK9jveOpdv8k0y+/XVftdOmf7rj2rzu34Zs1Z1Zs+k/XN/b7MBk/KOVsRyzb4RgbKwyNZPZiONZjumOt349cUxLaIpugi2YXEkEHtNgdqXu1TiTmmpm3NVXEWh7LOkBRtKTvm0xOpHiTJ+gdFtGbMz4rmGlTtaop2eHUfkbG3HLTbG0+JA9w6ALnOKtDabgF4HjuP18ZuefXnHfr1vX1vxvykkxJJJI9XwnCaeG0Yk6/Dtj2jUrgzVcE0d0eiNf5ZyA7o9F+N+snd13ova+SGhvC/Lcj/4Xbf8AKavE79KTo8F7ZyaSOG+XGnYYVa/8pqxq6jbXeSaToEkuUlYSMLaflk+JcfrKF4R7RG0BN231P2lNuh+OKmXWKcdrdGEpOvqhMKhbIxogiCg0vihw4wTilw6vcqY00sbVHtLa5YO3bV2zyVG+hMEdQSOq498HfirjuSs13XAvioXUMUw08llcVCeWvTPccxzu8xwiD69QV6VIkrkHHfg03idlihiWCV2Yfm7CPx2FYhESZk0Kh3NN37JM6iQQ789rTTL2wQQNtfoVU02hjiwST1Op/tuuAfB747uzLaVci55a7C81YW82lehcjld7RukGfTQ9R9K9CPaC8cri4+eyJlWdEnlZHZ73gmEvLOyWt8GnYeX17KblBeHEyBuBGqikEGC0nUAt6n3IqNvebzdozsTP0fT9ScC0GfA6kx9CbUgAHVvNuT4prmtEc/e15j9wQJpGlUS+esQB0lM7Qd2pf15idR5KVpaSSA4RoDKbrzDsloIP/wBqBgAc+RExpPjMf9EnAloJE6xEdPFPBEkanw11TC3sEy7mduSZQKACAOuiBk1C5zTMQNNgg9w6PDSOhRcexIPv8AgDWw0jw2COvKWxudZ+1NBJaNY6R1CUy6R2T5GR/wBUDXF3NpA8SBuju09mSNfFHQCTqCfo1TSG7jSdggYHAjSSk0REkaCCUXOHmNdJ6+SbrBmCD4IC5sVHNO4MJp0OmuqdOg1KY4kHRum5O6ACNT7kJPOTEozqZMBNnUxpKA80nUIF2gPUomQ1M5uWSIQEgRIjeIURM9E8HQqOZb5ID5qN720285I5UKlUUwXEgLh/GrjTZ5Nw92C4PN7mG6bFCgwSKUnlD3AbydGtGrigoceOLl5hNFuSMne2ucy4iWUaTLc9ulzmG8o61HbN8Jk7a9C4FcHqHCPh85t82jWzTiobWxW6Y7n5SJLaDHnUsbzGT850nqta4C8ErjKtQ8Q8/wBubjOd5NShSr1PanDmPGpJ29s4EyR3RDR1J7sTpBQMnxSHeRjySDSCpgPG6KaOicNUgir/ACTlxbiN36B8bmj/AMwLtNf5F3ouMcRR+MoD/WKUf/MaqOycOf8AFev/ALS77Atsd0WpcOP8Wbif+8u/dC289UYvczmKdII1QOqMdnRGbS0nQIoQirggQDuiRDZhCDGiWpGqpkUDHkigSNkUZ801/wAk/wBEQmv+TdHUFTHRJcmUe6PROKbR+TA8AiSsOsoLGYTriOMn/WgP+ExZKVjcHI+MYs/xvCPopsCljS+ns3UcqSm4Sp2ZI/ljfKm77QqdxrWOitudF8B/oj9oVWq5pqmSEvYQHdNO6kPLPeCaeWdHBBA9srhPH8zaYNTj/wCI0ff3v4LvDx4GVwrj6w82Bt8cQZ9THlXT3GwcPgG5QYDp2ithuWtcwSAtfyMD/JKh6lbDcg8jVsYm5oU3OPZHRYW8pMY3QLPXEgn3LBXxPKUZrWcQOhWnYseydd1t+IzBWm4rMOlbkZatWj2zkNIHom1j+OckNh6LXYKofxTvRe3sosA4dZfBgxhtsJ/8Fq8PVD+Jf+qV7hy1NPIuB0xsMOtx/wAJqzgbRy+aDtBpqnnZNO2qwRhLPS5J8zp9Kbd/LFG0/Knk/nH70y7P44qVuKnQ+qBR6H1Q3KRRRG6CSoclp1Q5igg45xn4IUs91KGbso3TMHzxhoBtrzRtK8Y3/IV/0fzX7t9Nq3BDj6ccuX5Iz7aXGDZosHm2uLa7aWPD26RruPA9QRvIntcAmVy3i7wVwbiXb0sZs7g4Lm6yH8yxmiDJA/yVYDv0zp5jodwQ7W7lqUw9jpa4jUGdOplQkDmnkEyY5T06Ly5w7465m4fZkbw3422LsPvqcMt75zppXDBo2ox40ewiO0PRwaV6csr6xxSyZe4beU7mhVAc11NwIIMIHuDucBmjyYJj+3n6SmVAW0Q93Jq7Sd1LBc50zE9eoO5+z6EnhsczYOviDHqgjbpAMtEzoY+gbphJdodXEzzHoE4u5dGHswBO8e/3oQOSWA6xM9EAIcGgMdHXQbwmlrgxo0AjmBJ1MpxILnAGG/YkGy7XQA6ieiBp5i8BxAE6JgHMQ4xAMEFSkabdoiAPNRAmNyXSUC5uYuM7Hp0SJ05TJP8Ab+3vSHKHaeRP0p1OjVeYpUnvg6EAn6/oQNLQDyzI6eSYe4Z0I/tCufg69gn2TZ/WCirW91SJdUt3tAE80AifcieZC4kOLN/T+3mo3d4idY2+9OJaS579AROmqbB5A2B1KKAjxPvTS54dDPthPJEaqNwkyBHmgRILICZ3SJRmNwfCegTgQW6DXoga47hM6QdE/lGvMSB4hNAnvGCdz4IGHTZQV7hltSNWoWho3kqjjWP4bgeH1b6/u6VG3pAlz6hgQvLmcONGbOKma/5CcHsOr3VWq72dTEGt7DNYJDjoABu4w0eJ2Qbjxf48UMDuTlXKNP8ACWZLgimylRmoKBdoOYN1c7waPKVmOB3AW4y5iD+IPE4MxLN10RWo0KzvaCwJ15nHY1ogeDAIHUrOcHOAWBcLmDG8TrtxnNdYc1a/cJZQce8KROsnq869BA36+Xcx0n3oHkiTBgJhOqW+6UKUIGU9MjVPVSENU4aIDdFFQ3B/FOXGuIo/G0P9ppfvhdkuPknLj3ERs8hHS4pH/iBB17hxrlev/tJ/datwPVaZw2eTlq5OsfGnR/utW5jUoxQjVIHRE6JoGqRnByB2RSWlhDZD3JCUiUMG85nZO5Z1hNaI1TpPgpQtjCbVj2LpPRO13UdbWkVLlJ7BR7o9EHd5GnoAPJB3eWXWQ07LHYN3MRd43r/3WhZF3cKx2CfkNy7867qn64+5Si8ns3TD1T2bqBp7WIj9GiZ95H8FSqsHtj1V1hnE6g8KI+0qpU+WciRCWaqKoDGiscxTHAeCKovqVQYEri/HGsyqcCpOa4VBfg6+Hs6i7ZUAlcN44u/vxgLf9aJ/4VRXSNwyraG0yxa0nd4t5ne/WFmLjVo8li8q1DXyxbVHEk8g1KylfVrZWxjbnc+5YG+2Weut3e5YG91afJGa1fENitNxY9krcMS6rTcV+cumllqtbWs5IaAeiVT5VyB7o9FoMf8AJP8A1T9i91YBRByfhBmIsaA2/wBG1eE6h/m9T9U/YveeFAUsvWFMCA22pN+hgWRm5Ca7UJO0GiAA5SfJcxhbE81wfMlR3elZw80cMfzkOiDJ+0oXnaqGN5hZdJ2VJ39UJ1SI1TZ6KwOlGQmDRGZVyHT5pIDdByB0+aR2TAdU/cINXzxkDK3ETLVTA81YaLqge1RrsPJXtXjapRqRLHfUdiCNFwI5d4rfB3c7EMHv6+bMoB/cFMCpatH+dZuyfzmSzeQzSfUYPVO1mQYKDQOHXHLJmf7VtOjctssRLQalncENe3y3IPkRI8101pa+mDSfzt35miZC4LxC+DblHNuIvxvL1Z+V8ac/2puLNpNF79dTTBHITOrmEeYK5/Uznxy4J1haZvw2vjWB03gfhS0l7HNHUuG2nR0H1QeuSJDeV0zrKBae0XdnXWNT9XuXKMlfCDyDnG3ospYoLG4eJNK6IYQdoBXWKFSlVosq0KrKrDrLCCB5yN/VAyHc07gncSiWS4jQAbDw/tqpwOaXac6a6nzNAb0QVw6HczgS0HtSdx/b7UwczCNPUnqeqmee82NOg/t9qBY59enTaPlHcu0R4kbzCBUqTHMbXqsqBpdyU6TB2qrvAfRPNpsSSAFzTPnHPK+Ubi7wd5q4vitCpUoPw3Cq7qNChDmR7S55Q72kcximCGu5mOEgOTeOee6mUcjmtg+I17fFcTdUwywdb1nNFCjTc34zVgNj2nMG0xJ5mhwcwtPOD5CtbW4vr+hZWdF9a4r1G0qVJglz3OMBoHiSQF/QPC/hfb4rb/q+Lt8uek7Zx36+knbpi5l6yTr4/nfO9ezr/A2O/wB/l87e/tj09ux1PhM5yrXDa9bK2TqlVu1R9jVLh7/areMp8fsIxm3FC6vquWMccXOaL2s+6wq7quLNHudzVLZpJqQGkMptMuL4DVzrE+DWBZYZb2WduJ2FYJjVemKgw9lnUuRTB256jD2fWI8JXK8QtW2OLXVky6oXTaFZ9IXFu7mp1Q1xHO09WmJB8CvU6eTco5ho8vD6cY7WTVJ9Mzy6p93xNXMOP4TVndufhbM/p1l+z33a3tPEru7sKto+wxqyaHXNi48we1xMVaToHPTdyuhwjUEOa1wLQ8Fha0kgTv4D+2i888Jc63d/ki4Fzf3L8byVRfidg59Z0V8M7AurVw5SCA1jSzmMhxpgFrWEL0TdPt6lejd2rue3uqYrU3DYh0besg+9fy7nPKtXL9+7Wr0+3vn5WWX4dZ1xl7jlnHTi9qav/n45+V+8xfVDoZ1A30KYSQyCdesJ7zzHlpDzMjdBtMMPO8iCIMr476YNa7mJB5tEgOzzmIOo9FBeYlYWVF7rmu2k1oJJcYXGM9fCXyPlStWt6d+zE71nZFpYkVXnwBjRvvIVwOy3N5Qt6ZdVqhvKPo9VxTiV8IfK2S7epZ2lcYhiEHloUSDqPP8AsPNcgGMfCC+EBc+xy1hlXAcu1aml5WcaVECd31fnR+awOO67Vw5+C/kTJNeni2YKjs240CHmve0/5u1/iKbieeDEF5O2gCYHIcEyBxY+ETe08Uzdd1cvZPPaAczl9uPCmzQvPmeyPElepMkcP8q8OcsswPKuGU7Wloa1cgGtcOjvVH9fIbDoFs2pMk6pT5qBju6kyZRJ1SQEo6/pISluUDgPBPTWynIEOidPmmFOG6COvHsnLjnEMfzdzvza9M/thdiuPkiuQ8QabqmH1xTpPqv9rT5WUxLnHnEADqTtCDqfDCo12VrpxjW7d+61buY5dFqmQMEvMDyRb2+JBjb6s51xXpsMim53zJ6wIBPiCtqZqIRz9Rb1lB3knHYpiJ2ASnA6ItGijDtO1MrSw8ox5JjXEkBPfspQtOVJM5SpBACYDSNFFWI9kfoUzj2VBWj2PvhTUTuLNh6IOIlOZ3FG7vLLrKR1BWOwGDgz3eNzWP7ZCyDu6fRY7Af8BNI2dWqu/wCI5ZpV89U9m4TJKkYCTuiIqRBxi5HhRZ9rlVqEe2cpqGuN33lTpj6nFV3/AChB3RIE6priEiDOiYQeqlVDU3K4Nx0I/lBl8c2puHCP/Ceu8u7y4Dx0cG5sy+0/5+ofeKTv4rWkbxkwkZRtmeAW5swNzqdJ1/cNtfaEinSDS6rUMEkBo1JgExvodFh8i0LfBMlWF9iVajb17mk+vRfctJp0KTWl7q9Q7NYGjckCSwEguC4lxD+EHit1i+I4bw+uKlhh1YinUxZ4Ju7uGFhLC7ShTMy1rWtcCC6Wl7mr7vKORcRzTX5dqdJ63t9/8den1fK5jzXa4OZ13r7er0g7K+GvpUqrLHFbptZodzc7KZaCJlzXlrgfKJC1/F8qYAy7+KDGLnDbh1RtFgxCiRTq1HN5gynUIa17oB0a52x8DHiG5ubi8va15eXFW4uKz3VKtaq8vfUe4yXOcdSSSSSVuGUOKuccmWT8Msb2lf4NVY6nVwfE2fGLR7HB8t5CZaCXuJDS3mPekaL129/9P9enbzt7s1avbGP1zf2nzj4G34rl1Y16MT3zn9On7/d2PNuAYpl679jiVAND5NOqwyyoPI/duudYqRLl2rLWdsp5gyNau9pUqZYuH08PvcPvKj7i5wG5eCKbjWdJdbvIIbVeZa4gAwSylyzP+XbvKuarnB7ol4EPo1YgVaZnld9oPmCvC8Xwe5wm5+HuSyzp1/v/ADHrLZivUcNxWjiNPm09fl2c/qfLOQmWhGp8q5MPT0C/O/QjqibWqP0D9i972bOXBrQeFGmP2QvBFWfi1WPzD9i9+UGxYUGDpTYP2VjUMimOMAkbp51TXN0PosDB4WI5TO4JSuh+Od6yhh0hzRMQEbqfbO16rLcUn6BR80FPfJUUao2fMoBxRHRNRIkB6oymT5o6lWVClO3TYnZPSAQikkqGk6oEy1zTBDhyuBEgjwI6hIjVKEHG84fBm4aZnr1b7D7S4y3f1TzurYU6KRfM8xoHsevLyrRaHDP4QHDWq52TcxUsw4cz5OlRq+zqgeBo1NP91xXp4zCbzeSZHnC0+Ezm3KuKMw3iNk66sK+xdUout3HzAf2Xe4hdKwT4R/DjFWD4xiVWwqHZ1xTLR9IJH1rf7u3oYhZ1LLEbaheWr+9b3NNtRh9WuBC55i/ALhNjFR1R2VmYbVd8/CqzrUg+PK08v7KDf8NzdlrHmiphONWN207CjXa5x89Fm7KrSqY1TDHz3iJ32K8z4z8FKzNY3WVc/YhY1QIbSxK0ZcCf6SmWOHrBVrh/wy4v5C4nYLit9mixxbBqNfkuqQvqzR7JzSxx9nUaQSA7mAncBE1dmD+EvVq1+I+X61YRVfl62c/1NWsStS4MPtWcesruvC0U/jgA5vzy0hn7Rauy8e8oUsVyvXurdpdjeAvqXjWF5qVbvDKtTmc4diS2hVeWhody06YJMc7QvMVGtVt7inXoVH0qtNwex7DDmuBkEHoV/buRatHG8o/A0XHS6flntftZX8y5lNXDcf8Ai6p6y/b/AJmHrrMWI5axT4VLMg4tkHA8Qo4lbh1xiVxQ57ovFAuBa+ey0NYGwI6mV5s4lZdscp8V8by9hlRz7O1uIo8x5i1rmhwaT1I5onyW3U/hDZ6ZTp132WXq2LU6HxdmNVcPBvGs8OeeXzjljyXLr29u8SxKviF/cVLi6uKjqtWtUMue5xkknxJTkXKuK4Lc/wC500zRNOPNbnVL/q69unTC8047Y4jT+Trquq3OJMS+nx69XRvg9/8A5R2XP/vn/wDVaq9D4DmfDsB4DZMxLHb6laN/BzGNqVXRo1jQDr5AfSuH8KcFfg2ScSzY0RmHG+fAcr0Od1KqatSG17qmeQlopB3yjSAOWowkFwXUuJ/BbDc9NypgFfMNxYYXluzNBtG2tm1H1XOaxpJc50N7NNvzTuV4vxtxGjd4rp6Y0/XT5rfpnVJ85Z6PReGtnVo2pb8b98Y+vTPyvxYzMXwk+HuC81K3vje1RpyW7faT5dmVyXGvhO5uzLiv4J4e5TuLy8qaMbyl75/UYC76V1/Bfg5cJsGLXOwS6xaoD38TuS8f7jOVv1FdMwnB8KwHDhY4FhdjhdtEGjY27aDT6hoE+9eGr1byTS4K8f8AilUp1M85i/k/hlZwNShVrFhazqBRpkucfJzm+a67kf4L/CzJrqVa4wx+YbunB9ribW+yJ8fYt7PudzLsgI8EWu1mEzhMJIhjGNY1rKbQxjGtDWsaBAAA0ARkwm8yBfAUIdJlNcdU32mqRcDuEU0uMpBxlA7oT5oJgQeqIUAcZUjXEoJeZOBlRjZSN2QIiUUkkEdcTSK5Tm+6fYYhTvKYaX0bqlVaHCQS14In6F1et8iVx7iJItnkGIrMP7QQd5wDF6WOYHTxClSNKZa6mTPK4biVktQ3QLTuHZLsr1vK5d9gW4jTdHPBcx5TKDYITiJCTQAEDQSE4HRIxKYT4FXIcXDmCMym8skFOiAloG2iaCeYhE99GFQYkKtX0b74Vk+AKrXLSGNJ6vCzRK3uKJ3eUg0aPRRu7yy3AWNwDXLdt4EvP7blkT3T6LHZf/xUsD40+b6SVmxq1kOVPpaOHmgkwwQURXtzGN4j6Uh+yVC/5VxUtt/hfEj+lTH7AP3qJ/yrlewA3UbgpBuo3d5Zogf3lwvinh5xrjFk7CCS0XV8aJI+aHNDSfcCu6P7y43nGuyh8I/Ij6kcv4QI12Eta371vTBf+EXm24y1w7GAWANGpjtU2jKtB7gGWlAN9ozQjle57+QgBwcwuBOwHk6zuPieI2937CjX9jUbU9jXbzU6kGeVw6tMQR4L0X8J60q1sBwK6oA1aGHYle2l1UOns6tcU69NkHV00wTLZAiCQdF5uX9v8IbG3o5ZpumddVufvif7ZH8y5/u69XGXPaSY+2b+uXo3g9mCnxJ4g/gm94X8O6GGW9B1xd1rfAw14GzWtLnEAlxG4OgcuUcW73AL7i/jByxh1nY4ZQqC2pU7Ok2lTcaYDXPDWgDVwcZ6iF1vJ7/7kvwTMRzc/wDE45mNwp2Z2c0EFtIj0b7SqPULzduZKcm2NO5x2/xO1029P5NMzcWzrqv36SrzDd1aeG2tnX11381+Evafbq6RwTzIzCeJVPL2I06tzgmZWfga/tWOcOcVuwx2jmwQ50c2pDX1I1K6vxNtrnEOC+AYzidanXxfC7urgt9WpkkVX03vpufzEAxzUSRIHfXEOFOH3mJ8b8qW1jR9rVZidC4c3mDYp0nirUOpGzGOMbmIEnRdyzje2tf4ONxilrV9rbYxme8u7V5aWk033FdzXAEAiWtBgidV5nx1s7endmvT/qsmf90/WT6+X4PseGNzVdPlvbrj9L+n9/i4PU1rOTZlJz/xx9UGmWgr+fPYZMqCbd8eEL36wcrA0bAABeBmAOIb4uA+te/3gClI8AuaRZ2QJHIfRE6iExwhh9FlYweGtmownQQlcSXz5o4b830+5G5jm08Vmx0UagM7JsHwUr+qarAyED1RcYS31SwNAM7J4EFFoTqLX1KYc6mQdi3fl1P27qhoGp80WySAD7piUri6tLOi6tXq06bGjtuqODWt9SVgXZ0sbq8NrgNle43V6nD6PPRb61nRTH+8s2kjYm0qjh2R9KRoVS2AB6rDNvc614dTwLD7NpEn2977QjyPIwj60X1s8CSz8CkHxfVEfs/cmVwy76Lm7AkDcqMtIMELXq+PZ+sml9TK9rfsBmbPEGNcR4htUN18pVe34pZabfCzzBa32Xrpx5QzF7V1BrvAipqx3rzK5MNnMzskAYU1M2tzQbc2FZlei4SHseHT9CBbroqiCDOyfA8EiNUj1QEKOs3nYQQntKThJQVq1O4xClbU7TEG4djNkZsbx7S9j2k9qjVbI52ODQCJmQ1wIc1pHA87cJss32JXVwLy14eY5Uq1KhwzF639667Q5g5ra6DWhoILnezILgZAYxrQV3+tRZWbykJtS4ujZOsL22t8Ss3CHUbtgeCPDXf3yvscq5zvcu152rfp7e3XMs/Welma+Zx/Ldvi5jVJ9f395/M5eUP/AEe+L/8A+aP/AOH2v/1VlsH4V5awRzf5W4y3MOYJcKOT8uVfbVnVWlk07muwEUQCXtfoIAJa9xHKu7VMmcN31TVq8NcKD5mKbWhv0AAfUs1hvxXB7N1nlvL+G4LQduLai0E+egAJ9QV6TifG3Ebmjy5x/wCWeX9fNr/TF+MfG2fDW3o1Zx97n9JJ+uZ8GOwLB8QssXp5qzZQtKOJst/i2D4Daa2+DW8AcjCIBeQGhzwBMcreyABm2Ne5zqtVxdUeeZxPUlR06Dg91as91So7Vz3GSfepXO0XiuI4jVva/Nq/4nwj0uzszZ04nUSIKPMIhMlNJ1XB3PmGwhKaXhrCXGAqdbE7a3pOq1qrKbG7ueYAQXpTC4rlea+PWR8sOdSqXwuawkCnQJcSfQa/UuUYr8LC7c9wwXL7gzXldXdB94M/YtzRWfNHqyYSDl4xqfCkzw55c20tGz0M6fUprX4VOcqbwLjD7Kq3cxp9cK+RPO9kkghNJMgR9S80YL8LCwr1GMxjBX0ZME06mn1hdZyxxbyVm1jaNriTaVdw+SrnkJ9Dss3SsuW/N11UrSAFXo1A+m0gzI8VKDqstJk8KMP8k4OBCCQbopoKcgZW+SK49xIMWVQj/PMn/eC7DW+SK47xI/Iav9Mz94Ildb4cf4sXH+1O+wLclpvDj/Fq6/2p32NW5kSjNN+cilywkjMNcCdk3lcNwnkwQjIKQpJIAylOsIooDdFIFaA1DtlFduHs2D9MKV0nbRVboENpz+ePvWKsiYd0eijd3lK3u+5RO7yzlqQyoYpO9CqOAiMq4cP9A37FbuXclnVf+axx+pVsEHLljDx/q7D+yFMqvIDdKUm7hMtWK1mD+FcWcRp7Zg/4LP4qN/yrlYtB/PcTM73Df+TTUFQRVcErEMTTsiTCa7uoqB+8rztxiqPZxMwapReWVGGs9rhu0gU9QvRLzIXnPjAebijhTB0ZcE/RS/itSDq+YRaZy4auvMQqUqGCY5ZttcWq1KlTlwyuyXUboNBALW1eUPmAW+zLnBlMg+Rc35Qx3I+a7jL+YLX2N1S7THtk069Mk8tSm75zTB13BBBAIIHrDJ99Ww3LtAtptr21WiGV7d4lr29ffEq1cZYoYlg9xh+B0cOzFgdUh7ssY9Ue02Z9m6mPilftOtwARADXNEHkLJJXtPDfiT/p2drX10307fWXtnHTriWSdZjr5nnXJ5xONenvPXv9PfGevTrOvS+nihJejrrgtlIXDqlzkLida1ah5322HXNhcUKJOpZTqOdzOY3YOd2iACdVs+VMg4ll0VBkvItrlp7TH8qc13FO8vmMLHhzqdClLKTxzkA8wa5rRzB06e63vFvCaNvzaJm/GyT75v6S34PMbfIt/VqxruJ8rf7T9bGncPslZhyVhBsqFNlHPWbLf4rbWvtKlOvguHGTWu6vKRyuJDOVphwc1sEu52CXjLiWHUKmF5GwMn8HZfotod6eapygEE9SA0AnxLlsd5mDBcj4dd2OUb27xnH7xvJf5lv6hrVqkAABr3Ek8oAAjsgAHtHVccxOYLnEuc4ySTJJX8v5xzS8fvXXbn4+/p29JJ2+tvW17bl3AzhdEmPl8vX63/j0a5B9s5IDREmKzvVIbL5PmfTS2bS7E7VvjXpj9oL3xI5YG06/SvBuGDmx2wb43VIfthe8XDtO9Vii9qmv0puJPRFx81G8yxw/RKwZYXDRsDppp9CNyOV/KOnVHD92+n3JlzPPqsusVnbphSJMoIgESE5rUgNJRdUbTZzuIAHUrQf2GUzUqODWjqVql1mu8xbGa2AZLtad9e0nct1dVXFtrZ6f5WoAeZ/hTbLvHlHaTT+EM6YzWw3DbmtaYRbn2d5iFHRzn/5ii784DvP+bMDtd3fMLwjD8Gwuhh2G2lK1tqTQ1lKk0NDR958TuTqVm0ajh/Du1fefhPNV5VzFfB0023QDbWh/R247E/pP5nfpLcWW7KVNtNjA1jRAY0QG+gVnlRhc8rEHs+gSNIT1+lT6BCJ6JJSqtS3YWxG6x17hNpe2zra7tqVeg8Q6lVaHNd6grNOGnRRuZJV6o5JfcNLzALqpiXDnF6uAV3Ol2HvJq2FXyNIn8XPjTjxgqTLXFD2mZRlLP+GOy7mAz7HneH2960f5SjUGjxG40c3q3quovogjVafnfJWDZwy3cYTjFkLi2qjmBb2alJ47tSk8dqm9u4cNfctQbFUpgPEagjQ7qMtXG8o5zx3h5m604c8R8QqX9jek08CzFUZyC6gfk9bo2u0DaYeBzN6gdqfT5Wghwc06hw2IWoIAO0fBIjVOQO6ojHe96eAJR0800FIlhjmN8EgNNAnH6U0SBEopGYURUqjePMIGEkKOpUDGlxMBGo8NpmSFxnjTxgsMg5aIpvL76r2KVGnDnvcdmgeJ/wCpVkyluGa4k8Xsu5Dwh9e/u2Or7U7dnac9x2EDU+4FeS85cXM8Z2uqjLq7qYRYuJ5bSg8CoW/puHd9B9K1C9vsVxrG345mCu25xOrsAZp2jSZ5Kfn4v3Oo20UYZC76NHu46tdz0RwWgtYYnc9T6nc+9MDQN1Y5T0AJTSAumHPKE0w7ommk1TbIGfBXBKrubA0CVC4urS4bXtqz6ZHRpI+xSuCje0BS6Wpqw65kP4QOaMq16Vrf1H3+H6NdSrO5yB5O3+33r1pkTiJl7PeEsucHu2e2jt2z3Dnb/EL50OHQrMZYzXi+U8cpYjhd5WpOY4Esa49oD71y1aG9Ouvpk15G6lkEaLmPCTivhnEXAGB9RjMUY0BzJ+V8SF00QdoXGzDpKe1SjdQiQVIN1Fhtb5Irj3EgfzGr/SsP7QXX65PsnLkPEj8gq/rs/eCK6zw3/wAWro/60791q3RaTw2MZYuev86d+61bpPmrHP1OQkeKXzU109CmAnapoBnRFgPVP0jROyYFsQmmJSJPQIjUahRQSScYMQmtJLkDlWuiIpD9MfYVZdpKqXR1pfrz9RUqxYbqxQu7ykHcCjcs4bwqYk8U8Fu6h+bRef2ShhrSzAbFvhbUx+yFDjb+TLN+49KD/wB0q3aN5MMtmH5tFg/ZCge4wEWHUJjz5pMMEahXo0FtLcYvWk6VCysP90NP7oUdw0iqZCddB7XsuqA5n0pBYPnsO7fXQEekdU5xZc0G1qbgWnUOGsp3ZUnlAnRSVGagAKF7uVSwQ1CAZK808U7oV+L2HU6ZB5KFaoY6AvptH1tK77mHGaWF2FSq54Dw0w0mPevNWF0bzPPEy7xhoc62c5tCi4CR7FhJ5v6zi4jyIWtK4dvy2CcsWoI/yYU9zatcedvZcNQRoQrlnbstLCnb0x2WNgKOv3T7lpGPrYpmC3DmUcbv2t2ANYmPSVrGLVcRvyPwhiN3dgbCvWc8D0BOi2S7O/uWuXp31SMtVv6TWNMBafi0w4Lc8T2WmYr85dEw1og+1I8CnDu+9I/LO9Ujv70RkMDbz5pwtmut5RGn9I1e8SG8vMTrMfWV4TysC7PWCNnfELf/AJjV7mqSKjo/OP2qUXXGSmPBDHH9EpybV+Qf+qfsWEjD4f32eg+xNu/lHFOw4atJ17PX0TbkS4mVnDrFI7lIAlFzY1lJqAxDdVrmOVMQxPGrPLeFXBt691zOq1mQXW9BsB9UA6c2oa2dOZ0wQ0hZ67rMoWpqVHhjQZc46BoGpJ8gFVyBYCth9xmy4pn41jRbVpvcO021bPsGeXZcXkeNRyaqNjwrC7PB8It8MsKIo29uwMpsBmAPE9SdyTqTJV4DTVOhDZcu9XoBhMTzumEQFs6FHkhBGyUoohpEpECUkkDSJlVqlMRB1VsaqOo2Qg51xFyXhmb8p3uB4n7VltXAc2tR0qW1Rp5mVqfg9ju0D6jYla1wYzxi2IWt7w+znVpOzRgj/YVatPuXTAJZWpz817eVwHmRuF1m6otq03tcJmV554rWdxkbPGB8UsIc6jWsa7MPxBjRArWtRx5HOjc06kAHwrO8FZfQegHaJp3Qp3dvf2FDEbQzQuKbajDMyCkTBhagSUwEkDsqnqCanIHdFNcYCicSdVI/vKvXqFlIkQPNBq+c8yWmX8vXF9c1A1lJpcSTA0E/cvn7jeY8Qz7nS4zdiLyaJqPZhlMfMpTBqeTnePh7l2b4U+cK17Ussi4fcOpPxF5ZXqNPdoDWqf8Ad098LjNtatpUmtpsDKbWgMHg0aALtt6XHc1dMEKQlJzQDClmAYG3vhRu1AEEk9YX6HEzlExrKhJUzmkeuyiLSdYKEhnWE0lFzSmlpLgBMpKvoB1UbipFE7dDShcoXiTEqw5vmoi2SsUjP5Ezdf5NzpaXtpVNNtSrI5SRy1NIHoY9xX0QyVmi2zblOhilF7TUgNrNHzXRv7/tnwXzLqsbUpuoucWtdpzDdh6OHmDB9y9R/Bfz5UbWoYbiFUBlyfilVs6Mqc0A+k/USuOuOuivWY3Ug3TCCHlpEEaEJ43XJ1iOuD7Jy5BxKJbhdd3g5v7wXYK5/EuXIeJY/vPceTm/aELHVuGsHLNz/tTv3WrcyFpPDQzli6/2p37rVu6sYpAIxrCCGvMqCQgBqk2eqcIhAQAgdDolIHVNdqJlZDt02IdKTYjRwKKBO2Kq3GrqY/S+5Wt1XuR+Mox+cfsUofswKJxlSERTUREFR0YjM7+TJmJu8Lap+6VmA3kotb4NA+pYTNhIyZiEN5iaRbHrp96zj++5Sl7oXqMmCpHqN2yz6tHNqwVWrBwc+rauDHu1c12jHHxOmh8x9aLjCiL9P+q1hJGPuMTr0T+Ns7kePsx7QD3ha/imZL2lSIs8Mv67zsGUjP0ugfWtqe5VXtBJMqWI4ziuU85Z6uKjMwXAwjC3nkfb0389Ws3q17gYAPVo95Oy3TAsqYbl6wbbWVGIEF/VbU9oA6KsWAN3W4tVXN5WgBU60cp9FfqjRUK4hgKqMReGfqWvX+xWwXZn6lr1+dCrGbWs4iQQtNxX5y2/ENnLUMU7rltK1w/Kk+aR7vvSiXe9Lp71pGXymP8At9gf/wCkLf8A5jV7r9mHPJ8TK8MZMbz8RcCb/wDdCh/zGr3Dzua4hrtjCxRe5QorjS2qRvymPoUyhufyd/6rvsWBicO7rfJv3JlwdYTsOZLWtnZu/uUd0IqGNumsqV0xhWfsjTaC2U12x1UlASRP0KDVs6U3X1taYEHQ3E7qlYP1g+zeSaoH/hsqei6RTYynRaymxrGNADWtEBo8Aub3Bfc8acsWbgHUqbL29cPFzKbKbfo9u5dL+YVnUAmpJKSYXAHdRudATyQCsJj2PYZgOC3OLYxe0bKytqZqVq9Z0NY0dT/AalVEuK41h2C4XXxHFL2jZ2lvTdVrV67g1lNgElxJ2CdhOM4bjmD2uLYRfUL6xu6Yq0Lm3eHsqNOoIIXkXEsfzP8ACVzx+CsNqXmBZAw+qHVqzxyPuHzIJBnnqwOyzVtPd2pAXqLLmH4Tl7LlnguCWYtMPs6fs6NBnM7lHiTuSTJJOpJJK1dPQy2afNGTKx4vqXNHMfeD/BWKNy2oYaAR4ys4FlB2qXN6IIKtZvVc54k5etsy5OxPALsfisQt32pcDBaXCA6ekGD7l0qsOxt1WoZq0w+u8fNbOiDUvg+4/c5l+DnglxiJjELNrrO6aJ0q03Fjx9I+tdHIBK5B8Hlxt6PELBoDaVrmW5qUgBHZqNp1NOm7iuwKwNTZ80TuT4oLYBOqB2RI1QRMmnV0nqsVjlwbXC6lYRDATJWWhatner7PL9YzpG0pIt7PAOdsSfmbj5mDEKlR5p2Rbh1Cdde+8j+3VWH28UmlwLQ0huy1/KbhiOMYliNVznOucVuqzyZ1AcGj02K2+tQEtl51gPkz11geMe5fq09n5tbDez6sGh0hNNEuI2+jdZFzWGo8k9oa67ujxPXqonUjMy4EbEQF0RlMl5IxjPmbqeAYKwe15PbVar/k7ekDBqPPQSQB1JIAXpbC/gvcPbbC2U8WvMdxO85e3csri2ZPi2mGmB5OJKg+C/ZWlHh1jOIM5Pb3GItpViB2uSnSa5jZHSXvPvXe7LDbm+eRQbyUwYL3mR6D0X5tWq5ddOmYzXkfib8HD+T2BXWP5Lur2+trdhqV8Pu4dWY0CXOpvaBzgDdpbPgSdF573HMDuNwvoDmTjJwjyzftsKt5eZjrf5V2EtbVpU9Gkdsva1083zXOgggwVy61tfgnZuxL8GPy1i+V6taG07+tWfTphxcAB2atRjd55ntDQAZIX19vkvMLt/i/gavL37f27vn6uZcJNfk/Fmfm8mcpjQEo17O9o21K5q2dzToVZ9lWfSc1lSN+VxEO90r0vnb4LOI5dp0M25AxAZswNnJd/EXEOuKtLRw5HMBZWa4D5oBM6AqPjjx2yXnjhM3K2AWFzVvLipRc9t3bmkMM5Hh55ZEOeYLOzoGudr0Pzbr64n1l7v2SesucvMRBnVMhT1AJMKFX4JbhE4CVt/CfFqmF50urNjyGv5bqmGnXXsn91ak7vK9lCq2hxFw6odDUa+l9BaR9pWNca0V9NsKvfwjg1nff5+gypPiS0T9crIBatw9u3XfCzBKjpJbRcyT4By2gdxfnrvDawmk5ck4kt5sDvI8j9a61Wj2Lp8FyniL/AIDvpjuGEV0zheZyzdg/97d+61budFonCcuORn3DhpUuXFpneA0H6wVvczurHO0hqlGslLYo7lVIB0CEiJROgQ6DRZ7qa7vIgS0JyR2VkCIA2TQSSnacqaB2ioC6RsqtYkup+TtVafPRVK3yrG+JKlWLDvk1BvKleIpqAblRti8xt58vVaf59Sm36ajQsu4fjHLF44OawoM/Ou6A/wCK1ZN2j3SpaGOUDiVM4hQOIWc4qxG/VQOGilf6qB581c5TKJxAUJM6KR6iK0IagCrvgNU9Qqs89n3qwV6rhMFUK7iaYAVyqdZVCqYHjIVGJup19y1++7pWw3ZBH0LXr7Y+9WMtYxAaFadip+oLcMR2ctNxTUnyWpGWA2JQ6e9A7oN295WsjYcjCeJWAj/7oUP+YF7f5ByfWvEWQWl/FLL7B1v6P7wXtxtSWxG3is25F5RXP5LU/Ud9ilOirXxP4Pr/ANG790rAxuG80gT82fqUFwIqlWLCCJJgcu/uUFyAH7rLoquG6ntRJnpsoNOeJU9r3i33DzQalSJZx7wIuiH4diFMHz5rZ0fQCulnQQua429uFcRcuYhWgcuIG0L+nLWovZ+8Ka6Xo5gOylKYkjCBMKNIqnVcH498Ks6cUhhVnlrHKdG1oVQbnDrkllB0mPblzQSXMB0aQdJjXfvFTukrUeJmdqfDThrdZhbRpV757229nQqh3JVrukjmLR3Wta98SJ5YkEgrvwvDbnE72nY2pnVq6SfN+biN/Tsberc19o0TAeGnCLgdlKld5ixCyq4g9p/nuLUzWdVqAtDjRtQSYBcJ5QXAEEujVQVvhPcP38go2mb7ZjfmUbW0gjw1qH6oXlvFcVxjM+ZK+K4rdV8QxO9q81So4S6o46AADYbANAgAAAAABbXc8F+KNpgTsXr5Ovm2rWe0cA5jqgG+tIO5x/ur+pcN4P5dwejTOP3c6772SfKZ63+dI8Ru8/4ziNVvDaPyz4W/fHb+da9HUc74TnzAa19h9pgmdbakypVuMHFA2mLWlHsGKdNznis5ofDnMdTaXCGEkhqzfDTCMsYZgN87KGJ4ldWT759WtZYlWfUr4fV5WsdQIqdtsFmrXknUmSDK8P21zc2V7RvLSvVt7ii8VKVak4sfTe0yHNcNQQQCCF6Hy5nvGcby67izhtC3/lFl7ktcz2ltReDjFk7lFO4IaORtRgbUnwDC4lrA1h+bzzwhp4bT59m9LcZ7Yt7S46Yt6ZmMWzOZcz9nLOf6t3V5dc6+3v72euZ3x16Zx7X0owyJCcq9rd2l/Y22JWFZta0u6Ta9F7dnNcAQR7iCp9Qv5zq03TbNXd7GWapmIq7h7OPNahmkgYTdE/mlbXcOhh9Vo2cbynQw+q6qQ2mGlzyTGg1P2KNSNG+D6w1MX4m3fMOQ5kfTaZ35aFMELsjhpK5R8Gy3c7gO/MtWny1cwYrd4oeb5zX1C1p/3WNXVebSCfpWoU09U1O0jdCFpAOyadz6pxCB3QNnUhaln1hfli4aPzVtvisHmi2dc4Bc06YBJZ1CM182OH7n0m1KbmjnZd3LTOnM4VdRr011W/3A5mMcKbQ1jS0EHU7mT0n08I6rRbOgcE4m5qy9cGDa4tVe1h3LKon6NFvrHe1t21Hz7MmA2QY0MGen0/Yv1bfVxvdjSxjSKhHMXGADt1j6gq1Qk1DyhsTDg0EwPeN5jXzCyFWm+XsFNrnAakHURrBHVU6h7YaRLYJIAOp8pC6Mu1/BhxrFxxMqZUs6D7nDMTpe3uunxc0mnlqg/wBbkI68zfDXO/CA4pXuNZlu8gYLWFvgOGVvY3ApczTeV2d7nkDsseCA3UFzeeXdnlpfBsD8LydxRzXYvbSxTDMGi0rwH+zPJXqEgEEEc1KnoRHZXG17bwPyva397Xxe5M+TEnzvW36en/EeZ8T8br29GnY0dPN3+Xt/lsmVcgZxzsav8l8BuL9lE8tSqC2nTad4L3kNnymUs1ZBzhkl9IZowK4w9tYkU6ji2pTeR0D2EtnymV2vhTN58FXM+F5kuP5PZefWcWY808zi4uYC32Q7ThIDdD2uYtGyHF1zrT4L+VMLy9X/AA/l1lVhdjznQ7nb7QNZ7M6tElw1PZ5eU6r0/wD13iP6/wDpsafL5/J2vtnPmz5c/wD4Yy+J/wBM2v6X8bN83l83p74x5cZx/wDl2c+4N8VsQ4d5qpWlzce0y5fVmtvrepzFtGSGm4YACQ5o3AB5wI3DS3KfC44U2uCYjQ4j4HaNo0L6t7HFKdMcrRXIJZVDf0wHB2wkA7uK48vU91TqZp//ABdl07FnivUoYRXNNxaG8rbWs72Q0HRtJo8TGsklfB8dcs29vycdomLb5dXx6Zl/Sy/T2fU8Mcbrvm4bV1kmZ8OvX95+rwk5wk+qjBCJMk+qbC/n9j1oOiVYy43nz5hDaYl4qVTHgOwqdU8tMlZvhtY1cW4pMo0qReaNBtBsf5yo7/q1c9bWmPobw3out+F2CUXnU25qH+s4kfVC29vdWPwqxbhuD2uHAgi2osoyOvK0D7leBIC/PXeG1vkXLm+bcN/DNRmENrexdd1W0BULZ5S4xMdd10eufxJWjYiYzXhn+20v3woWuq4Fg9rgOX7XCLOTSt2Boc7d53Lj5kklZJ2iaTDtEQeYSVYx6kNTqilGqMKgGSUCIEhOOya0yoGhxnVPS5QElQkjsiBKaTuFMhSqlb8upe/7laGqrV9byn5A/as4Imq6MAVdvVT1T2WqAblRuMdjBMWTT1vaH/MCyFQkuJKxmMR8Zwxs731L7SfuWS8R5qVswnRQuU5b2VA/RZwI37Ks9TPKhctRlCdyo3d1SHcqJ50VFeqVXfspn7qF+ysFStssdcGGgrIVtAsdc6s9yqVirlwOnosBemAs7c6A+5YC9d2VqI1rEj2Xei03Ezq4LbsSd2StOxJ0uctJawR3TQdPeU5N2J9URtPDdvtOLeXQP+/Uz+0va4ZDiR1Xi7haz2nGHLrJ1N8z7CV7UDgNB0UotHdV7z/B9x/Ru+wqydlVvjy4bcH/AETvsWBjrDVhb0LfuVe4PaAPTwVqwDYI3gaeqrXPfIUw6RWcJ2TqLy1wcSZCae+ioZa7xCwe+xzKF1QwuoKOICmKllWPzLljg+iT5c7WraMlZnts55BwvMtvT9ibyg19W3ce1Qq7VKTvNrw5p9FDcs9vYvokb7R1XNsrYndcOeN1zlPEiBlzN1d95hFYmBbYjBdcWx8BVAFVn6QqDqhXbT3Ew7pw3QOiz2rSJ2tWmDpLgvK3wrsQvKnEnBMJfWmzt8LFzTp8oHLUqVXte6YkyKVPQmBy6bmfU1d4Y9lQ7NcCV55+FPk24ubfDM+2jatRluwYbesAJFNhc59KpAboOZ72ucXRLqYAkler8Gbu3t800fieuZPnZ/J9cPP+I9GvVweqaPTH2y4vwkxXB8E41ZexTHn06dhRuDz1KndpuLHNY8+Aa4tM9IlenMFytmel8K3EM61MRt6mXb+09na1G3bXC4Hs2xTawGeyWudMRpM6leOcNq2VDGbSviVo67sqdZj7i2bUNM1qYcC5gcNWkiRPSV1zLnELhRw/uq2P5MyxmK7x91J1Oh+Ga9I0LbmEEtNPU+8SRIkSv6F4h5dvb+u7nDy3Vq0XRjEsxbnvdU8t+OL0+LyfKeM29rTNO7ZJNU1d7L2x2xc/Lo0vizYWeG8bczWdgxrKDb57msZs0u7RA8ACSIWwfB7uKo472GFEtdZ4pa3VleUXNDhWomg+oWGRoOamw6QdI2JXN8SxG8xfGbvFcQrGtd3dZ1etUPznuJJP0ldS4IWVLAbjGeLWLNrMwzLVs4UeVrgLm7rNNNlIHkIIh8O1HKX0yezK+hzPR+DynXtblzq8nlnx1WYmPj5sPy8Fq/E4/TuaOk82flJc39HfeBuJ1MS+D/gj6xJfbVatuCejW1Hco9zS0e5dHc4Bh11haPwswytgvBXAba6p+yurrnvqlOI5favdUAjpAe0e5bjVf2PQL+I80ujVxe7q0dvNf3r+lcDLNjRNXfE/ZVuawFEkug+a4Hx6xe8rZQOA4M4nGMcr08GsmNME1Kx5Sfc3nJ9F2HHcRZa2bnO5Z5T16rknDbCanETjdd8RbtznZeyyKuHYQ3dtzeu7Ne4B2im38WPFznfmr8GH647FgWBWWU8kYTlXDPyTC7OlaUjHeDGhs+piferJOqlqvD3EyoZ7S0h0GJCQBTZSG6QOO6ad0U09VoBxgKndU/b0HsJ1IVw6iFE9iHo+f3wi8ruyh8ISzzKAW4fjtH4rWqR2W3DO6fe3k+hyhwG+F1aU+01rqbdo0adZHmZkz4nrsvU3HrhbbcS+GV/g7A2jehvtrGv/AJu4bJZJ6NJPKfJxPReIMqYvc29d9vf03W15bPNrd0au9Ko0xOm2o+kLvt1x1Rv1dtNxDy3tcxIHJBAIkR4aeXRUHhjmEteGjaZJJ3J13J/gsgWMfbPd7E8rjzcwOo2keBnRUbim4skOG0taDAPn5adPJd3N2/4LV1YX2Yc15AxKpUo0cxYOaYdTcA8Bgc0tbIIDuWs8jQiGbLm2YsBxHK+a8Qy9i1PkvLGs6jUgODXQdHt5gCWuEOaYEgg9Vr+D5hxDKub8OzFgdUsu8PrNrW73tieUwWug6tIlpE7GOq9U4rl/KHwlMq0s3ZKu7PCc30Gsp4haXLiA4bctXlaSYg8lVoMgcp2HJ6jwpzvRy7f1be/cbevHX2s9flf8Phc95bq4za069qfn0/rHPsl8U8t23CC84aZ6wfEbrCKtQ1KVzhb2CtTl4fEPIGjhIM9YIQzvxSy7e8I7DhrkfB8QtMHt6gq1LnE3sNaoeZz4hhI1c4uJnyAAWhZoyZmjJeJNscz4JdYdVf8AJuqAOp1YDSeSo0lr45mzykwTBgqrgOXcdzRjLMJy9hV1iN4+D7K3YXcoLg3mcdmNBc2XOIAnUhf0TTy3gLq/rJq/Lnz/AOr8vm7ebvjP6PI3jOKk/p7OuPL2/Nj291G2tri8vaNnZ29W4uKz206VGkwvfUe4wGtaNSSSAAF6m4sUKPCj4ENfKtW6FW6q27MNB59H169Q1K3I6GksANUjSYaAdZS4XcEsP4eU6mfOJV1h7bqyY24oUX1Qbew0BNSq8w11Vp0ABLWkcwLiWlvm34QvGGnxSznQtMENZuXMJDqVkahdzXLyRzV3A6iYETqG+BJA8F4v57tcfr08Nw1zo03Nvpb8PlP3en5ByzXwsu9vTGq9Mesn8+2HG3TKYXEdU4mFDUqBo5jsF46vSGVqtNrC6q4MptBc9x6NAk/YvQvwS8nOxDMBzTeUC1tJxvNRABOlIeexP9Vee8Jwa+zdmuyyxh9OpUrXbwajabSSylPXxkx/Yr6ScN8l2uR8iWmCUKbW1A0PrkDvPiN+sAAL8+rU66I3GnMbypAmgEABIrnXWBW1pOWi4seXNeGf7XSP7YW9VPkXei0PFv8AGrDf9rpfvtRK7QAXSSBoiNkjA0TpkaKxzz1NJMpw3TSDOxRbvHglqQSmgQihKkaFEhCfNDdXIBnoUh5ouHVIEgK4TAxBVSpJv2gxAb96tl0iVSqH++Rj8wfaVmrE9bZqgG5U1XZqhHeKy6RicXP98sIaet6z6muKyzgOcwsLjP8AhzBJ6XkgeMUnrNnqsrUbu6oKnVTv6qCp1SIrO8VC5THQqF5C0IjuVC9SkiVE8hBWfuq1QqxUOqrvQVKxJCoXHyY9Fer7x5LHViOUei0lYu52PuWvXndd5LYLrun3LX7zqrEaviWxWmYloXLc8SIAMnxWl4n3nLaVhh0TRufVIbpo6+pRG68JgDxoy6PnfHAR/uuP3L2gKbj2j1XjTg+3n415eb4XJd9FJ69oNc0UwCdQpRLKq4if71XH9G77FZVbEP8ABdx/Ru+xYwsULLuETBgxCrXB7eqtWcaztBVWue1PX7kdIrE6ygXTsUnazKaDuFlFijVDXiYPktcz9krDM75OuMIxI1abXuZVo3Ns7lrWtZh5qVem75tRjgCD5LOtcGujqrdF7A1zXglpiUGlcM8/4he3bshZ6eyhnLD6HtDVDOSli1uDyi7oePg9m7HSDpBXTOeRuucZ84fYZm/DaBF1eYbidm818PxawfyXNjXiBUpnw0hzT2XCWkLCZe4qYllfErHJ3GFlvhOJ1iKFhmJhDMNxhw0EOP5PWPWk+JPdJEBLB16q0PpkLE4phuHY7gN3g+MYa3ErepRdSq2b3kCvTkEcuoAeOUFrtC0jQtMkZVtRrgIO6guKAqQ5pLXjUOGhCu1uatvXNWm4suWNzbm5punU8e5w4EZjwytfYlkxlbMeDUbl9Hko03C9tiC0BlagWhxd2wQWAhzQKkNa4Lky+gWKYdY4pLsToXVG7FM0mYjhtw+1uGtJBLedjmu5ZAMTBgaKhc4ZmKpXL7XixjFuyZ9nVw2ycWjwn2AX9I5f4616duaeIkt97bp++NOrP20/J47i/DGm6vNt2yfCS/vZj715Ly5wjzLjGAvzPjRpZayzRYK1bFsUBYDTPIZpUh26pcHgsgBrz2Q6SAuv5ZyhhWfr/CsNwHCq9hwxy9WdXbc3JLamPXWjXVqjTAcOzAJbIbzNHLPJT3kcN8q3OLU8UzVi2PZ0uqdV9alTxauXUKLnkF3JRAaxrTA7MFug00C3A1HvpU2Op0qNrTADKLBysaBoBC+bzbxbr4if9u/m64x0mnPTM9bqx63EmemnPV+zgOQ6dr/V29fW3/E+HX41bfWdcXRrQWsjlY3wCx+J4hSt6L3moAQOqqYrmC0w6i5xqtBa2YnSFy++vs1cRMQdhGT6TrSwki6x2uPxNtrBFIEfjqsTAHZaYLj80+G7vURQzHe49xDzo7IGVK1Wi4ta/FsVpaNwy3d4Hb2zwCGN3GrjoF2fB8HwnLGUrDLOXrRllhWH0W0LagzZrQOp6k6kk6kkk7qtlbK2XskZcZgmXrZ1KlzGrXr1XGpWuqru9VqvOrnnx9wgCFkqh3AWpAx3dTI1ThqnR5JImDIRmCiE0jVaU6Uw9UZSlA2Y1QPa0SJBCDe8ggr0KdWmWPaC0giF47+EjwXxGxzBX4n5Jwr255C7HMOos5jWpga3LANyGjtgeAduDPstwk7KtcW7KzOV7ZjY+C1KzZl82Mv5nsqtlTHtG1KFTssrB3aB/NOneH3+9bG80HEewfy84k+zHdHQ+/f3+a6hxl+C3duv7jN3Cehb0LurNS9wF7g2jcmSS+kTox5/NkCdQRqD5zsscubLE6uG3NC5sMQt3llbDr9ppVqb+rQHQT181306nK6cNuuCx9UBrQ3tdToBpAA+opuGYxi+Wsbp4vgGK3GH39Ik07i1qmm5onYxuD4bHqsXQxi3qvHMx7Ht0LTGn8FPUuKQFQ04BMuA2AJ6DyXTMvRzsd9wH4YnEPC7QW2PYNg+NFogXEG2qO8SQ2W/Q0LIX3w2M0vtntw7I+F29XZr7i6fWaPMtaGH6wvNNWtSLQ2m2OUaEKk+qwjQDm8fJY/D057GbO7cM/cVs+cSrsPzTjlSrasPNSsKA9lb0z4imNCf0nSfNaM50CE51djTJIVGpdfjHMpMc8jrELWZDumqvAbO2qpms+rcUqFvSdcXVY8lva0+9Wd9wHU9FYwLB8Zzdmqll7LGGXGO4rVMNoW4JZS/SqPGjQF7U4I/Bsw/h89uZM4VaOMZne0atE0LUadlgO8fRvvpHLVr9nTRpR/Bz4G/3P8AL/8AKbMlFlXMd+favcR8iOgHgBOgXoNjeUBNidyT5lTDZfmz1dpMHA6IJx7oTUU2p8k70Wh4vpmnDf8Aa6Z/bat9frTI8loOP9jMVi4f94p/vtWkrtJEuMIt0Rb3nTvKJ3Vjngg7dN2cT4ooNEAKKQMIJR5J0eS0ybII0MohBODhKLgZhMcZRc6TogplSgxCpv8A8KEfoD71fJELHu/wq/yACzjos61Yq7NUI3Kmq7NUI3KjbC4qebM2CN/07z9FJ38VmXP1Kw+IdrN+Ct/p3E9RFMfxWZLdeqy0jJ0UL1ZLdOqgqCNE9RVcNVWfsrbu8qzlplAd1C9THdQvQVqnzlA9WKirvVgp3Bh/uWNrbD0WRuflPcsdW2HoqlYq52PuWAveqz9z19y1+96qxGq4oN1p2Ja8wW5Yn19603Eu85bwlYblTQD9akTf4ojfOC4/9eGAA/52qf8AgVF7FiSY8V5A4IM5+OeCdQPbn/gVF7EbGpUokVXEtMIuf6N32K3ylVMT0we5n/Nu+xZtFK1HZMb8v3KrV1JPmrVns4+IhVKp7ZWMuys+J1GnqhpGgTniXaphaAjIhx5YO2+qc19QPkO5R4GEwDswnAQFZcidryeVvTQaFUMcwLA8y4RWwnGsOtr6zrdmrbXFIVKdQfpNII96szA7J8k4GArVlcmteH3ETh/jTrnhznN2IYCWmMr5me+4oUIGgtrkTVoiYAa/nbG89MlbcbbnBnPo8SMk47lN7HBjrp1E31k+ZgtuKAcI0+cBE6ro7ajmu7Ph0TuyQfPfos4SMHhvEbKeO2VO7wfGbDEaFSeR9rXbUkjcaag+RhXH5gw3fkdPk1PfhGE1KnPUwuxedwXW7HGfUhSOwvDTvYW4P9GAs2Llg8QzzgWHtArXdCk8mGtqVGtLj4ATJPkFg6mOZtzG51PLmXrpls7QXt/NpR93OOd39VhC3unbW1u4OoW1CmQdC2m0H6gpXVCQObdEaNZcOW3OIDEM44pUxYgdjD7cGjaN83681U+pDf0eq3yn7OjQp0KFKnSo02hrKdMQGjwA6BQl7iIJSBMLUD3GTKYeqUlArQCSSSBTBQJkpFBShyYe8nSANNUNTrCobAlGB0R15keUoAmloITxskTpogrVKYMggbQud8Q+DuQ+JWHm3zXgVG6qhpbSvaZ9ldUNNCyq3XTwMt8QV0uJOqjdTkq5Sx4jzJ8ETO+B1HVMlZssscstfZ2OON9lVA6AVW6THXsj7FyjGuHnFvLVR1PGeGOZqZbM1LCl8epeodS5hHvX0wNJpEHVN+Lt6aeY0Vm5Z2Zuh8sS/GWPdTrYNj9J7dHNqYXWaQfA9lSUrDMd9UFK0yxma8d0bb4TWdP7K+pXxZhEa/SVI2kWjs6eis3dSXRO75x5e4HcZczVGusuHt5YUHHW4x6q2zaB+pPP9AXY8q/Awr3FzSueImc3VqIIc7DMFp+zYf0XVXDmj0APmvXHs/JSNbCl12k0NfyfkPKOQ8GGF5QwCywm2iHCgzt1PN7z2nH1K2MNaAABCQ0Ce0rOW5MG8oRTp5W6pseSypJIgTKdCsDHbH0WgZjIGOWZ/wBYZ++1dAdAB9FzrNXZxuzP+nZ++1UdvntFEbIAfjHSnEiEzlzIQmkGd0idNEGnRaCPVOEfOSSQLTqmu02ROqQ0ClDG76p8Iu1SGySAFUonFKnu+xXTsqTTOJVPUD6lNXZdKet3gFFoCpaur1EeqxluMNekDO2DyR8lcwJ37LP+qzsarU8wYBhmZMxWNDEm13NtKT7qk6hXqUHsfzNaHB7HAiAT1WQoYMbak2lTxnFi0dKlz7Q+8uaT9ai4Zt8cu6q1GnfVQG0d0xC7HvaftagbeuHx8eqn9ZjT9kJlQe0zoq72wpX0rsfJ3VM+PNSP8VXqNxAa/wA1ePDmc0/YVqJIjc1QuanPr3LJ9pYVSB1pva76pBULr+1BiqK1E/6Sk4fXCKY9nkqz2xurftberPs69J/k10qGpTJJVjFY24A5/csdcCGj0WWuKRLpEeCxtyxwZrCqMFdbH3LXr0mVsV20+XRa9fAwdlqDVsSOkLT8RHeK3DExAK07ET3lpisOl/FJAEcxRXSOBInjphWn+SuD/wAF/wDFevGyvI3Aef7t+HOHzbe4P/DI+9eu2g8gJ3UonVPFdMGuf6M/YrZOqo4qZwi4H6CxRWtdGOJPT7lUqiTJgHwV20aPZuOuogwqNUnnMmfdELLpETh5qFx101Urz4KMNAMdUi0mgg6oywyCdvOEuaHJOIkEkSfrWkKAymYM8xkSkDImEhAG4aDrsh1g6g+CAnvQdCNhp4pwcXdD4apOa4alhGoIJ3Tg3TxQNn3/AHImY+9SCmTTnr0TSx4EDUncrPdcGAHqUiJT+QtEkg+X0IHvBaSmEa7pDoid9dkeygagTBRJCREoGpJ0BAjXRAECE6EiNj4IGwiNkkRugaN0UCADogSUDuu6a4a6FIHRCIMoHQgQj85LeFKGwlCdHahENJUMmAGU6EoIcjBQpqSdEpcq0BCLRCMeKQQJ2qMShCI6IkECCikgTARTX9fRc6zZ/hay/wBoYf2guhuMz6LnubNMSoO8Krf3gsjtrj29EQehS05iidluOYR4JAaotSOmqoR0SSmUQJEoANkkkhqVMBJIwimQ1UGf4UqD9IfYFfLmgHVUKJD757xs7UaKamonqmHnRRE+Skq9/wBVCTqVixqMU105ueN+WxPumoP4LIk6rGUDzZvvP0bOmPpqO/gsko0MqNzjzlPUTiOYphLk0mFA92u6keVXc5TqZNqHRV3mNlI8iAoahC2ipWpUavylCm71aCqbranTdNCpXo691tQlv0GVce7VVqroSCrVq3YB/G0XmeyHt5frH8FRq3bYi5t6lM/nN/GN+rX6larO+0qhWfAJ8k6ijXNCu1xo1mPI3a3cLXb5hg6LNX3s6zOWrTD+oOxHoRssBeOrsY40q4dGzawJ+sa/atyphrGKtIB8pWlYiTzO0W74lWpOYTWYaLjvzGWx6/xWmYqwtkkadFtnDCpo296cmjb3ojqfwfqYqca7ed22Nw/9wf8AmXrJr+i8rfBzaHcZKzo1ZhVcz/4lEfevVTWiVmic7rH4rP4Kr+YH2hZE7Khiv+CK3oPtCyK9qJpPHl/FUakl5j6Sr1sYbUPNEA6Qqb4nTZZdFd0h0dE07ovIJ018fJDWFoAzI0meiUbNA67fcnQebzRgmPFAmiXakAbGfsUlNjSZIO+haJUjKIAc+rUYABLpIhqxGN5sw3A30LYufWvLh/JbW1Cmale5d4MYNSB1do0DchMjMGiwNJcOVpO5EE+7x/gFTxLHcFwezNziV/bWlDbnrPFME+AJO6w1nhObsav3XGPV2YNh7SDSw+0e2pXqmZJrVSIA6clP3vOyydLJWXKePPxv8E2tTEXCPjVan7R4ERDS6eUekLF1LFRmecCrUmiypXN23fmoW73iPUBRXWf8MsaQqV8Dx4U9y9mGV6gHrytMLbG20CGkNHQARCjdameafeplXP7LjPwuv8TFjUzZh9ndTy/Fb13xapM7BtTlK3em+0uabKtvVbUpvHZcwzI8ZG48wqmL5ZwnG7U22M4dZ4hQIg07ug2sCPRwK5xfcEMGw99W8yNiuK5QvDq04VcE25P6dvUljhoNBy+q15ksdSNKAWxqdtOiiLSDqFy6hnnO+Q8L5eJGGtxbDaBipmDArdzvZs6Or2oBexuurmlwHXTbpeE4xhGY8EtcWwfELa+s7lgqULm1qCoyoPEEfZuEyYSGJSUz2RoRsoy2HEFaQyUCDMp4agSJhABtukdkEuohAkdPNNJMpTp1QFCEpRQNiEk/TzQ8wECjyTgwkSABHiq9/iNhhdm66v7qlQpNaXF1RwGgEnfwAJnoAVpTcSzjn3DmVcrH8BYRXdzNxW9oF1WtRnvW9B0d4d2pU0iHBrgQVLRuGKYzhGBYa/EMYxK2sbVner3NQU2ekkxK1u24mYJijBUy9hOOYxRMctzaWLxRd6VHhrT7id1kcM4b5ctL1l7eWj8Yv2O5m32LP+M1gfEFw5W+jWtHktuba02xLTI0EmYWctNHdmnMBcTSyRdgTH428osP0AlRfywx2nUivkXEC3q6hc0qke7mB+pb+KDT81J1rTcQTT2Uyy53W4o5Zw8NGYLbEsEDjyirf2r6dImdhUjl+tbZZYlh2J0W1sPvaNwxwkGm4HRW7rC7avSfTfRD2vEOaRII8wdCtDxbhdhci5wB9xgN2wEMq4a72bZ/Spd0j3D1VyN6c0Ad7VNHquWMzlmzIbGtz5b0rzCA7kGN2jHBjTsPbN1NKZiSYnquk4biVji1ky8w64ZVo1AHNIM6H7fValFopDvJxMHYpo3Coemu7qckggIOq0DN4/ntI7RUafrXQz1XPM4/lDT4PH2qYHbCO2dUQi2DUdKJ3Wo5gkNUJ12KKUKI2TTM6JySnoED5ojdNAAKcN1aCmuOiJ3TfnJIK9b8bWbSOjY5nfSk1gFaR0CIPNfvP5rQPfv94Th8sfRYWI6h7TUw7FPrd9qiPVSxuMRZdrNmJHwt6Df2nlZKfNYvDf8AGTGD4Nt2g+55+9ZPxUaA9VEdyVIRIUR8EZRv6qu5TvUDlIGO2VepupnkgKtUJSQVn7qrW6qy9Vai2Kdb+Kx1z3D6LI1v4rHV+6fRXAxVc6a+BWvXzuy9Z27JB031Wu3zjyvW0y1zEnuEOBggaFadiT2jmaOxJmBt9C23EiS0ekLTcV+UnyVjFY9p0QA39UG7BAdfUqjsfwb2c3FnEHR3cIqfXWo/wXqhhHKF5d+DS2eKGLO6DCiPprU/4L0+Gy7TZBMToqWJmcLqj0H1hXVUxQRhj/Vv7wXMVrchrKh/R3CpPdL+6R5lXbPSm8mYDeiqVy3eDI0KOkis9oIkIAOIiB70XGBpKDSHOU7B5aS4k9VLRDGul5LW7kkbDyQayf8Aqsbil3cVL+hguFlnx+uxzw6oCWUWCAXuA1IBI0kSYE7xMjH43jGKX2JnLuWqFKtfhntKlaqSbezYdnVo3cdeWmO07xA1Wby/lTDcA57lntLzFKzQLrErk81eufXZrZ2Y2GjoFfwfBrTBMMZZ2oe8zz1a1Qy+tUPeqPPVxP8AAaABZJrJUtEZbI2R9n5KQtIMILnjqsM5YQ5AnlBbRE5gPRRvog6hoVlAxCmBiLqy9seaACOpC49mTIOPZOxz+VvC2rSsLk1DVxHAnw2xxYakkjahW8KrdzAfIld0ewOaQRosfd2zatFzXMmRsVZ0Gq5A4gYJxGwB15h1K4ssRtnmhf4XeUzTuLOqO8yow6gz12IgiQQtlexwdLoC4fxLyxjOVcyM4sZEZV/DWGM/n+G0z2MXsx3qTm/51gksdvpymQRHYMp5owbPuQsNzfgFZtawxCi2sx2xBI1aR0IOhHQhalF2G+ziO1vMphGsqR3eTHbaH3LQbCEGdYhHmKROiBpImDv6IHqnEeKUBABukEYCQ12QOaJVHG8awzLmBXGL4tdU7e2t28zi46nyHmr5e2nQdUdoGhaHlaxrcSc3tzrilu05bwuu9mBUKhkXtVp5XXxH5oIe2lOveqdWRnULOA5WxLN183M+d7bkt3gOssDq6ii0681duxfEdgyG7mXd3o7LdgERCsNpgN2R5R4LIjawAIddgpDsmR5KVcgPRFDrCKiFA8AoalKQpkkGHxDDqN3bOp1aTKgILS1wkEEagjquMYxljGeG2KV8w5Kp16+DMb7S8wCiCfYxJdVtQPLekBruzXQ98ewEarG3ts2pQLXASeo6LWRrOUc5YRnDA6N7htzTfzNB7LgeYeIWxcoGoXnzOuH3vCzPTc14KSzAsRuR8coMEC0uXHSq3/R1Do4dHkH52nactZktczYBTvqD2c8AVGNMwfH+3grBmQ6UZQAHLKaNQJ3jWFchGTK55nMgVhqN/vXRnCAY8FzTPJipI6KxK7kQQ/ZOHREa69Dqmu0GirB0aIIgy1BWBJJJKhIbIoiOqAA+Sa/YQiCSNEDqIJA9UEFATWrH9MD6lJH453oEy11dXcDINUp/+Xd6ALmsRVu80qM6qStsPJRqV0lYbDAfw5jTz/naLfop/wDVZE98qhhJNS9xh3+ugfRRprIcsOKimnZRO7xUrtFE7vFGUNQ6woHFTVO+oHIIahVZ5VmoqtTdWUQPCqVdAVaeSq1XWmSrBRq69eqx1x3Vka3VY65EMlaGHuu99K12+7r1sN0e19K16+7rvNWMtYxF3YPvWm4kZe5bfiJMELTsQP41y2zVFuwRG3vQb3Ug7T3lB2z4NDZ4h427ww1o/wCKP4L0+2I2XmT4MMPzzmB3hYUh9NQ/wXpw6FSh6o4pH4NqT4t/eCvEwFjsVdOGvH6Tf3gsCK2/JqhmDA1VWuQ5p6nZWrcAUXDpoqtYRUIAOuogeamXSKpaY09EaY1giEjrpO6kps6nYKLEd7d0cNsal5WqtZTotLi5wkN8THX06o5awl9tQrYte0XNxDEOV9UVNX0aYH4ukT+iCSY+c5x6qjchmI5rssILeYU3fG6regbTI5Q71eWx+o5blEb9VKqKE9sBF2yYs9wnEcyYYndOO6icY1VBmDulKrVq4Ywuc6ANyeioYTmDCscw6liGD4jbX9nVJDLi2qCox0GDDhoYIKMsylHkmB0hO5pQIjyUNRognZTqOoCQUGCxCg0guMmFw7h7ih4YfCQxDhrVpeyy1m0VcWwUDRlvdtP84oN8AZDwP0ivQNdjSwgjeV53+EfZ1MOyNbZ1sWH8IZWxGhjdu9o7XKx3JWZ+q6m8z5tag9CXFL2ZGhVaNNlKy9t8Twe0xOzeHW9zRZWpP6FrgHD6iEzpK3BHsN49yG58k47bgeXimgyFQvnJHdKPFByBbpzQ3mEmAmgSUnOayg525alSXLQuIdS/x6vhXDjBsQfY3WY6j6N1c0wOe2sabQ66e09HOYRRa75rqwPRdXw/D7PC8KtcNw+3Zb2lrSbRo0WCAxjRDQPQAD3Ll3DOk/M3FzOWd7h73UcOqMyxh7STyhlICvcVAPF1WqGT/oQuvcsLFUyPJNdCcTqo3FQAkQmJPdDVA6tynUoJ06AqouGz3iVKKrdNSglgI6eaZzj+xRkRuEAfqNFXePJWFHUhSDTM5ZfwzH8s32EYtbfGLG6ovo3FLYupuEOAI1B6gjYgHouKcJcVvcpZvr5dxW6fW+K13WFzUcI54gsqx+k0sf8A1ivR13SFSkWkAg9CvN/EXDHYDxjtMcouLaWLWvsqzRt8YtyA139anUaD/RBaiyPRTwGmAZ8COqaqOB3n4RyzY3cyXUw0k+I0+5X4VQTqPcua55HeXS+nuXOc8Nmm4+RWkrtw2EeCKQGhTXSG6FGMnbBMaCCgHEkBSAKwACEQQBqkdECJKdwSdEyT0TxvHkjp5pkAROia8ApTCO4kqUQ2TQKVTzquP1p8g3NQeiFoIpv/AKR32lBom6qkeSysR1iOfdQPIAlSVu+VG5Ztw6RicEcS7Fnkz/PyP+HTCybjLlicBg0MUPjiNT91gWVd3kWmPIlREiSnu3URGpUrKOpEqBysPaoHBIIKiqviVaqBVaggrUFZ+6q1e4rT1VqkQtQU63dCxl0exCydY9kLG3XySqYYW62mVr1+N1sNydfJa7fnQlaiVq+I6NK07EflT6rccQMtK07ED+PhaZUQEQNPeUUoAQd1+DA1ozJmOoBqLagJ/rv/AIL0sdQvNvwYW/31zPUEaUrdv7VQr0i0iFlKJcSIVDFB/e5/6zf3gsjDVjsVn4iYPz2/askNpDltnloBd5mOqo1XHtNIETqB4q/RbzWjjAPkVj65aHiBpvopY6xCO0TqNFKxsUCXaDWFGAOoG8hS1RFiR5FRcKuVabamJYxf/PNZltP6LG80fTUctpO4WtZN7WD4hU6uxO6+gVXAfUAtkO4UwhO7qYnu7qjJWYsA6LFYxilrhdjWvL2vToW1CmatWtVeGtY0CS4k6ADxWSeSuFfCnLh8HvEC172/zu1nlcRzfjQIPiNditTul7ZcT45fCCr5vt7jKeTa76OCVAad3fcpa+7ad2MmC2kRoTu/XujR3PeFfGHMHCrHQLT2l7gVeq197hZqQHaAe0pdG1A3rs6ADsCMzlD4OnFTOtnSvbXAqWE2NXtMucWqfF2uHiGQakHoeWD4rcT8DzNBd7I56yr8e/7t7Wp9vJP7K/RNOez891SXL1RkfPeAZ6yrQx3L1828tanZJAh9N/Vj2/NcJGnnIkarbWvkrzjwG4MZ74W54x2vmKjZ1bK4tqLKNzY3HtKb3te4nskBwgHctG5jqvRFFwc2QuOqO0vmWZCWhTAlKw0guQAyQuYcTsHo47kjGcHrtD2XtjXtyD+lTIH1wum3DpplaPmtzBaP5tuUosjC/B4xepj3wWckXtWrz1RhTLd5Mk81OWSf91dDeO0QuS/BYNX/ANFHK4f3SK5BPh7d8LrtXR+i3p7FQu0Ca1PdBCYOiqHJrgiN56RoUjsgIaHaHZR3jW/FWsdDQXAOdHTqfoUrVXxLnNiQySTzAAeMaKUjAcAqDHcC8MxSSX4rcXWKOJ3Jr3NSp9jgPcF0x+y5r8Hkt/8ARdyHyER+B6I08Y1+uV0p26xTPVEd1DUMSp3BQVBMoKlatytManwC4lxF47YbgV6/LmUrZ+ZszvcadKxsmurU6b+oqFkkka9hsnxjdXeOuTM05/p5ayzlqpXpNr4i/wCO3DCRTt6HsiC+rBEt1gDqdFZwnCeG/wAH3Itv7C4bZi6p1WPxM0vaYjiNVjZAoUy0tbTnZzoYOxM84ev18Lwu5xGube3M29pOrhxHEadnT5tdxGA4I4Fxgus6Y9mviJh17QF9bUKNsbxzKfI1j3uLGUeaabRzAwQJ8yu6Po39FoJt3PESeQh3/VeZ8f8AhO4pWxS4pZdyrhf4Le8kNxs1bupUMkB0B4bTBaG/ixIB5u0ZRwH4SVSpdijmrL4srZrHsoXOWaj7d9uXNMuNCo91KsZDI59G9ow6YXpb4L5l+H+JdH06Z/f+fPo+JPEfCefy+b9Lj9neMdz1lnKtGjVzNjFthLK1T2NP40SHOfuQGgTAGpOw6wtit6zLim2pTe17XCWuadCPFcuu6eQuJFjh2MZqt8KzHhFG/wDYYZmGix9KpQqSOWheUyGmnzOcBr+LqHlPKwvptPULai+1qmhUgcogEaAjxXmOJ4XXw+ry65i/zp7y/C9X29jf070zp/n+YtJjwU9NJkL8j9EVLiQ301XCOOdt7Owwy/ZAFvidEGfCo19I/vt+hd4udj6LiXHpwZkGoB3jiFmB6/GKf8CtI3Ph1cOr5Cti4yWuIW2gLTuGjHNyDbvO1R7iD6LcW91bhSO5XPM8NAoP9D9hXQ/Fc8z6eW2qHwk/UqOzzJJ8dU8ERBUVCXUWmdwPsUpaAEc/Ui0CIQBPNsnBGArewGpRTXAlCSNFIHpTCADp3RI8UBgHqkRGyCBKCO27j/6R32lBn5RU9UraRTf/AEjvtTaZmtVP6UKVpFW+UPqoahimXeAUtXvnzKiqgewePJY1NxicuOD7C/ftOI1x9BA+5ZRxlxWJy0f7yXDursQuSf8A5h/gsme+UWmuUalO6jKlZNdsq7tlM9QOV0iu8wqtQyVZqbqtU3WhWeqlbZW3blVa+gWpBSq9FjrruBX6h1Kx913UGFu9j/bqtevu6Vnrw6Fa9ensFaiVrGIHQrT8QM3PottxI6Faffn+cnVaYqumu23hKfNI67omXoL4Lgm4zQ7py2w+uqvRJ8l54+C+3lp5mf05rYf8z+K9EAghZUQqGKj+aAdC9v2rIKhi/wCQNPX2jVkgUSRav9FjqrjAb5ysjR/JHecysbV1dKy64RAS4D3Kd/K6xIbq4Dr0Khb31Zohrppcsl3jtshhQyXU/m+MWsQaeI1H7dHhtQfvraXELRcHrOwjilXsKrz7DF7MVKM91tagYc0ebmVGn/wyt4O4UqUidITSkd0vFRpFUIDZKxOK2WFVbdtXGra1rUrdwvHPvI9haCnLhWqcxAHLEjzE6AFwy8B9wGnUDtH3LzH8JDOlH2VplHDjyXV62niGLvALKgYJNtbVBzkjlDi91NzQOYseAC4r7HI+V6uZcVp2J0z3vtPf+euHzOZ8fOD2br/l9v57ZLOvwkKfsnWOUbBl/diA7G8SowwPaXxUtrYkhkEscxzyXQAHtcRK0P8A9ITi/wD/AJ3f/gFr/wDSUVtwUzXc8PbvN/4RwKnbWtiMQqWhuy+4FIsNRpLWNcGlzQYDiPctayZkfMGfMedhWX7em59OmatavWfyUqDB857unuk+S/rfCcu5LtbOvy6dGqaP9V1YuPre306ezwW/xXMde5pzdUurtJmZ+39+rtmSeOeEYlc2eHXtKhknEy+nRp31iwvwp7eZ5La1q54FIEOa32jXc0wS9rGlq77hWKOv691ZXlk7D8YsyPjNpzBzXtdPLVpO+fSdDodoZa4ENcCB4ozhwuzFk7A7XHLi6wvFcIuXmlTxHCbn4xQ59eyXQCDoekaFdV4SZypXOSLXEKziceyjVp0qlQBz6l3g9Z/I9ju3JZQc81JLeWm1jAI5nFeY5/yDhN3Y/q+CudOcXHXF7d++M9LL2zmYmc/Z5XzTf2938DiJi9/bM/bOOsvr2uej0qDIkIF0FOqAU7lzRoD2h71E8wV/M3tdKvcOiiVyrirjlLA8g4zitYw22sq1SfMMMfWumYhVFO2LpjdefONPtc2VsC4cWdQivmXEqVnVDTqLdv4ys70DGkf1gg6TwNwSrl34NeSMIr0xSrswmjWqM6tdUHtCD/vQt6dr1lT1W0aY9lQptpspjla1ogNA0AA8oVUnTdbkAQOxCI2KB3VCkQkSCE0lEEIHAw3RNrgOpNPg4Ep0hP0LfEFZsGo/B+qOpcELLBqjAypg15eYSWeHsLmowfS0NPoQupEmFx3h1XdlnjrnDJlZpZa402lmjDnkaOc5ot7unPi19Kk+B0rSuxE6KYETlBU2Kncoapim5RaxGMXGHWmB3H4Tu32lqbard3lWk9zajLWkAXlnKC7ZzR2YcA4kEOAXizFbnOnGjihe31hYXmI3tYufRtGvDhZ24d2KfNDWta3mA5iBJJJ1cZ9Qcd6lQ8A80UCPxTbawc0+Zu2g/U1q8a4Te3lniTBaXde3FYtpVRSqFntGcwPK6NxIBg+AX9U8EcFJwu5xW3jz58sz1k6S/DvmZmfR4TxLxNu/o2defL3vvetn9v1Xc1ZQzFkrG2YRmbD/AIjePpCu2l7anVlhJAMscRu06TOiy9HhRxBrZMq5sblquzCKdubt1zWq06c0g3m5wxzg5wjUQDPRb58Kb/212n/6Jo/8yqr3CG9vL3gHxTN5d17g0sLbSpmtUL+RjaFYBonYAaAL0F5txN5bs8dpmnOry5mLj82qTp16d/XL5U4DZ/rNzhrnEzjt6S3r0/w5xwxzizKmcfi+K1arst4qw2GM2oe5rKtvUaWF55QXSznLgWw7QtBHMV7EypcXLLDFMsX9469v8u3XxU3NSpz1K1BzG1aL3mBL/ZPYHGNXMcRoV4GXtfhvVqjEMLoSRRdkPB3u8iDcAfUSvg+OuB27om/O9n6zGL9rZ8entH1PDPE65qu3npP756ffF+/u6INWgp0gNKawzRBQc6Av5S95lBcuHKfRcD433Br0MJw8HWvidJxA6tptfUP1sb9IXcMSuW0bR751C4NWov4g/CUtcGpk/gvArcvuX6Qa1Tle8e5jaQ9XnwSEdfyxYnDcn4XZEQW2zXuHm7U/as03QJ7w3nJa1oHQDooyYK0UjufRc8z9paO9/wBhXQw6SVz3P7f5m/8ArfYVpHY6TvxLANg1sfQp2mQqtl+MsaL/ABpMP7IVvujZHP1FJIGYTj1QNS5Z1hJEbIGgunZGZSRAlBGAZRIJKdEBAO1IhWiG3IFSu09KhP1BCl8pV/XKDDF3V03IP1JUT2n/AKxWGpEVTV59VFVn2Th5dVM/5QlR1fkipW5GEysZyvz/AJ93cO/4zllDuVispa5MtnfnVazvprPWVO5UXGQO6jO6kO6jcpWUbyq7yIUzzJUDwrBBUI0VWoRKsVFVetNIXkSVVrGWqw/dVa2/vhX4MqVXY+pWNutWe5ZGtt7ysbc/JqpWEu9nev3rXr3uH3rYbvZ3r961697h960jVsSB5StPv9LkytyxHurTcS+XPqtMqnMPFLmHimJImHo34L1OcOzG/X5WgPqf/FegQNSVwT4L7YwDMTvG5pa/1CV32ICyYOVDFzFgP6QK+qGLQ6za3/SD71lQowLN5PmsbUBB5SIPgslTAdYHTQysc8QJP2SsusqBwOp8VLSe5rw/QH7CojO0p7eyA6CQiMJnC0xD4kMTwem2piNi8XtpSc6BVe2Zpz83naXMn9Kei2rAsaw/MOX7TGMNqOfbXVMVGcwhzZ3a4dHAyCOhBCicxt1b+zcRzRIn+K54zFH8M8+u/CFcMyjj1xL61Tstwu+eQJcdhRrnqe7UGvymiwdZe2NUxKfNKfNZ+ApXxq/g6++Lj8d8Wqez/WjT64XjH4Qn/wCUdmP/AO9v/wBVpL2o54pXbXuMNPZd715t455HqYhlyneYVh9V2I5Toss7unQoODH4Y7ndbVmkvIIp8j2P5RPN7RxDWNavaeCeM2+H47G50zLp+WbMZ+sk+deb8S8Pr3uG/L6XPzxnP6XP0QcHMuZho8BOIzKuA4nTdiWGtdYh1q8G7Bo1YNLTtzzNjlnceKr8CbO6o5d4lZMrWtayzJd4Xy29pcMNKsT7Kq2OV0EQajP94LkNtn7PdnZUbOzzrmK3t6LG06VGliVZjKbGiA1rQ6AAAAAFi343jNTHTjdTF75+Jl3Ob51w81i6InnnmmNJlf0Dd5NxG9OIm5rk/EunVMZ6XT5cZ9506vKaOY7W3+DdOm3ySz06y5z9evR3S7sLzKXwIL7B802dawxDEMVBs7S6aWVQBUpuJ5TqNKdQ+8eK0rg1/wDvA/8A6MxH/wDxrQcUxvGscuG3GN4vf4lVYOVtS8uH1nNHgC4mF6FyBkmnhmTrPhxieE3JzBmmpQxfF6dZjmCww6hW5qTX9ojne5jgAAHA1SHxyNn8vMNE5dwO7p3tWde7ruq47TtnGfSSfW4nrHfhNX9XxOi7cxp0acdfXvj6237fJ6Bt3Vm2Nh8Y+W+K0/afrRr9cp1R+h1Ta1cVsQqPaZY3sN8wP+srGYlf06Fu4OdyyN5X8X16s6rX9G0TGmRisfxFtG3e6pUDQ07k6LmnB3Bxm/ixjvFrEWF1nYCpgWBA9phHMDdXDfVzW0wfBjuhWMzzi2L52zla8Mco1q7cQv2l19eUdRhlpMPrvPRxEtYOrj5GO6YJguE5Uyfh2WsBtG2uHWFuy2oUWmeVjWwJPzidyTqSSTqVJG7E9V5L58VEfVPcRMkpnMVqIXNATZ6p0IcsJQ1EAbp2nmgRASBRKkbIaodJ1UtN3j0VGicSLfEcJoYZn3AcOdfYnlqu68daMjnurN45LuizXvGl22t6vpMEa69SwfF8Px7AbPGMLu6d1ZXlBlxQr0+7UY8S1w8iCsW5jatIt2PR3ULnWWbx/CvO38l8QuuXKOMXL34RWqgNbht1UdzOsi7/ADb3Oc+kTsS6nPcnNHY3bwVFVH4swkKnNuIRcZbBWL3Gp5yssJxHLXLmKoWYJXoVcNxJ7qnKy2bU5eS5LS1zS5lRjOV7gAwVHPJAaZ8b22J504QcRMUtMNvfwbi9tz2FeqKDajalPma6Wiqzuu5WOa6ASCDsV7jumUhTrUrmiyvaXDDSr0Xt5muaRBkddCdOq5NxIyFYY3Y27M2U766w+1pVhZ5tw9puLu0YATToXdENLq9MEk+0aeaQJ5eZ9R3t/CvOdrh5q4bidPm0au87/LEvf2s73piXHXzPPOX692ze2rjVOue33vp8L6dcvPmZOLvEPN+X6mCZizD8csKjmvfR+KUKclpkasYDv5q5hvHPinhGDWmE4fmj2NnZ0WW9Cl8RtnclNjQ1ok0yTAA1JlX7ngLnO6vaz8mXGD5vwtr3MbiOF4jQ5AQdGPDnjlqcvK4tBcBzDtFK34H43hdU1+IuOYPkqwDH1G1L26pV69wGtJd7CjTeTUIPICJB7YgOOi/oF3+R3amjG3Z38uJbn/yYzn6ZeVm1zPz+b8+e2c3H/qzjH1wwmW8PxTitxdbUzBiHZuHG8xfEiG0W0Lam0GpUc5reSn2W8oJHLzFs7r1Zw/8AY4g3MGdLWgbbDsVq0rHB7cEhjLG2aadM02EN9k1xNWpyQIDvUnTsnZKp3eB3OXcs4bfZfyRVuPaX+M4g4txHMFIbUg3lYaNAy4dC5pEAF1QHr9BtHko0bWiyjaW7BSoUWN5WtaBAgdBAGnReA8U850cRZs7UxJMSe06d5OktsnT/AMMnXrbJ6nknLtW1/wBzXc23Nvvfn7TN6+tvwlWmwKIAUFepyUyfoUjngLA45i1GzsnufVawNBcXOMAADWT0C8Q9O1LiPnO0yzlW9xWvTfW9gyWW9L5S4qHRlJn6TnEAeqg4OZQu8u5Lq45joDsfxl5u7sxozmJIYPLU+6B0Ws5SwqvxXzxb5vxBn/ZHCapfhlFzT/fKsBHxg+NISQzx7TuoXbKjgXaaDwVixGY8U128obndOcNFUNG659n/AEsqp8j9hXQNAZWgZ+H8xq+YP2FWUddwwkYPanxos/dCvd4LH4S7nwKydG9Cmf2Asg3QKufqMQEuYopqBHqlJSSVgSOgKCTtRoUoMphEGR1Sg+KdpyqCm8ll4Y6tH2p9HqfHVR3nYrUn69rs/f8Acn0DNOZnRZxhvSY75Q+qirfJFSuEPPmoLkxbPPkpW2Fye7m4fYY7q9rn/S9yy7tCVg8kGeGuCHbmtmu+kkrOO3KhnBhKicTCkOyifsjKIkkqF5UhOu6hcfNXAhqKq9Wnqq9VpXd3h6qpW70eatu6KpV75VjKlW8FjLn5MLJ1+/7ljLn5NWGWEu+6fX71r973T71n70wSFr164cpPqtMtZxE9k+S03ETNcrb8RI5XLT8Q+XK0l6KaB2RQOyuUem/gws/7G47VGzr5jfopj+K7suKfBmplnDTE6sEB+IkDzikz+K7WolPhY3FdLdkf5wfYVkVjsVEW1M/6QfYVzUKLow7eB4wqFSOeGkkeayFF3LYEgTCx9Uhzpj1WcusQkQ7VAiTBcfDdNcC1p5Y+hPbyuaXtB81YiSmX84cD0nlTMYwfD8wYTXw/EbSjd2t1RfbXFvWYH06zHCHMe3q0g6hNDiZ10333UtKs9vZMkHQlKOdYZj+J8I7huA5sr1rzJTKbW4fj1Ul9TDBMC3uzqTTAjkr9O6+IDj1qnXpVqTX0nte1zQ5rmOkEHUEHwWPube3vrZ1OqKZDmlpaRIcCIII6giQR4LmT8oZtyC5l1w4vaD8NYYOV8Te42hZ1FrVEutT4Nh1P9Fu6zYsdbrNFSkWlYTErGrfV7W5t792H4xZE/FbzlD2PDu9Rqtkc9N0NlsjVrSCHNBGrWXGPKtO8oYXm83WT8UrO5KVtjrRQp1neFKvPsqnTZ0+QW6VatrXp61GEESDO48VrRuatvVNWljc25uTy6nnfO3CfK1WiamJ2tbImOmA+tSoVLjA7uq4v7TKjZNq0uLJ9pytpt0DXQXLRP7jX/wDNXhl//ff/APmvXjbu7tm+zoV21aY09nUHMPTxVM1KAd7U4FhXtP8AOewC9jwnjPitnR5Lb9cX95n72vO7/h3Z3NXmxP1n7dPtI4fkfJOX7CrZ3nDbCLrOmPtqMrU8w45aVbLCbKHP7TaRLX1KgHJp24MPaQWlq7JlzAqWVqF6TitbF8exKoK+J4vWADqrwI5Wgd1jQIa0aNGgjRWLnHK9cGhUrtDI1p0NAR4aawudZl4y5My5jDcCZitK9xt0NZg+FtN5eOPh7GnLh74C+JzPnW9xtvntxfW3NvwziTHwkkz1xl9Lg+WbfDSYx09u32623422ulXd7RtKHM54DRsuOZsz1jOYcyvyPw7shi2Y3ECqZ/m+GMJ+Wun/ADR4MHad0HVPpZd4scTb9j8XdW4fZZBDnUvaNq4tdDwgSy2H+870XWMp5SyzkHLjcEyrhdGxt+Y1azmnmqXFQ71Krz2nvO5cSfoXx5H0lHh9w/wzhzgFa3o3dbE8Yvqnt8SxW6A9pdVYiY2a0DRrBo0eMknZXnQpjqh5pJknqmOeq0Gs6pIBFajJIEylulClAjyScSnJpKoa4SdEhISOqWyCZtSPPyVHHcIw3MWXrrBsVtGXVndUzSq0agkOB+/wO4IBEEAqz1mU4HXdLBpFhmy/4c1m4Pnq9q3eAHlFlmWoyfYSYFK9I7pnRtcgNfs7ld3uoMrU6lNr21Gua5ocC0yCDsR5LB17ehdUKlC5osrUajCx9N7Q5r2kQWkHQgjQjqtBfkrMOTqTanC7FKNtaUzP8m8ULn4eWzJbRcO3bb6BssH5ixYOsP5ag5TqFU9nXtahqWjy2d2HVrvULQaPFzC8ObTpZ4wy9yhWJ5DWxIc1kX+Dbtk0/TmLD5Bbzb4naXlhTvba5o17aq3mpV6LxUpvHQhw0I9FMDB4rlTJ+N3ZucdyNhF5cu71wKLWvd6mJPvKWF5Vyfgl225wPIuEWdy3u3Botc9voYke4rP/ABqi4d9jj5FMqX1tTbzF4jxX6ZxvEeXyefV5fbNx9nD+l2fN5/JM++ILhc3NQPuqhdGzAIa30Cm5wxkAgALAYrmnDcJw6rf4jeW9lZ0hL7i5qtpU2gbkudAC0h/Em+zJbuZw+wa7zEKsiniBm2w4HzuHDtj+ia/3L82K7t3zDmXDsEwe5xC/vKNta27C+rXquDW0wOpJ2C5jaYVjfGG99ti1vXsMiFoIo1Wup18a1ntNMGnbR49qpOwb3s/hHC6rf4hQxjiPiwzFe0agr0bBtM0sOtag2NOgXHnc3pUqFx8A1dIL4J5Yg7+J9VZAKbLe0tWW1vTbSpsaGNZTENaAIAAHSFE8g6JPdLtE0qgTqnu7qZEJxdIiEDDufRaHn7/B1T9U/YVvh3PotEz4Jw+p+qfsKQdYwLXLOHk/92pH9gK8Xa7qhgOuWMO/2Wl+4FkYHgF0c/U3m13TkNB0RBkSs5CSSTZ12Wg4apICAd0T1UoU+aAKUop2FXEGc9g4jvMIeD4Rv9UptrPsJKsVocxzSNIUNsP5uP1Qs2t6aY/vKliBLcNru8GOP1K88SVjsYdyYDePmOWk937JWK1GKya3l4bYAB/3Gif2Qs3MErDZRDm8OcvNeId+Dbckf+GFlydSmSgTooKmxUrjooXHomEQPUR2Uzm67qIiAtCF6qvVp+6qvQV3qlV75V16pVe+VYKVfv8AuWMufk1k63ynuWKundkhWJWEvdyStevR2FsF6ey7RYC+MU/ctI1XESOU+9affH8eVtuJ7H3rT775YlaZV0kAJShXA9c/Bzpez4JU6sfK31w76HBv/lXWh0XOeA9sLfgFgm34016v+9XeV0aYdCiU+FjsY0t6IHWqPsKySxeM/I0Nf8r9xXNqHUh/e9/vWNeQSRIAHishScW2D4IkrHuBIIEGdZOyy6eqJzRKbsNCfcpHbJg1IGx6FXsU0OB22+1EF3IIIB6yP7eaJaA4EP5tCmFzdRG0eIU7olZUcwxOoUgrEAc4DgNp6Ks12vbdIHugJwOh2n0WhBiODYVj2GVsOxCzoXNrUEVKFwwVGP8AVp0Wt23DTCcJwavhWXalzglvUENdhtYMdQMjWmHhzW7bRHktrbJeBtrqdlKKjmvGoHjKmFy5XccNOJlOsG4XxnxinS/zeIYNaXJA8JaGKv8A3K+Jl12cS41X5p+FhgFrQcf6zy/7F132jg2NQN46hAvLAeeNRAEqeVXLhwJy9dsYMzZkzhmMjvsxHFnUqT/WnQFNsanQyt0ytkrKWSrE2uVcu4XhDHCHfErdtNzvVwEn3lZx7+0RAnfRRhxIlXDKYvG6he7QoEkjqITJJ3EKNGkuJThsjGqOnmrhkgUU1EHRUI+KEmUfLxS5YEoFzAdQT4eCad047piBJJEiE3m8kBcYhLnHmmkyUEEoeeWQkHmdlFOkIjXqpYHVaNC4pup1abXsdoQRM+q1l/DfJxuXXFnhLMPrv1dUw6o61JPifZkAnzWzSkHEKLhrDsg2YIFLMGY6Q/NbiT3D9qUz+5/h7nN9tjOPVoMkPxCoAfXljRbZzGUuYqYRr1Ph/k4XTLm6wK1vLhhDm1Ltvty0jYj2hMFbMHMbygDujlHkFECZSI1VEpqSEgZ2UYj5yMjpCuAidUjshPoidlaEUEiUgdNgsgwIJPgtFz2ALCp6H7Ct6OrY2Wj56E2D/Q/YVqDqOXxGVcNHha0v3AsiZBAWNwA/9l8NP+q0j+wFk9ytOfqbOsFOAgJFspp7JWQ46DRBonVAa7lOVwGOIbsi0yiWykAAqDHVAEl0IpQIUwG1dKLneSq2pJtwfJWa35O8z80qtbCLb3LFWA4lYbMtQ0sn4rV/NtKp/YKyzyebZa7nes634cY5XEHlsaxg/qFZvR0i1l9obk3BWjZthbj/AIbVePfKr4S0U8uYdSGzbSi3XfRgVo7lG0b+qhfupXqJ3RSuaM6lROAhTHdROSCtV0EhVHK5W7ipuWo0r1DqqNUnnKvVN1Rq98rUZU6xPtVibnYrK1vlSsXdd0+qrNYO915vSFrt848sStivdneq1u/7pW4l7NWxNxg+9afeEm4hbdiWzlqF5+UqxEIR8EAk4w0lXI9u8JqBtuB+VqQbyzh9OoR5u7X3rdmgHVYHI9NtLhjl2i1oAZhdq2P/AAWrPDRYEh2WJxgyKDf9J/5SssdliMXALqJnZ8/slYqw6iJw909VRc0t7ME6bwsgzs2DvpVB4hx1gg6FRtC49E0udHKIg6FJ2/ed6oEgiBsBskAMgyDp/b3pc7uTknbyn1R1DjHuPklAOkmdyVrsItC8ASfH1lPadDyjbw6IhhDR1kzHVStZHQ6d4N3CmRHJEE6lEATO86lSCk7l5Q0NMbE7e9SCiZkOGioigu6E+KBb2NwGz01MJ7nUG6F42ndFzraSBWA8CXKZELublIAAO8pp5nNkwD5KwA01OenDgPzdQkaUuHMSNCZhUV2g9oHQxIHgmw6dVLy6aiCmQdYG2qBrhshsNk4hNiUTuEzsPeiNkAIRCLgQZKE6pAJpdrEIzRPVLqPCdUOmqKLIjiRI+jwQ1Tpkgo9d9EU0AxKPKQjPmjMhTJTSCEAU4Dm11T2t0IhKGDzRDSVJ7IHdPPIDrUY09ZKi5Rx5Jp0KlD6X+cYfQogUTPLVbI1iZJV6IimNUZlSObpMaJhBGwVgb81IDxSDpAKKAQnpqcdkSAQCi1ohJEbKYU1w1Wk53H8zcD4H7Ct3PVaRnbW1f5An7UwOmZbl+UMLJ1PxOj/y2rK6NWKyyYydhR/1Oj/y2rJk8xhVz9SL9YBSgnUpcolEEgwrgpAQlKO6XKqkEQUHABLQFJwlTKh6J0aIbJlSq1lJzidgSmRTur6Kj6FGlz9kgumADGynoAC2H1qAUuW0cDoS0k+u6sMH4gDyXP1bis/RxWqcSCBwox/Uj+Y1df6hW1u3WocTjHCXHvE2j2/TASttlt6fs7K3YAAG0abRHk0JxmSpXt5Xcn5oA+pRHcqGUTu8ondFM5Qu3U9WUbjBUTnKR+6hdsqIapkKo8q0/uqq8QrBWqESqFVw5yrtTdUqpEqinVcOf3LF3Rlp9Vk60c/TZYm4O/qrErD3p0d6rWr49krYrwyHeq1y+7pW4xWqYj85aneD8fK2zENnLVLz5VaFcIP7h9D9iIScJYR5K4HvvKQaMgYHA/8Ah9v/AMpqzBaZWAyJUFXhblut1fhdq7/hNWwSsBxWKxcT7H+k/wDKsqNFicYBPstN3mP91ZEgP97o6kQFjnuHXU9VficPa3oSNZVCA55BdGsExKzXWdkbyI0mZ+pQzyslpGoUhJ5yCIATGhp5iD2tiPCUQR2gIdJAG/RTNZ/9qa1jw2G6CI81PTZ2Q4A6Dfrp4+aBNowOZ0aakqOvcW9kPxlVrC0S6DJPuWKxzNNvhTGUaLK1xc13mnSt7VnPWru3Ia3Tpu4kADUkLAt4e32bab63EK4Fezqk/wDZ+0eRbck6Nr1BDrgkQS3SnOnK4DmMtakVLzinZX9e4s8lYbfZmuaJLHfgmm2rTa/qH1nObRZHWXyPzTsqdvhfGfML/a4ljGXcq27jIt7Sk/E67R4F7hTptP6od6ldUssNs7CyoWdla0ba2t2CnRoUaYYyk0CA1rQIaI6BXCwcuyzaONYhwmzfiPsvbcaM32/JPN+Dqdvah8+MNJMdFiqnBDN1KsypZcdeI1HlGrKtzSrscfHlc3Rd55PJMdTnQ/UpKlcCq5C49YKypUwPjNZYqAPxdtmHA2w8+BrUXBwG/wA0rG23GHi5keoTxW4VXdXDqffxrKlX8IUWgbudQMVGiNz9S9FvpAAalVK9pTd2gIdMggxC1lGqZJ4nZG4j4ab3K2PWeIMaJqNov/GUz4OpmHN962p9ANBe0y2Inx21XIc68CctY5mI5rwP22V80M7TMdwWKFYu8aoENqjxDhJGkrDZX4s5jyBmC1ydxso21v8AGa3sMOzNbNIsb8nZlSfyesfzTodYOkq5HcC2XJpbGgV2G3NE1KLuanvzKu9kLYggJoMxopYEpg31QI7JojmHiiepQHRA06EBO6E+CadwU7dAyCAgRA9RoiXGCmjU6dEBBlwHinNBLyB0RY1oMtAHRTNADOZ06zAHigDWQdVr+b8/ZTyTY0q2YcYt7R9V3JQoEl9Wu7blp02y5520aDutcxvN2OZnx66yhw3Za3V9Z1vi2JY5c9qywggAvYOXWvcgERSBAaSOdwiDmco8KMCy1jL8xVTXxjMdamKVXHsTcK12WdWMdHLRZ+hTDW+RWbRqpzdxZzZdFuTsl22XcK0P4WzXUdSqPHjTtKQLz/XczzhZMZDzxiLGOxbihivNEubhNjQs26+BeKjvrXU6dpQpasZqVMGbQFnzNOTHhCKom4z1nuo/84Y3UZ+ywAfUohwjv7ftWfEfO9J2sCriIrtHuqMdK68WIckAonZw+/yhxmwObjLOfsPxcM1FrjeHNpc/kKtGIPqwoWPFnHsCHsuJuT77AOXR+I0iLuxPSfa0xLBP57WjzXbHU5PVUbrDqNywhzRMESrKjFYXjGFYzZUrvC72jcUKo5mPpvDmkeII3CvCS/UEadVzTF+GFTBLytiuQbluAXziajrVg/mN06ZIqUh3Cfz2AEbkO2N3K/ERtxirsv5otqmGYrQaDUoVYMtJgVGOGj6c6cw9DB0Vi4dA5UUQNAQZB2I6oQVpCGpTk0dE5CB4rSs6ibOrH5p+9br4rSs6/kdX0KFdIyx/iThB8bKgf+G1ZXQFYfKjoyNg3+wUP+WFmJlWOZSJSLeoRDZS5gwpkDldunSIQLubRM5TKncPjVL1QkDcod7RA/RVbtp+LkfnQPpKn5fNR3JPs2NG5eP4/cgVRo9g8/on7EyYoD0UlWRbu06KPakPRY7OmlWcTK1DiY0v4XYsz86mG/S9oW3u7y1LiKA7IVdhPfrUG/TWYpY1G2XDouXjpMaKBx3Utc/zh/6yidrKJUaiepConJIiJ5MqJ2xUriAq70wGP2VV6meQqz1oVqhh5VKsO2T4q1V7xVWqVYKVfvH0WJuO6srXI5jr0WKuvk4VSsNdgcrlrd/sVsV4R2h6LXL7uFajOGq4hs5apefKra8Q2ctUvPlVpFf5qQ2S+akCtZHt7hFcG74HZXrGezYU6Wv6Es/8q3Vcw4AXxuOA2FscSTQrXFIz5VnEfU4LpwM7LnEp7jBWMxbv236zvsWTcJKxmLfK2w83fYsrDzrZNExMBUCe0R0nTRXjHxAOkjUFY97mh4EEl0ns9PVZ9XTsrvOru1rv7k9gPWfBBxHP2XGfTonUw4ugAA/UgkDCRoSde6AsPj2Mvt6DLSxtTd3dd3s6FtSeKZrOPTmMhrQJLnEaATB2OSxK8pWFhVc97GFrS57y6A0RO/uUGWMJ5nHMN/Td8duWxQZUEG3omIby9HOgOd12HzQtLBy7lanhY/CWJVmX2NVmBte7iGsEz7Kk09ymD03JEukrYeWFKdAmndc/UybCKSSLmkmO7yemO7ykjIEaJj6YI1T0iVRTqUxtAhalnbJ2E5syrfYLi9hRvbG7p+zrW9ZstcJkfQdQRqDqCFuzmgqrXpkscAEHmrh/m7GODHE2z4X5vvLrEct4s91PLeNXZl7HDewuH7OqNEcj9OYRoJgek6ns6lu2rSdzMdBa4fZ9v0Ll3FvIFlnjIV/gVw91F1Zoq29yzv2twztUq7TuHNd4bguHVQ8AOIOJ5uyNd5ezXSFDNeX7h2GYvQaRrXpwPaD9F47YI0MmOi1KOluCjcXc3SFZqN5WmehhViSVcgOMNHqiNdCmkppKZaOLhtCbzgaQgNDPgg6Z5j6KsieqTB2jCIiC7zUtHaOgUocwCZAgLRczYliebM0nh5lPFfiFVrWVsexSgA+rh1q6eWlT6MuawB5C6eRk1OU9ictn/N7cnZPq4hQs33+I16tKxw6xY4NN5d1ninRpA9AXOBcejQ49FmOH+TaOUMnUrGvUZdYncvN5il8AZvLt8GpVM9JhrR81rWtEABZtwMhlvK+DZXy7a4JgNhRscPtGclG3pDRvUkncuJJcXHUkkkkmVmQyNE/l5QhKgYWDmn70k4lNRrJIHdIlBSpSTCxPSOyqKlamCCCAQtBz1kezzJhYBcbW8oBz7S+psBqW1QjvDxaYHMzZwHiAR0R28qtXph1MtOx0KRpxfIOfcRscXrZTzdTbQxG1LW1WtcS2COzVYT3qToPKekEHUFdda4OY17TIcJBXL+LGUK17YUswYNaurYvhQNSjTpwH3VKZqW/mXDVoOzw3aTM3C3O9LHMHtrV1w6tSqUxUt6rtCQRMa6+7oVqVl0oCCUU2YdCMrUCO60vOgmyqen8VuZ6rTc5fkdT0+5B0DKXayDgrv9Qo/uBZpmiwuTCHcO8E1/8AcaP7gWbgHZWOfqcXgBRGXGUYgFOa4AJQ0CNSU7maRO6XOCmkSZCgJPMdAUWxCa08phHdxCB0tO2qhr/KUf1/uUnIFDXPLcW365+woJLj8md/bqo3fJEJ9YzQPqPtTKgijK5umlWI7W4Wp5+Adl23p6Evv7UAeJ+MU1tTu9K1TPQnCsOZ+dilm36a7P4KZrUbVX1rP8nfeoTuVJUg1qh/S+9Rncq4WIXpju6pHHVMdBCmWMK9TdQv2UtQ6qJ+y2sVam6rvKtVAqr9CiKlXvkKpW3Vqrq8nyVWturBQuN1jLvVsrJ3G6xl0ezCqVg7zvO9y12+6rYrvvu9y12+6rcRqmIHRy1W8+VW04hs73rVLsk1lSofmoI/NQRnL1f8Gyr7fhJc24dJo4jU90sYV2Nukrh3wYKp/kDjTHHu37YPrTb/AAXcg3fzWalSHdYrFh+NtiDsXfcsosXiZIuLf0cfsWWoe1s2ImSJ29yoPn2fKQZWS5i2y2EEaLHVjJ8PTqpXSIBIa7T3+CmYAx5e4AtaDLfEqNoMnyI+hS1iW2u2rnaCdx1WYtYWpT/DOabbCXU+elSb8cu3HUcoMMY4eLnAmPBj/Jbo5uk9VruU6QqNxLEjyk17ypSBHVtI+zEeUtefetiqGApqZMJ8Smz5qnfYlaWQYbq7t6HOYZ7aoGcx8BJ1KgrYvZWoabu8o0A5wY01Xcoc49ATufLyKmOoyaBOigbcMc0O5hBEymvrtAMOBVa8ybm8SlPmtexTNeB4RXFHE8Yw+yqObzNbcXDaZcPEBxGiZhebsDxau63wzGcOvqrW87qdtcsqua3aSGkwNRqjLZJCBIjdYnEMew/C8OqX2J3tvZ2tOOevXqCmxsmBLiYGpAT7HFrPEsPpXtjdUbm2qt5qdai8PY9viCNCPRJ1GSUTxug2q2J5gkXcwUw0xWI0Q6k7YzK835iF1w0+FblrPVm72eE5iAwLFaevL7doL7aqfElrXsn9HzXpm5ZzMg+a8/8AwjsKuL7g3i91ZEtvMNLMUt3j5tSg72gP0B30lWXDL0JetZyF9MgsdqD4jp7lQ3Kp5PxpmZeGGDY3QlzLy1p3EkagOYHD7VdeIdC0G6giAD6qM96J2+tPAgguJmVHILiYLTOxVgKDpLAA0n0TgHHuiVI0EDXfwVEbRLYI3UrTyGTsg0azqlWcG0SCYBIBPhrus4Gg4YHZx+Eu2mGc2G5LsxWqvOramI3bHBrRpvStwTodDca9F2MNgQFyfgA03vDrEs11acVsxY3e4qXn57DVNGjHl7KjTXV3EgaKWgOd5qPmEnVUrvEra2rNpVrmkx79GMc4BzvQdVSdjFsa5pCtT9py83IXAOjxjwUGZLtN00EzusC7MGHubAvbaPzhWb/FPOMWbTDryi0+BqNCvlJWb5vEpSB1WCOM2MS68o8pMSagifCfFTMxa0JMXNGG94moIb6qeUjL8zfFAuBB1VH45TLQ5tRpB1BGoIVY4xYikavx639mHcpeXjlB8J2lPKMoSITHAFpVJ+JW1OkalW4pUmDd73gDXbU+MqdldlRstdI8lcChiNEVKLzJBGxG48155dbVMocWL/CqDTSpVXfhSxc0w32dR5FSmOgLaocfSoxekqwDhHQ7riHFu3Za4jgGMbeyvXWT3foV2Hf+vSp/SpB1zDrxmIYbQvGx+MYHR4eSsHqtUyDefGcuezcINMwPRbaAFvAS0/N4BtanhB+wrcdJWoZvj4pV9D9hVSt5yYD/AHPME1/9xo/uBZ4barCZMbHD7BZ/7jR/cCzp3Rj1CBCjcD0UiOi0IYIUje4EUlkMcBOiTJ5tUQDzCVJACAQqtx+V2/qfsKtHdVrgxc28/nH7ED68Cjp1cPtTKh/EgJ1f5EA9XJjxDQubcVnbrVc7atwJs9/GLRv7ZP8A5VtTu8tTzpreZYZ+djtsI9G1T9yfJttDtHu9VG7cqV/eJ81C7vKRKjeoydFKeqgfurO5Khfuo3bJ7lG/ZaSK79lWerD9wq1RBUq7mPFU63eVypsFTqfOKChcd/3LG3UcpWSue+Fi7rulaSsLd993uWu33VbBd993uWuX/X3rURq2I7O961S7/KFtOI/O961W4/KCtSM1F81BOQd3VoemPgwEnJ2OjWPjzP8AlrvY2XB/gvs/7F444db5n1Uwu8LmU4aLF4oYvLYeTvuWUWKxX8stj5O+5ZWLBj8HgloMD71ja2kO3aep8eqvlxOGtjroqNQNLD2SSNWgdVmukRsiQQZ336lG7IpMDidAzm+9MaSNCCDMjySvm89rAkmo0t18wli5LI9B1Dh1gjH991oyo8nq545ifeXFZ2posPk2q244fYHWZsbCh/ywszUWWXDPhNZTqZl4J311bUjVu8Id+EKbWtl3I0H2ob1B5C52nVoXDbLM99x64l5HwOtTfTw/A7MXuN1HwRVrNMO5fJ/LSbPQVH+GvsvGLdte2dSqNDmP7LgRoQRBXkTgjg7MLdxNs7No9rbk2tFwbq1rDXa0ekgKxL0by/4UuV7fOVTD2YFidTA6Vc2z8caWikHzBcKW5pgg6yCQJDSIncncbsuHOmOZWp2V/Uu8IsHX9Wq1jfZ1Wim2oW03F2p5Xt1MA+K8tWNW3t/gLY09zme0/lBSYQY7TgKZHqQyT6LoPDjIOZs38VMyXlpbOtsPqZbt8NqYlcSKba77C3by/pOAkkDaNYkLaZwfx9w3BM98FaXGHD6+KW9xQtKLaFu94awsdWgh7RPaBedjGgVbh+/KfA7JuUc53dnjV/i2bbClb1WUqtN1OkX+zqEhruWBLm7E7Fd1wzgrlu94G0uHeKYpiWM2TKFPnurOmLYXDS/2jSxzuZpBjo46R4hMzbwQydj+U8sYTeNzLhdHAXso4cLdrbo9lrQPahjXnlikNZaPPULf4Wr26+3r9nP8TTOufq5lxn4i2GYMhZ9yLRsbmjeYVQtq1SvU5fZVWm4onswZntbEBa7wU+EHhthheVsg4llu+w+1dRZYW2LVqs0atYabFohpcQNCY5hMbrK8T+FONUrLPGfcCxG1zDgeM2FD2dTD3e0fT5K9EuJaJBaAxx5gTABmIXOc3sH9xvgvZMc51cgOp0zuQalLUDwlw94Wbp8txe7cs1TMd0zN8JnK2V83XeBfgXGMXGHGMSvMPpNNK01DTPMQXQSAY0nQEldmy/j1hmTALTGcLuW3FleUm16FVmz2OEg+XpuDoV4PyjheL47j3EO2o5jwHCLWq9/4Tq4zTc72lE13mAW6gc8T4kt6r17wRwm2wLgxgeG2WL2+LWtKi40r21a5tKqHvc+WhxnlBcQJ9VmxqOiXHyJ8VzDiXaU73LGI2LwOS5t6tFw8nMLfvXTa72+zJ8lzTiHc06GEXVd7obTpPqEnwa0k/YseqqvwYcQq4n8EbKVzcOiq2x9mf6jiwfYulVGgEEOJ9ei5j8Fu1dafBJyi1/MDUs/ajpo573D7Qun1C4gz4rQiJ1TSBJiJ8k4nQpkRCmGhGg8WncpzTrvKbP0eCDO8t5ZPBdzEeCxOcMSqYTw/xvFaTGuqWWHXN00HSXU6L3gfS1ZeSTosPnOwdimRMaw4Dmfd4dc27RG5fRewD6XKWiHgNh/4O+DTkazjuYNbGfHmph3/AJiugVZAWkcE7une/B2yTc0ntc12C2gBbqNKLR9y3etoCTsFjsPHfwu8SvcMznku9sa76VxbC4r0nt3Y5rqZBHpErFYFmi2zh8Ix2ZrN7hSxDJbqj2TPsarafJUpn9V4cPSD1W8/CBw61xHjvwxsr6lTrW9zc1qNSk/ao1xYCPeNFyXIOWbrI3wmsxZVr1DV+KYXe/F6p3fbua11J5E7lpbPnK3MM1iOFOVOHWacmUKeas9VsKxe4uPi9Kyp1KYLmkNDSA5hJJJI3XVONnDjCbLDsFxmjWvW3lxiNjgtSXNcPYkOZMR3tBrK5rwZzTwVwLL1tWzxbvq45SvBUt69Gm+oGthnJo1wBhwO4K9hZnyDhebqeFW+Y72vaUaeKUry3trcgVbmrT5nBuoOm5MDutcZaBzLUzbifol1TTm24w8x8Xsi4bw+4T2mG4Te3VxQu8ebWqG7ILm/inj5oGwHqtgGS8gYRwS4g4tkTNNfHW1MNFK4e+qHtpFp5wNGiCQu9ZqzVwqwG4ZhudRl63uhFala3VucSr27y3mPtabGu9kYeIPN2pMGBJx+HZz4S5rpVsq4TdZUxB+JkUrm1r2lXCmXDHdjlaXsPtKhLmgMBBMkjZfv08q4zVt/i/hXy++LjHvnGP1fjvMdiavJ55n2zM/buHDeqTwgyuXvknCraZP+iauKcPcCp5q4e57y1cPYyjeYi+m11RsinUaJY8eBa5rTPhI6r0ThljgdO3pZawe1q4LiVha0yzBL58vbRgBpa4Oc17QBy87XPAIgkEFecMsY/W4b8PM+4zjllUs7uzxSoyla3VMtNSu8kU2QehLgZ8ASvn69GrbuNUw/Xo3NOuZ0tOyZVznxGzVl/hRmD29PC8q1qtTEWvcecNY7layrPeLZNNnk6ei9u2Lf5ozQDQaAQvGGVsPzBwozXlriZme4qPp5nFVmMVKo1pGs/wBozn8Hcoa8DpyloXtCyqtq2jKjCC0gEEag+YWK6RPU2XHeN1EHhpf1xIfb3FrcNI6clzTP2Ehdjq/JE+C5BxsrBnDDF27mp7GmB4l1emB9qkGX4aOccNugTLQ6BPuW/N9Fo/DSif5PV6+vaqQFvAXQL5y1HN4Btn/Ytu+eVqWb/wAld6oljdskvLuHeBmZmxpfurYN1reQiXcNMDcP+50x9AWyCY1VjBJJJKhJJJLIB2SaPNO080gtGCdtKqXboq2xj/KH7CrHMToqt7IbRd4VB9hCxRLcnlbTG/a+4pVPkgfBMrOk0v1j9iVQn4usVuK7u8tSzf2scykzqccpH6KNYrbCe1K1XNJcc3ZPAgj8KkkHyt6pBUjbaag196gcNSpXEk+9ROOpSJTHGJVd2pUryYUDidUiGOHVRO3UpJI1UL1siq7c+qr1CrLxBVWr3UFWodFVq6A+asVSfrVWoZCsFG57yxd13VlLgw9Yu67pVSsHed53uWt350JWx3nef7lrt8Aaa1GctUxHZ3vWq3Hyy2vEB2XLVbkRcLoiJAiUUJRMPT3wYpbkPG3bf3wA/wCE1d0aeYSuI/BjY08O8WcdZxDr/RMXbdRI2C5qlOyxOK/llt6O+5ZdYnFNb2h5Nd9yyHmRYU9R6KiYL+1Og6FXXf4PYSDO3oqLzLg5ZdIhBg9TJ66KW4Lm21NxZBadiNOijmXS1wJB1hWKY9s11F7hDwd/qQVMjtfbZaqYa4g/EbqtbM/ow8mnp07Dm/QtgfutUwau7DM21LSofxOIMDmOJ7lZggtP6zII/o3La3AhZyKd4w1KXKGzPiuc5a4T4HlPG8ZxPCKl4X4vWFxcU69QPaH8z3Et0ESXnx2C6a5pcFEWABTOB5zZ8FDILs818cvcSxW3wSnVdfV8JdVa20B3dqRIbAiOgkTGi2jilxewjIdhYYXgllb3eNA0rmhhtVlSlQw6nyy03FMFpdVIMim6OU8rtC1pf1TF8RoYNlu4xe5a6pa2VOriNzTpuIqupUWF/Y1AJ5msEEgEEyeh8MHFbPOfE64xrPWL17G3v61S4uri3pOrup9kltOm1xJ5dGsbJIaI6Be28I8m2+M1a+I4jTbo0dcT1vt063t6d+k9a8zz/mOvYmna2rPNq/T4+3y+tVc0ZzzRnTEm32Z8busRqs+TbUIbTpSGg8lNoDWTytnlAkiTJVXAcxY7lfGWYtl7FbrDrxkD2tu8t5gHB3K4bPaS1stcCDGoK37i7w9yxknCsq4lli7xWvQxu1fdH8IvplzWxTc2AxogxUM6lS5RynwhxWvgeCYxmfMNTHMWFNn976NNtva1ahAbTeXAlxkgS3QTrGq/pejj+E/otO5o27du5mJp7SZzmTpJ0eO1cLxH9RdGrX+eY62+/bq33hlxcq5qzC+2xGvY4RnK4bSp2t/2qdljBY3lFG6pglrarvm1WAHutAhop1MlR4NZBzbnKx4rYSy+sxSqfjsBqN9nTsrtjjzNdTOtMtqCSzRvN2tnLg2esr3nDbild4Hb4o+pXw+pTrW97QJpPEtbUY4QZa4SNjuJC9W8PcynMuL2GO+xZQo5swc3VaiC4RfWbxb3DmtJcGsc11ENh0kU5IBmfA+KeUcPp2tPGcJ/o1zM+2cT1xdPWe2L79PU8k5hu3c1bG/fzab1++M/OXpn1z8HLcz/AAW8CzHnG4x2hmDEsJZeuLr21tGNLaxLpdBJ7HMdT3hOsLueWsCs8s5YscCw23FCzsqDaFGmPmtaIEnqepPUrNMA9mDCTgA0lfz7L1yrdODaBkhcB+EDjbrHhXjnxZ5N1cW5s7dgOrqtY+zaB5y5duxW6FG1c4kHyXAMUZVz98JPKuRbekKlphlQ5lxV0SGMo9m3pn9ao+f6oU7jvGSsuuyhwtwHLNOOXDbCjbPMRLmsAcfeQfpWUcRykgkgmNdFYrlvLyEc3qfFVCSdOi1AB5paEaQUASDI6IjdWCOCNwntA5R1Sdqk3QKh4gaptwSKBqgE8moA6wZSJGwMpwHMwsd3YUo1LgBUp2/CR2WRyNflzE7vBXsb8wUqzjTnwmk+k73rp1cTTcAZXH8vVamUfhHXVk6GYZnC0FYNB7LMStWQ+NYHtbb2Z2km3cV2OGlgKzRgcQwDCsRvLa8vsMtbm5tCTbV6tFr30CdyxxEtPpCrPy5hbr9t86xtzdNYaYr+xbzhp3bzRMaDRbE4CFE5vZJU7GMtfo5dwKzLr4YPYkUC00abaFNhfVJAY1pMAGeWJI1IXCuNnGXGbHFa+S8sXjrC7olhxbE7K6LnOrAAm3oVGwWU2HsnRri4OBA7XP3zMmK1cDyZiGLWbv53h+H3eJ0qb9adV1Kk4BtQblsuadCDoNV4SwbG6Fpm9uO4/hjcwgvqVa1ve1nxcVHA9p7hq7tEOPjGu6/oHgvlOjfuvit3R5vJ2nvfr06Y9embn0eS8Rcdq2vLsaNWPN3vtP3/AOJ8WGSXbuPuHYJbZZyDimE5fwrCKmJYe+5uGYdasoNc5zKLteUSQOYxM7q/wVw+8zJb4fa2fCnKuJYLRri3xXF8RDatxJ7TnN53SCGuEBrSNNx097ed6ZwM466MTr0tkxi2d7746SPLzltvE3hvN16elveS+nz6tf4XcUri2ubbJecsQurjAbmrTp2l+65DK+C1gAynWo1XmGU2iAWnshs6EF7X+k8KfWzJhV1aZjsbSnmHCags8To0SKlKoeVr2VGT8x7XMeJgiSCJBC8gcVbHAMM4wY3YZZtK1phtGsGsoVWOYWO5G84Af2g3m5onpEaQvSvCvH73FzkvGcUuKla8xvALqxuS5xcKnxG6DaVQl0kvc2tVLyTqYgBeO8Wcu2dzh9HHbOjy+eZx6y483btPyy+b4yX3z6DkXF7mje1cPr1Z8t7/AAzj97MfDLeauA2d1R9ncWlGtTJDuSqwPEjUGDpI6LIW9FtGkKbWgNaIAAiFNSJ9kAdxojoBK/mmXtUFy8MoEmPpXD+M90KuGYbhbXSbzEaMt6ltKap+tgXZcUuG07V0nUrh11QrZ44/2mENbFhhFMiu4daryH1DPXlYKY9XOHRSQdZynh4w3JdjSIIq1Ge1qaRBPT6Fmxsk4Q4U2tDWt0gdPJJogLcoXzlqWb/yZ39ui235y1PNutq4jxVG38PY/uX4IZ/92aFsx12WscPYHDDBx4UI/aK2dqsc/UAEtk4jqmnVVKUpSlAlM15lIhxBOxRHqi0CECCDolrQlo8lTvgRbA9A8FWi7wUV83mw+pG4HN9GqhEDzzGj6k/UpKn5Oq7HhzmwZABj6lYfrQXN0isd1qmYiH8QMoUToTeV6g/q27x/5ltZ3Wo4yHVOLeUqewY2+q+p9k0fepGo2sgQNeqieNSpHSAFE7UlIVC8aKF2xUzxAULtirpER2TH7J5THahaZirV39yq1NlaqbqrU2QVKgE+9VKm5HgrdXve9VKog+qsFK43lYy7bLdjt0ErJ3HfKxty6AqMFijfi16+0qPpfGGsa59JrwXMBmObwOh0WtXvc+lbFeU2873x2iZJ8Vrt9MEeq3IzWqYjs73rVbn5dbViOzvetWuPyharKMJrtOicEDqUyPU3wZwf7meJOHXEnD/hsXazuuNfBoYBwpvneOJP/wCXTXZSdVipex6xWJmbyjH5p+0LLFvSFh8SJGI0R05D9qy1Er/yFonskaj3qi46kADYkAK89sWDDPuVAjkc4nqs5bREDm6+nRTUSQ8eEdeqgkxqNU5jjzQAPNaFHHMPq3NkK1GoKVdjhUoVYn2dRpkEjqPEdRKzeD4rTxbDRcQ1lZjjSr0QZ9nUG48xsQeoIPVRDlfTLDsVrWI077AsV/DeEUaly6OW7tKcA3VMGREwPaN15ZiZLSdoxhpvCjf3Cq+HYnZYph9O8sa4rUnjQxBHiCDqCNiDqFacAQs1MNWzna1MQyZe4baB1S9xPCr/AAyzoAQKtepRLmtLu63Sk7tOIHnrr4Xy9g38oMyW2EfhXDMK9vzfzzFK/sLenytLu2+DExA01JAXv29t7i7w+rZWlYULxjhc2lVznBoqMIcA7lIJaSIeARzNLh1Xk7jLkO9ZiF3xEwuza3Dr2vGLWdJzqj8Jv3AGrTql2pa57uZtSA087YAa6mXf0nwRzHTomvhbqxdXa3364+/p8ZZ6yPGeJOD1WzfkzJ3nw6ft6/P4VtXGbDMGx7hzlf8ABWfsm3NXLmFuo3NvTxVj6tw4MpCKLWg82tM7x0UXC3LOS8uZSt85DOGTbrN9WmKlnaYxijLehh5PzntEudUHgQI6QRK89pL2OnkevTwk4Ob18ube06y22y/C2/27PP3mem8R/UXbmce/azpn54/y2XP1LEqef7+ri+Y8LzBfV3CvWxDDLj29CoXCYa6BsIEAQIhekuENrWtmcN8JuAaV5ZYDiOJ1qYEgULq6pmg4uGnbAceWZHLqAuD8NMhMzJe1cy5jq0sPybg721cUv7nmDKgBB+L0+Uhzqj5A7Jkcw+cWNd6oyZSxe4tMSz3mW1dZ4xmAsbQw81HP+IWjBFKlrqDBdUdAA5nkwNl5zxdx2ja4bTwumy3R39Ot03TJjt/ptt9vy+8fX5Dw2rXu6t/VP9Xb5Zlt+8knv19m3U6nNTmBB1Va8rCnRdJA08UXVm0rfcSFpubMzWmE4VXvb66pW9Ciw1KlWq4Naxo3JPQL+UvdsDxDznh+WMsXmL4lXLLa2pmo4N1e7WA1o6ucYAHUkJ/AnJWKYBlW/wA5Zsthb5nzPVbfXdE72dGPxFqCduRpMjxOuy0zhxlu+4u50tuIeYLe5tsl4XWNXAsPuaZYcVrja8qMOvs2yfZtO/eXoOs88gGwOsbrUghqOknz6qAlSPPvUUzOkIdy80RumSUQTKGDjugidwgdDB06haTBADont7yYOicNEVqHEjK9zmPK396L78HY1aVqd9hd90oXdJ3NTLp/ybtabx1ZUcttyNm23zlkqzxqlT+L1nc1G6s3GX2lww8tWi/wc14I8xB2IU/IyrRcxwBnYFcsxuhifDbOlxn/AC9htbEMNveVuY8KtdKlZrRytvaLNn16bQA5u9RjQB2mic4HbjsmP1YVTwnF8PxrCLbFcKvaV7Y3VMVaFxRcHMqNOxB/t4HUK9oQsjXcz2bMTyw7CqlWlbsxShcYNVvajgBai4plrHwY5yagpsDJEmoNZ0Phuww/CcIz6/Cc90cTo2dnWq29/Swt1J1wyowObDC4lhh4EmYiY6L3teW1G6tbjDbp9WnQuW8ntKbix9J3R7HjVrgRIcNQQCvPnFThdd5sxtlzY12jPLW06F1ZXdZlFuOMYwNF3al3KzmDGTUpiA3lO0NdV994N5tt8P5+H3tXl06p39r7/Cdet7S497Xk/EPAa9zy7uiZ1T09/efG/D1zfg1viNxB4U51yTheGW1rnKje4JYm1w11Rls2k88rGg1ocSfkx3Y6rC5PzJwhwS4wjHL/AAfN9vjeH+ze5thc0nW9eqyJceYh7Q4iS0GNY2XN8Qw3EcIxKph+LWF1YXlKPaW91SdSqMkAiWuAIkEH0IUVtbXF5e0bOzt6txcVntp0qNJhe+o9xgNa0akkkAAL+h7XKNjRw34OjXq8nW/6vS9/pe7yevj93VvfiatM83y9u31bPxIzoc/8Rr3M3xBtkysGU6dEO5iGsaGguMCSY+7ovTXDXArjAsy5aypd+yqVsrYBWuL+oyq1xoXN9XFT4u5rSQCxtN3a5jzBwIAB15JkTh+Mk4rZ5ozzZ1auOMdSuMBylbVmi9vax7VOrVa0k0qTS0zzAHmYQ4aBlT0PlPAb3LeW6lHGMRdieYsUq/G8VvXfPqEAco6BjWhrWtECBoGjReK8Vcy4fRw2jhOGv5NExMdc3Hl6X1mnTbLfW2esuPSck4Pd1b2re3Z+bV1vyznr7W3H0nxjYaBJoBx3OqFV/KwmQPVB1RtKmAdBstZzPmKxwbBrjEL++o21tbMdUr1qzuVlJoElzj4L+ZvaNf4hZupZZy9XxB9IXNwCKVra80fGKzjDGeQJ3PQAnopeFOTrjLOUPwni9V1bG8SPt7mo9sETrEdJJ5j6gdFqvDzL+J8Rc3UeJWZbO4tcv2T3DAsLumFjqsnW6qsOoc6AA091oA3Ll2itULnR03WpBCe+TOqSaJ5ynIB4rU82fkb1tnzlqmbQBZVP7dFobVw8J/uZYOI2pOH7bltLe6tX4cdrhjhJP+bd/wAxy2nYqxz9TlG5wGgR5igGgulAwiBMqT2YRLQRCMx1TIbPKkHylIchy667KB3IN5CjqAPpPpnZzSFIhyyZQYTD3e0PLEFrSHDwIMfcsk8xRhQuosoYk57G8vtGy4DqepUtT5MLGp0ise+tQxF88asvU47uH3z/APkifrW4HdafcMa/jrhhLQXU8Gu3AnoDUogx9AWI02tzpACid3nKQ7BMO7lpaheICgPVTv2UL+qaWMoXaFRk6KRygeYWhHU76q1NlYcSVXqbIKdXr6qrW6q1V3hVKx1VgpV++sVddVk7gnVYq6J1VGHveq1u+6rY73r7lrl91W9KVqeI7H3rVrj8oW04js73rVrj8oW6zUYQO6IQO6I9YfBslvCK5cdziVT9xi7DE6rkfwcWRwWcepxKuT+yPuXXZAWKlFxIOyw+JH++dIf6Mn61mHuELDYjBxalI/yJ/eXOtRYc0mzpntT5FUauhga+avvP8za0GNDB8fJUCwtlpbALfH6VnDciHeB1S7Q2O2ykq8rSXSZ7unr/APao+aZcBELUWRLzkENJkDQpPpsr0eWqwAwWyOii5iKvMQDvI6J7Xnl5tD5FMKwFzhV/hGJvxbBKlOnXeAK1rVB9jcxsTHdf05wJjcOgBZbBs1WOL1TZlj7TEaYmtY3GlSn6dHt37TZHpsr3P7QAVNWeBWAzDlXDMetGULqiKhZUFSnVa406lB42fTeCHMcPEFZwlrY659oA5hAcDIcDsVgsRwsX+MUsYw7E6mA47Sc2bmmC63vWtkCnc05AqNhzoBIc3mJa5plazcUeI2BWzX4ZiVjj9FoBdb4q32FeP6ekCCY/OYZ6nqoLjiCbOxNXMuVsZw1zXcriymy6pg+IdTcSRp1aFvb3dW1q82i4+DlubencmNUazmThFhOJX/xnHOGWJ2NdrWh1xke9tzb3TuUAl1vccvsAOUEBgM8zuZxIk0cG4S5ew7Fra9wjhTnLHKwqD8Rmi/tLS0pQebnPsuZzzLQOQtLSHOkbLY28Ysl27fxeY7q0B+Z7GswfRyqtd8cMnlkVM1XVUHdlOlWM+4NXoNPiji9O3+Fm4/8ANqx++f1+XR8q8j2Lq8+Ovy0/4x+jZrXJ1V2I2eKcQsRtMQr2VOmLHLWFMdTwuxLGlrXNpGeZwBdDn7c0AQGxs1fEOes66u3hro0HRo8AuM1OM1K4BpZQyTmbHrgxymlafF6Wvi+oR9ihZhXHLPLizE62F5Fw9+7aA+O3xB6Cew0x1Xw+I4rc4nVLuen2nyj6ezw2jZl8vq2jiDxXy5k+0BxG/m4raW9lbtNW4uXTAaymNTJ66DzWpZZ4YZm4r4ta5n4sW9XC8v0Kzbiyym2pzGsRq2peEGHdCKWwO/nvWQuC+TMiX1XFqNtWxLG6+tXFsUqmvcuPWHHuA+S6K+seVoGgiIC4yOyf8XRostaLAylSaGMa0QGgdAPBVajvDXx9E1z3RMlMDx1mVoAkkodZTjHQJpOh1UoA1dCAgkHp0RiCXSgT2BGgCUEFNOriihBhzh6e9ItJg7Lgd5TxoN00OA08ERMA+SqJAYdJ3Ta9vTuaLmPJGk6aGUByxICc1xndBzCtl3MfD7GLzH+H9GnWs7qp8ZxDLVV5p29xU+dVtnai3rOGpECm897lJ5lv+T+IeXs5Wbvwbc1Kd9RaPjWGXdM0bu0d1bUpO1EHSRLT0JGqyNQMewscJWlZs4a4BmutQvLmjUtcTtTzWmKWVR1C5tj4sqNhzfMTB6grNg6RUNKvSMkarD4pY4filnTssdsvjtCnUbVoV2ktrW72mRUY9vaa4GCHAghc0N1xgyjyNpOw3OlmzQtuj8UvCB1FRoLHGPFg9VaZxqwO3HJmTAMw5eqzDhe2RqUwfKpSLgR6wrp1atFmrRcWesZ16NOqXTqmZWev8o3982nSOZMu5kt6DBTtqGccIp3lW1AEOLKjTTeeaG8xeHE8oM7zBaZNzBh1y2vh+M5DynV2q3WXMApsua1PrSJqPeA0kNJ7JMtGqpU+LPDe7bztzbhTfKpVDD9DoTavFThvbt535swj+rcMP3r6Gnm3ETR5LjHtiftjH6Px3l21nPX73P37tlwDLuAZXuKt5hDLrEsXuGhtzjmK1HV7qtAAAL36wAAIEDsjQrMioKQdUqPc6odXOcZJXMH8Zct3DzRwC0xfHavzW4bYvqT/AFiA361XoVeL+cboihhdjkrDHD8pvni7vHD9GkzsMP6xPovw7u9r3tXn3Lbfev1bW1p2pNOiYnwbRnXiDgWUbJtTGL72b6p5aFtSb7W4uHfm0qY7Tj9Q6kLVMAyNmLiPf2eZeJdkcMwShVFxY5Vc8OdUf82pduGj3DSKc8rSep1G05R4YZbyli9TG3OuMYx6uIr4zij/AG9w79FpOjG+AbAC3c1XGZJMrEdEhe1jGsYwU2NEBgEBo8AFWe4l3Kdh1Rc4piZDgRshPYIQSQEbrVc2fkb/AH/YtqG61bNn5K/3/YVobTw5JbwywmP82/8A5jltEklazw5gcMsMBGzXj/iOW0wDsrHKkkhB8UmntapSA6Z0lIAlFzvBMlw6qFPI6jVESRsgNpSJhFFNmHGUeceaRaTqgq1tcQGnzPvKFU9lspP/AC7+qPvQr7geSxr7OmlAe+tR73HWiPzMArn6bil/BbctRtiHccrqPmYFGvncD+CzGm0O2Ca6ATKedlE9XBUbyIULlI5MO6YZQuGuyhep37qB600rv3VepsrL+qrVNkZU6u/vVKr3yrtXvwqVXvlWClcdVirvc+qytfvwsVd7n1VGGvNj6rW78jVbHe933rWr/r71vSlapiR73vWsXJ/HLZcS6+9a1XE1lazUYITHOh0KRrQU17NUR63+Dh/7EGE9b+4P7QXW4B6rkvwdKZ/uIUI0/n1x++utjTRZoDhIlYi+H9+Wf0A/eKzRAhYbENMaHlRb+85Yqzumf+S0/eqLzu4bjYeKv1hFm3ckdQse4dgeeshR1MHZqDdw2HvKYAHakw3lkT4+H2p8EjxPgmyDT5mwfA+quA3QmXMJbIMFHT5pJHmnOIDSQNHageH9pTHvPKRGmunn0+9Vk8PgQnPq8ztY1UUjQwf4Il8mGP0KmRLzBwJLQQRB81C+hQI5Q0AbmEQXaNLgCdPJIuEuBBIB0Oykhljq+BYPdO/nOH2tX+koNfP0hRsy7gtuQ+1wuxomdCy3YCPoCyZcOWYTSW6SdesnZXGQxlFrYbMDZSS1jYGgQnUDykJHZXAPNrCRcmFwB3kpAjX0BQGQRvqm9ZSnWISWcBTCQ6JI6dFZA07gJvhEpx0AQ2MaqWrBIgwkdWwmxAgfWnAQIlWFDlQkgHTZOJAaTCBkEEbjWVUAGToCiDBHmkC3nBAhAiGjxGimBLzDxS5/BMhLQJUyLgHiHKCpaW9RhY5oIO4IBUpdqko2wtfJ2WLupz3OB4fWcdzUt2H7kKGSsqW1Tno5ewpjhsW2jAR9SzeycCgFKjRoUhTpMaxo6NEBTB+mijGpRVwyc4yUJMRCWiUjZMHcjulCaTqnnqqZCEoRSTCZMJIJWs5qA+JknqtmOpMajxWt5pg2Z9UVs3DwRw2w30qf8xy2po0harw6M8O7Gehqf8xy2oxGiscr3OJjRNd3UmnxRTKmho8VIAIQ0CYXHogcdCkmtMnVPKWgIjZBJQU3a4k8eQ+xCvq+PAI//EqvuH1I1gOb3LOpvSrHRanh7CeMuMVdIZhFuw++tUP3LbiAtWwtvNxSzG/82xs2/t1is6Y22I7KJ6lKherlLETlGTopHKI7FJUMcZCgepjsoXqtKr3aqrUcVZfuqtTdGVeqe17lUrDtEq3U73uVSqZcR4KwUa/ynuWKu9z6rK1/lPcsVd7n1VGEve6fVa1fnQn1Wy3vdPqtZv8AulbnRnu1TEuvvWtVvlitlxDqtar/ACyuWaDeqDu8i3qg7vK46D158HfTgbbHxvLn/mFdU3K5V8HyRwKsCDvc3J/4zl1VvcCwE5xBWFvyTjX/AILf3nLNEg9FhcQ/w0Y/zTftKyRcrgfFIB6aSqJg91jhHUmZV2vLaDXTuNlRce0HNBGhkTJPp4KR0iMgGpBLvINGpKjA/OMdN4A+5P5zzEEmTuRpCbpA5Z5TET03VCaCGRBPv0UZMO55JIEmFISQwkdqDrGia4mmwFu4JOnuUtDY+c0mJRBIAgCB0OnuHh/1QkCQJgifTzT2kTzwNSUlDC0SRMj7EZlg2HTyTgOxzFon7pRFM9dAIHQ9N1RGTOvVIkEkQCehT/ZEDTx0n7U32bgA+N0DDzNbPKT4DxS8QfqTnCXANMiNUDv9qCMsDSB0SGusEKQzOoA8kBBBG3n4IG7O84kIABnZGyc7XUjUb+aAEDZAdwmEkO3ICeAU17SVLQ3mkJE+Q9UYQgaQI8fNTu0RdptsYKQOgkjxSgzJhB24HgtMlBcdyBEIz2oG/VIGG6hLm0QAxOiCR3036ogGEAJkp3NpBTCCiAT6oFI5UkeQwlymFMBEg7J4B0TQwgqQdFQkp80SECESlpypR5JuvtNNoRJ7MDr9SEIO7cDaE6U0IopySHvRjzQhq1rM/wCSu9Vsq1rNJizd6oNk4dkN4eWgH59X/muW0gyVqnDkc3D+28qtYf8AEcttDIKOV7j4JOMBImCBCRAKEAOnRPDQmgABNLiOqKkgAJpclzJGPBEyLdU2o4NbzHYaogQorgEhjQd3a+iLFek4VrmrVAIBIifRPrd73JUxFeq3wIH1JVe97ljOXSRD80krWsFM5/zQ7p7KzH1VT962QnsELWcC1zlml/SbRn0U3H71JWmdcDKiIhTneVE9XLSF26hcpnKFySso3KF+ymcoX7KsqzlVqq05VaqCq8jn9yqVe+5Wqg7Y9FUqd93qgp1+/CxV3ufVZW478rE3WgPqtSpWGvDAd6rWL8iCtmvNQ71Wr353C0jVcRI1WtViPbLZcRGhK1quIrLSWA0jVI6lNCKI9icAqQ/uEYS4z2qlwf8AjvXTdjC5rwLlnAXAyPnG4d9NeoulNHM0ErIdI8VhMQ/w4R/oma+GrlmzusFfn+/r/wCib/5llrROsXLoxasMT2Qse4RU5Z03MrIXJ/mrJGnLusc/fQEHz+tStfBG6Z0PKP7aJEkkAOBGgTokSd/BNESRtAmfeqGz2JG26XQbz9n9tUuhkcsdEhtr46/296zegboGns9IUkn2XMO1sCG6nX+31IRoozU5QRBMid9kEnQh5BE6Dy8E5z2gDteRlUn3BI5nbekLVcc4g5awHFRhde4uLzFeUPGF4bQfdXZB2PsmAloP5z+Vvmg3V1dhAadQNkRVY5uwPquXuzhxHvnl+FcKatC2J7DsbxijbVHDoTTpCry+nMoX544mWDwcQ4VNrUZ1fhmOU6pH9WoxhVyuHVX1GkSY+jr4/wBvBROcHbcxb1O0rndhxey1VumWWOU8RwC7eSBTxOgWNcf0XjQreKF1b3luK9pcUq1I7VKTw5v0hTJhcNRnOCQAJkwEBUpgkNHKCq8EndFw6HULSJjVbtoPRMfWAaRuovegdUEhujM8qQuOaRywT1UJARaB10UwH+217u6PtY1j3KPl1RITAd7UoF8mTvsgmqiQ1JG6HOmJIJOdOFQRCg1lPA8UEstgb6Itc1RAHopGs01QPBnZHbqoy4MB/itIxXi1kzDb+pYW+J1MYvaZ5X2eDW772o07Q72YIb7yFjNyN+EFENXNf7pWOVBz2nC3N9SkdnVTa0Sf6rq0p7eLItHD8N5JzXhYGrnvtGV2N9TRe77FrI6RypvKZWAy5n/KmaS5mDYxb3FZvfoh3K9vkWGHD3hbQym2q0Oa4EeI1VFWNSfBEdFI6k5ri0n6kyIQNI8AkN0jvukd0CKXKUfnRokgYVrmaPyMlbKYha3mj8jd/bxQbFw0I/ufUNf8vW/5hW3rTeG/+IFCP8/W/fK3BuwRys6kWygBGycD4ps9pWKJ1GqQbpoklOiYAgEoxCSSoSief5wweRKlnzULvykfqH7VmzoQxn5VW9R9gTK3f9yfT1q1T4vP3IVY9p7lz9HSKrz2T6LXsvh7sezI5zuZpuqLG6bAUQY+klbI8dl2nRa5lzW9zC/qcTA+iiwJI1ejOkaKB40UyjchlXcoXaqZ+hULloRuUL9lOdlC8BGVVyq1VaqbKpU3QVqvfHoqdTvu9Vcq98eipVe+UWqlf5RYm72PqspXn2ixdzsfVaiMJed13qtZv9QYWzXg0d6rWr1uh18VuRnGGqYiDyrWrgfjVs+I7FazW+VcqlRBKTqntA10TSQHnREez+CNIDgHl06606rvprPXQ2ghsLQeCo5eAmWR427j9NR5W+gnmWQ4aLA34nH6n9Gz7XLOVJjRYC8dOYnt8KbPvWKs7sjdAC1b7hr4rGvA5iB83aVkbtzfijdy6Jgb/QsbMmSNRqSfoUkbNM6mTv4oAgkP3js+vl9STnHlIGwMbeHRDlnXwMe8q2gF0tMmSf8AqnNaXPA8U1rSaurYCT3mm3mYfIc2pUvVcI6tXlcA0GCN4VRzyNXEgTAHiU92rzpK1jHrS7zNjltlC1uatra16Zr4lWoaVPisub7Jrh3XVXNc0u3DGVYgwQVim3OO8Q8TNtljEquF5Zo8wuMZo0wa168Hl9naE6Bg15q5B1EMae+N2yzkjAcqYS7DsDw2jbUKlR1es4S6pcVXGTVq1HS6rUPV7ySthscNtMPsaNpaW9KjQpU202U6bA1rWtAAAHQAAADwAVtwAGqmWVH4pTDdWz6qtWtKb28rmgjzWRc7ooXEOB120WYNSx3KGE4xh1W0vrOhcW9QQ+lWpiox3q06FcUxjAM48LL92L5Jfc3uDB03WEVXGqaber6U6uA/NmRu0/NXpGoyWkRKw2K2Au7YsJh24MbKwapkPibgOesPp/Faoo3hYHOovIJdpMtPzgt0aAV5Rz1gtbh/xFoYphZfZ2eI1nOYKZ5fi90Jc4MjZrx2wPEP8V3ThrnhmbcENK4eBiVs0Cu0HvjYVAOk9R0K3BuxbBQgwSOglTEGS0jY7pg1AdtOiojGvpEz4p3KpAxziBBPQJwYC0iB70EPKRHM0jSdUnDopAyOz4dYR5QekoII8kCFK5kN5naDYSgGHmggoI+UpcpUrmQRAMDqmlpkoGgKQNKTWBxBJ6TCshreWNEoipskarC5wzdgGSMrXOPZgvWW1pQABJ1c9x2Yxu7nHoB9y2CrUpW1nUuKrmsp0xLnHSAuJ5Zwupxp4qVc64qC/KeAXT7fBrU6069yx0VLg9HcpHKOnMD+YFkDDcAz3xkrnEc5177KuU3kG3y3aVDTubpg2dd1RDmzp+KbG/a2E9awHJ+Xcs4RSwvAsItbC0pABlC3phjBAiYAifNbJQtqdGiKdNjQBsAETAnQaKYaUDh9F2vIFBcYVbVWBrqYgarKyI2UbxI8FLpZcxzdwzwLHarb6pQfQv6WtG9tD7OtTPQhw108DotOw3iLmjh3mm2wDPlRt1h91VFDDsdAhlYkaUq42ZV00OzuhnRd2fT8QtRzhlXDMyZfu8JxOyZc2ly3lrUiI5huCD0cCAQehAWp0ablYXtni+HNubZ7TI1hQvYW1XNIiFwrhlmTFco5musk45eG7r2Th7C4dobq2d8nUI/OgFrv0mk9V6BcKdxaU7uk4PZUbIJGq0yxx70BI7yk9pHqidkAlFMJhFp0QEbLW8za2Tx4FbINitbzN+Ru8ygz3DM/9gaflcVv3ytxWncMv8QmH/Wa375W4oxQdqEmyDqikrhCSSiUpAGpCUJIdEhqiN0gaVHMXIn8z71Md1Afyofq/epqsJEdL5Sof0ylUMuJSoaud+u77Uqm5XN00xBUMUn+i1zLA5hjbt5xWpr6NaFsNafZmBuFr+VYdh+JPboDilx16gx9yNYZx3dUJKmd3VC5T0Son66qu4GVYd3VEQk6Ijdsq71O8KB61lpWqat0VSoFcfoFTqpGVWoe37lUqDtOPmrVUdv3KvUENK1BQuB2/csVcAwfVZa4+UHosVc7H1VGEvBo5azfCGlbPeDR3qtavtlqM5aniOxWs1RNZy2bEuq1qp8u5aSmtBG6aWnmlPQI1B8ER7V4Ot5eBWV2/wCpj63ErehoVpPCQRwPytpE2DCt2WL1BOy167j+U9Qnblpj7VsJ3WvXo/7QVj5U/vUGQu2j4rTaZ18FjizQEDWNCshd/k9M9R/BY4v8AdOvmjoZylwOusoco5/GBHkSjLtez/0/6pNkQSNgpQgC3nLRAJjRQXZAoK4R3fPwVK81ZJUaUwCA4zBjQlDIGGsbgtzj9UON3jF0+8c4/NpD8XQYPIUmMMfnOceqZdyMGvXDvNt6jh6hpK2fBqFO3y/Y0KbQ1rLemwADoGgBZvdJ0XNgqd7e29tSdUr1qdKkwS+pUcGtYPEk6AK3V0AAErhXE+4usd48ZEyJXrOGD3D6mI3dFphtw6kC9jX+IBpnTbtE9AiNk4y5pxjLHBvFscy3eC3xCh7IU6pptqcvNVY09lwI2cdwsvlzMtF/DzAsXx/ELa2q3dja1Ktau9lFjqtSmzQEw0EudAHiQAsJxcy9jOaeEWLYLgVoLzEa4peypGoylzxVY49pxDRo07lTWWV7e44UYflHNFlRuaQwuhY3tuHy1xbTa1wDh4Fshw6gFaG9NqNdt4SoazJYY6rjvAXEr6hb5oyLeXte+p5YxR1naXVYy91BxeGtd5g0if60bALsroNMrNmBx7jPlpuOcOsVtWAC6ZRNzbOG7a9LtsIPnylp8nFcd4S5hr4fnHCL1jyxlwWUqoJ0LHgSD74K9J5rY2paVWuEgtI+peUeHdAuvcKojtO9oxonydA+xb00ez+1BB0PL2hvsnua6OUkDp6KraOeaDS/Q6yfPZXBtzHbRok7k9T9H1rVC5SHmfoRIaGS08o6JOPK1znbNGpPVOdyseWktcYggFQDma2TAJI0EyFBUrUWtaHVANNIVPG7m5tcDuq9qwVKtOk5zWdXECQ336D3r5s3vHrjU/Eq7rzOmLWdZ1RxdbmKQpa9wNAAAG2yJa+mIr0qnKAZgzHh/bRSzoRJOvVfNDC/hAcZ8OxKlc0c+39zUY4ObbV+S4ZVgzylhaSQdtNddCvo7gF/e4plPCsSv7E2F7eWNG4uLN4h1u97Gucwg6ggmNfBaJWReNgYn7kg0mSfDUomOad5TgNPXosqkosa4BokAmGnqrNGm2JHajQ6dVWZpyx4q7R3gbgR9IUyOcccMXu8K4aV7HC3ezvcSqUrC3LTqalZ4Y394lbzlDLOG5TyZhuXsKoMpWtlbMos5fnQJLj5ucS4nqXErmfGXmq8SeGFo5vNb1800XVR0/F0nvb+0waLtTGgUmx9Cz6rlUuX+ypOcOi86Zj+EHnew4h4/lvAOGL8co4Tdm1fcW1as9xESHPaxhDZ1geRXoy5ALHAxqOq4JmHjRwhyPnzG8HvG3driza4bf1LXCnu9tVDQZNQd/QjVVGt1PhBcVmNJbwRxJrvzYuf/pKhW+Efxbpvj+4nibvIMuv/AKCxvEb4RGA3eH4Xe8OcdvKeK2d6K1azu8Pe2ld0eUh1OoT01B0IPUGQF3DJ2ZLfOORsNzLY06lChf0uf2TnGWOBLXNnqAQQD13Wss5YjgnxexDiphuOPxbLjcCvMJvBa1KAuHVC6WzJDmtLSDIjXZdPumzSnxXBeArGUeIHE4NgTmCoSP6z13p+rN+ixa1HBuK2HHCcyYLm21aWG2uhZXBb1pVgS0n0qNA/8Rdt4f3n4QyWWPqc7qTyN9h0XNuLrGP4d4u0tktpU6oPgWVmOH2LbeD1YnAqtBzgZaHTG5H/ANqsa9Mtuqjtn1URPaVm4by1j6qo4HmWmR3KKQBSjyRMjs1a3mPW0d7/ALFsa17MmlnUPjP2FFZvhcebIIJ/71W/eW5ndaXwtj+QP/33W/eW5qxzJCTKKBHgqCmOb4IgEJ+hWQGjRB2mydp5pvqrQgZCr1CW3jPAghTuVa5lr6To3JE+5TV2WHW3ycneT9qFTvn1StvkWpVO+fVc29KCrIov8IWuZPAOX7xwB7WKXbtf6Vy2OoJpuatbyWD/ACSfUgRUv7twjw9u9HRnnd1QuUztlA7YqejFhju6oTspDsozskWRG4Ku9TvCgfutis4kmCq1Qa+SsO7ygq973KZTClW0eoKjeyT4qSrPMN9kx3chaiMfcAc4WJutCYWXuO+Firoa7KjB3Z7L1rV9sfetlvO45a1fdwqxOzVMS6+9azU+XctlxE973rW6nyzltmmpJJIj27wqZycE8qt/+51I/S2VuB0WrcNafs+D2V2//cu3P00wVtJ1WYlPJla/eiMdqnyZ9izxPKFgbvXHa5Hg37FlqLly53s28vQSqPKA0T2oG8rIV2zTbDZI21hUHOa6m5oHWROiNogHOqVCAIcebw+hFon5gGkwD/bzQaHQQ0EzMCemykAZBJJDt4G4Pgp1C5gzlMadQFTuSDTB8T4K0PnOe70gd5RVmg03BsnTRTC5UmsbUa6k6Ie1zNfMQs1gVf22XrJxPabSFN/k5vZI+lpWEmFLhdz8SxZ9vUfFK7PtKYnRtQAczfeAHeocpS1stQ9mfNcs4g8P8wZgz1ljOGV61jRxDBbpxqC+e5lKrbvbDxLWuPMOURps5y6VXureha/Gbl7W0+dtNgLg32lR7g1jQSQJLnNAnckBcT4pcd7TKWYH4Lg1ra45jNBrW1xWfzWOH1m1A7la1oDqtQRBcXDkLWxB52r6XLOVcRzDc/D4fTm/z17fz1r8HG8ftcJo8+5f5/l19tGzFk25Zd1Lmk6Wh9pRdXBIMHVgdsQRt0WOxSk40a1ng2IYe/Gvi5r21hiDzQLjqGucILgzmBBPL0PgvGOIcVuJWJ4lUvrnPOOsq1I5m2t2+2piABpTplrW7dAJMk6krNZY4350wUOssdrszZg9Wo19fD8c/nPNDmOltR0ua4cg5Z5mgku5SV7Dc8A8Tp2/Np1y32/xmfvjPwef0eKtq68WWT3x/bP+fq73wd4f43kPKF4M08j8wYrfVMQv6zHczXOdoGgjQgAF2nV58Auiud+LK5/kniTg99kmjjTMTq3GAtrMt8SoYncB93gdao/lpzUgGtbkkNa90vG7i7tilu2Lu+IBzXvERzMd+cF4njeB3eE3Lo3Ji5x9vS/ztizpY9Jw3FaOI0zVo9ev0940biHjDMLyxiOIVNGUKD3mesN0HrMLhHBrB3XOaMItX0iW29P2tUnpytmfp+1ZzjTmZ+KYhbZOw+oXvqVGXF62m6ZYCHU6Z8OZwDiOob4HXovDHJ7suZf+OXf5bdtHM3qxm4H3r8sfqdDoQ1gY2YA6q0HTB8AqbCeminadFRP7QgteNYOx9yIINPlED0UBd4JBxhBJWaHtLeUQAdPVavfZLy7iF2K93hFnVfMlz6TXE/SFs5cCBoJTez5INctMl5bsrplzaYJY0azDLXsosBH1LY2w1kCYQACRJ8B9CuRLTMunqFIPDoq4cnB8KCdrnBzQNlcoVB7QidwsYXbeqnpvgtMqYGkcarepSyxheaKTATl/F7PF6jo2pU6obV+hj3E+QK6rQqMq0Gvpu5mEaOBkEeKwWKWNtjOAXWH3VFtalVpOpVKTtqjHAtc33gkLXuGOKXllhFXI+OXTbjEcDayhSuJJN5abUKxnUv5RyPP57HH5wUabxdwKbp6hc5wWvl7PeYcwWlhgAfcYPfOsb24vbFjadSqJBLHwecDl16iW6QV0p1Nt0Q1xhoInWJnp7/FcX4m8esKyFi1fLOTMMscRxOk5zrqq8xa2tY1OZ7S1kGpUMv5u0OVxGpPM0fv5dyziOYbv4PDac39J8bf58Or8PGcdtcJouvdvRnM2cGcrZqwmytr91Ohh1K7Fa7o4TYAPuwzaialMczGcwl3KATAEjrsNPD8u2de2wSyxixsK7aDTb4ZWYLd4pCWgtpmHcsgiY6FeOsQ4rcSsTxKpfXOecdZVqRzNtbt9tTEADSnTLWt26ASZJ1JWYy5xszjhNJ+HZhq0s34JXeHXOG48PjQfDmGWvfLmkcnZnmaCS7lJXstfgHidO35prl1e0/tmfvjPwec0+Kdq68WWT3x/z/n6ux8N8i5myXxAz1Xx6w9jb4nivxuzuabw+nXY41DII2IkAgwfKIK6q49gkeC5XlTiHZYZkdmaMHv7nEso06jKGM4LiVcVrzAX1H8rHUnwHVreSGtBl2gIM87WdOxGvaUMOpYha3DK1lc0xVoVWu5mvaRIg9dCF47mHLt3g9Xl1zpnH1npfa/pZZZmXL0fCcbo4mS6e/f4Y945XxavqTMnXVqXS+9r0bGm0dXOeHH6GMeVvXCOwq0Ms/HKrA0VCQyT0/sFybFrepnji5b2FpW5rPBiQ8t1abl8cwPiWMAHkXOC9D4dZ0cLwahZUWBlOk0MaB5CP7eq+fMv3QrkguLvFVj0HVGo4+1Bjomqxk4bJIcxSCpQdvC1/Mn5BU8h9xWwES6fJYDMjf731D5fcUGV4W/4hu/2yt+8t2A0WkcLj/2Ie2P/AHyqPrC3jZI5+oQU1zoMFOLoUbm+0MgpmpgQ8HRPHRRCm5pklODzOquVOdpqUmmQk7VqDRDdVLfYEiVBeNLrUlsczDzCVPzdFDcGbar5MKlySm24i3b4oP6p1D5BqbU3Kjsr1XBrO0CZ8FreQnc/Dqyqn/KVK9Qe+u9bJVcG0XOMLXMgtI4WYJO5ty76XuP3qZMs87uqE7FTOCidsUsELlEdlK5RHZSRpG7VV3qw46qu/VXqyrv2CrVdPoVh3RVqv3KinVHbhV37nyMKxV76rPPaPqgp3PynuWMuu6slc973LGXWgVjLBXx0d6rWL4nlK2a97rvVaxfjQhbiVqmIfPWuv+VctixDSfNa88fjHLTNpiI3ShNfow+iI925Cpey4UZZpgyBhVt/ymrPh0aFYfKEM4d4Awnu4bbD/hNWYmXaBZlD37LA3U/hmtH6A+pZ93dWBux/fmt6s/dWSVbuO1bMJ23WPLvCd4Ou6yF0D8WYCO6OYLHSOXQ+W8rLrgi6BAdH9j/FBsNaWEGdDp4f2KLdBGsnaEtB2gdjEjZaKM8r+yZb0JhNeOZxcSdQNv7f2lF3XXXXogXbgFSqp16fI4EbFVLylTr2TqdRpOxaQYLXAyHA9CCAQfELKPpsqANeJ8lSuB7PlLhoCPtUGI4o5uqZA4a3OLvdz4hSpNtMOqlrC117Va4GoAWu5XU2Ne/WGuDi2TIjybw8yPh2d8ZNhiGbbHAnOrUregyrSdWrXFSoSGinTBEgEakkASF6B+EvSq1uFdenSms+3xu2u6zKfaNCi+2qU21Hgd1hqAtDjoTpuuKcE8o5hzDxRwvF8Hw/4zZYPiFtXvqvtWM9iwvJBhzgXaMd3QdvRf1bw3p0cLybd4nRr8mq/wDi6ekmJ16evr63p6PAc3urf5ho2dWnzT26+ve9Pl+jWs+5U/kPxExLK3x/4/8AEnMb8Z9l7Ln5qbX93mdHejc7LecrcCb7HuGl3mzEsfZhVSnZ1L+3w823talag1pLah7beRri0gGDIErM8ZctXWA/CEOds2YJUrZTu8Qt9aVSm91y1lJnOwM5w4dxw7UDzXSMjZpyDnGtn/HcNqZtPtcMDb6nftt2to24ZUDads1hIbA5oDtNpmSV+3jedcVOX7O/w9znTpurVJLM5kun2lzbnp07evT8/Dcu2Lxe5tbsx1smm2zp1svvfTHv3+fnbhVm+2ybxJtr3E6dKtg14x2H4pRq0w9j7WrAfzN5XEhpDXloEu5OXZxXojNd3mDB+BGK2OGWpvMZyziH4LpfG6gcXUHPYKFR/J3yaNai8gRJBnl1A8o3VtbXmZq1nlu3v7i2rXJp2FGswPuajXOim1zWaF5BAhvXZe2sOqUbjH+I97RuKVe2/ClvQa6m8OAq07W3a8SOrXQCOhBHRfL8c7G3Zo3ZMW6c36XTJ9carn3xPZ+3wzuapbo9Jf3lz/7Z9/i5Lw14WPsXHMWZ3m4xGu813Nqal73alz/HyHkPALsDG7DwTWSWiSnjRfzJ7g5uhKkB1UQ3T0EkyiNlFIG6cHCEDyQAlKbIhAHVA+UpTOZAuA1QPS5vVR80jdJoYCeVrQSZJG5QPLtB6qZj4AVclOaUGQo14IJmOqwOYsGq169vjmD1m2mLWfM6hWLZa8OHapVAD2qbobI6ENcNWhZEPhOfWii6SlgxOfs+XWSOBFTMlagLPGbyiyha0A4VBTuqrSdHcrmkMaHP7QAdyRpzLyZw8yPh2d8ZNhiGbbHAnOrUregyrSdWrXFSoSGinTBEgEakkASF6J+ExQr3PATDa1vQqVKdDE6Faq6m0uFJho1WhziNm8zmtk9XAdVwzgnlHMOYeKOF4vg+H/GbLB8Qtq99V9qxnsWF5IMOcC7Rju6Dt6L+o+GNO3wvJt7idGvyarbnV09O069PXpn1vyeF51de9zHb2dWnzSenX173p/OjXc7ZP/kdxOvsofhH478Vq06fxr2Ps+bnY108nMYjmjfot6zTwk4f5Oxqvg2PcX/i2JUqYqG3/k/XfPMJb2mvLdfVW+O+TMyWnG65zLc2lC1wrFL2hQs72vcMFNzxSYCXAOLmtBaZJA0C6xlS74k3OI4pc8Ya2WqmTH2ryXvdbOoudIjkLSXERPf8o1X0OK5xvThOH4nb3p1051SXTNWrV+Xppzp1S2XOdMw/Lscv2/x93Z1bd/1dLZqxJ1741Tp269XnDhVm+3yZxKtb7E6dKtg94x2H4pRq0w9j7WrAfzDlcSGkNeWgS7k5dnFeg8t4djdPh9njhbZ3ptsRy3eH8GXVzy1X07SqfaUqh5dDU9nzkaCC4AgRC8q3FtTvcy1bTArevcU61yadnRYwvqVA58MaGjUuMgRvK9i5WHtfhM8ULqnVa+3ZbWNN5bqOb4uBBPiOV4X4/Gext6tF14xboz9dOrTJ9ca9U+3s/R4d3Nc1Y741Yn1lz/7ZVzh9kqwyjgFC2o0hzAdrmEk+Jcdy4nUnqtwuHtbTNNo0DvpUYrA0weYk+Myoy6V/Knvcoye1t9aRRJEpIgAwU4aoIhEpRr7lgsyf4Pqen3LOnve5YLMZH4Pfr0RWR4Xf4nVgel5U+5bwdlpHDDXKNxH/AHyp9y3bpqjma7dJggao8wlAiTogMyDCDWydUOUpzSBoUBHmhIJhFCO3zIFyhQXRItKoHUQrEgBVrwzbmPED60pDqI/EjyTH9U6h3D6oO7qxXRRvXcllUdMAMcfqWGyI3k4W4Axw1+IUifUiSsnjjxSwC7q/m0nn9kqplRnseH+B0mzDMPoDXfuBQZR4EqB+xVh51ULlc9WlZyi+ap39VEd1ciB+6gep6g7ZUDgiVXfsFVq/crTxoFWq90oqlW+UVap3iPBXK3yg9FSqd9yCnc7j0WMudisnc973LGXOx9Fplgr3Z3qtYv8AYrZ73Z3qtYv9itRlqeIrX398rYMRWvv75WmaamvEsI8k5A90+iD3plunyZMwZkQG2NBo/wDltWWa5rSRBVHBuVmW8OYTq21pCP6gVwgkyFiCY+CwVxrjFx+swfshZtziCsHWM4zcT+e391qguXYPsKYiTE+qx7w4xzRIEbarJXkmkGx2YmZWNMjafWVMOsphEEjoUHOHMT0+xOeNZ1lMJmJB08FUEuMyEiBBIOvimyCQOgRdLSB1QAbkyADuSfLRQ1mGpbhpInXcqUuPMT0nTXQpOk9T6TKmBhs129jimVqj8WtzXwi9ofgrGOQUw63YXD2d3zVGkD2LiX6kBoe5+pYAfFub8oY7kfNdxl/MFr7G6pdpj2yademSeWpTd85pg67ggggEED3JTrPsqrqjKYq0ag5atF2oePf6/WtTxjJNpiGGttaeC2mbss0WNp0sEuago3uFjnDnfFLgw6IAHsnPaIY1rXtaOU+y8MeIf+nW7euZ03vO32z0z88SzHWY6+a53yj+qk1ae89fSfP1x8s49uvTxUku23/B3JTbt735pzXl5hMNw/FcsV7qtSjQ81ah+KeCQXAt2BAOoKzGVOGeUsLxMPw/LGZeImINLalB13YuwfDKfbbpVNbtucA1xiHscHhpbuR/RdzxLwenb8+nNvt5bP8Adqxp+ucPI6eT791eXVifWX9Jm/o1bhHl5+A0zxWx3Bn3lhZP9hgtjzMbUxTEHu5KbabXA8zWdpxc3VrmS3m5HAejcNwm6wDI9phN85lXFr2tUxPE6lOA11eq8vfEdOZxA8mBUsEyvXwrE7PHc5YhaYvj1kw0cOw6wpCjY4RSd8yjTHg2G87hzFrWjpK2ENfVqOr13l9V5lx/gv5d4h5z/wBQ3rZ+mcYnaT7224mbfaR7jk/Lv6XRP5c+t/tJ6T6qjaTg3UQjyK7yDbVH2bZ1kheafbUeROhXPZtLp1CbyalBULZSDYEK4GDqEeQeaCnynqEuUq3yjlkJobJQViDqmFpKuRIQIEKYFUNMJBsFWQEiNVRBCI6KeEoQQEGEi0lhCsIs6oHVbDDs05Bv8tYvSdWtq9I2tdrQzmY1x7NVvOC0FneB1gskAkALw3m/KGO5HzXcZfzBa+xuqXaY9smnXpknlqU3fOaYOu4IIIBBA9uitWsbxt1bntN0LTs4eBVHHMt4JnGyFG9we0x6zYwD8FXbxSr2kvDnOtq4Ae2QAOQuDXcrG81NocD6vwv4hvK9erb1zOjV39/nPT74z7zHXz3O+Uf1kmvTcap2/wCfX7dvZ4TSXc8W4JZQtbt1StmjNOX6bu7ZYllute1aUaHmr25NJ8kFw5ToCAdQVay3kHJeCYmHYdlfNPErExy1bcVcOfheGsPO3s1TV7RcA1x1DmODw0t3I/perxLwf4fn0ea//rZP/Vcaf92HjZyfiPN5dWJPnL+kzf0azwrwenlXDq3GHNGGGthGGSzCrZ72MdiN8TysFMPB5ms7bi4atcyW8xY4Dv3DXAsVy5w6r4hmJzn5jzJdOxC+52hrm8+vKQNBA1LRsXkdFj8GyBfnGMPzPxSxC0vr7D2gYRl7DmClZ4a3mlrWsboeWGtkzowAl8Njd3Va15eOu7g9p2gb0aPAL+a+IudzjNd06cW3vZmySdtM9+vW3EzfhI9jyfl12JLcyT39/W39pPSfNO0wwAmUpTZBCQheTekOO6KE6pxAhGQGqI0QanIzeoHWfRa/mGTY1PoWfO59Fgcw/kD/AO3RFkZThdplO6H+uVPsC3cnRaJwy/xWu/8AbX/Y1bsJRiid4TmnXlRaB702oDKJDyYTDq5NaCJlPb3UvRRA0SJgJsu8EgTOqJkCZKhu9LYH9IfarKrXQ/Fhvi8fxRT6I/Fz5lNI0T6UihHgg5ZdIwmZ+zlDEj4W1U/sFLAmFmT8Kb4WVEf8NqizlUNPI+KuHS1qH9kq/h9M0sCs6JHKWW9NpHhDQplqHOUR1CmcFE5ZixC5pUThqp3d1RO3SdKivU3VdysVN1XctiB4nRVqqsvMFVqncKEU63ynuVOrq9yuVvlPcqVTvu9UFO573uWLuHBwMGQspc7z5LFV9j6qxlhL3Z3qtYxDYrZ73Z3qtYxDYrcSxqmIjeFrz++VsOId0ha/UMuK0zTIlOa2ZHiEApKTeaqG+JRHvixpFmGWrPzaLB9DQroENCjtWj4lR/o2/YncxjpusZDgPFYO4/w5cAfnN/dCz50K1+4/w5ck/nt/cChF+7J9m3QxGpWNJI10WRu+4BsQ1UOZoHaaY2+rdSV0hhHO2SSJ8FGJLJ939voUji4nmkSOyNvsUYIAPLPjqkoGxJ3CG51GpGqLtToJ8giW9nRwkfWqE1vYEuAgzKQJjQTHXb3ppAEGCQBsNylA5IjoCfVACxp1AjSIVN9qW1fa0KjqNQbPY4tP1K9PZ5QmO7qCFmIY7S7LLz2gHR7Gn64lB1zjNx2auIPa3wpAM+sap5HMY0TpEcskT4KRPLFehaMpkuI3OrifpKmJ5Wj6ITiDz97fXlRO0BVQEEbfTKbDg7vaeCcRB0SIJdp0BQNMzAGkTCMQ3RB3Nz6BJ0l0IFO8JAykdtwPVICAiUj180zZpPgnEiCE3XoigNN0XSSiGzS9UiTsUDSQNOqCcSBCU+aBs+acNkCJRGyBSB0SnoNAUoMTCE+G0KUA6uIKgqWoNQVKbix7dQ5pgj0KsfOR6woI6eIY5QAay/L2+FRod9ZEo1cQxysIffljT0ptDfrAlSDdIhPMnl0qtO1ioalRznvdqXuMk+9WRoEklpSRlBJShwcn+9MDU+RCQpw3RTQfNGVUkJ259FgcwibF4/tss6dz6LCY+CbB39uiKu8LyHZVuyet4/8Adat5gBaLwu/xWux4Xjv3WreZCOdp2nRLdNBCcrkKAmmRsE5AERqpeqUEokItIOyR5hshIRMCVXuDzexO3b+5WOYcqr3QAdS9T9iNRKz5I+qa/ZOZ8kfVNdqVludmtZ5MZDxTzt3D6Qs84Q2PILAZ5BOSb5oBJcwNgebgPvWwVBq73LLUROHaUD1YcDMqvUU9ViJ3dUDlO7ZQOKeqInCd1WqDXRWnKF7ZGyuUqq8Ks8dkq08KvUBj3J3IpVgPae5UavfKv1wef3KnUaZK0qjX2PosTcDUrMXA7DvRYm5HZ9ysGBvdneq1jENitovtneq1fENitxlqeIdVr7++VsOI9Vrzx2ytOeruAU9o3nvqTfF4H1qAK3ho5sYtWfnVmN/aCD3xRfFrSaOjQPqUzQCExlP8U0+QT26aLIdMlYGt/h25aRPbb+6FnxusBVIOO3JP57f3QsVqdF285i1sawJE7BY50ezLw4EDY9Po9VkryOSD4BYx3gRodICjUhnLqQ0x69EGw5gg6keEJx0dJPSdBMofPhGjG9qSSdpARE8hJEmRoNUtJhpiOiAMHmghx+pXKYITzAF0jaenqgS1zY8xtuEYBHkkB2eYiBMBVA13O6R3lITrI1nQ+SJIII3QMPe2hKCNz9UInUSESBHWfqQNSRjWNU0ERvqgOzUI5hBS8YElB0R2jAQGAD4hA9+TsBB8kGiBAMj7U9A2NNYKBEg6okDl3ITT3YHUoAQJOvXRIAg7pTDZPUp3h6x9Szb1B1jp7lGRBA36qQa9U0g83MfBaDSAD0lI+aR7TpRIJ3UyAlsnEDQddglAA81QC6acIRp4aJGZiACPAzKSBRJHTzQHijqWosaIQIbpwCaRASmNlmRond5BE6nRIbrTIHRFuqJaISAhA8DRKEJ805AgNUYSG6KBpET6LCY+f5g4f22WcPVYLHvyB6C7wt/xZvp/76791q3gjVaRwx/xavv9td+61byArhyoAaoh3ahLY6JrQZlRTnHoOqHKeqMSZTgNEEYPI5O5pKDmnmCTQQdUC5VXuTNamN9/uVpVa4/nTD+iUWd07QQxNO6e2fZwmHdZb0tczr/inWA3c+mwe+qxZ57e27XwWDziObLrW/nXNuP+MxZ6rAe5TC1C4Sq1Qaq0VWf1UbQOHZUDh2lZOyie0KVmoCIKicpnjVRO2VTCq/ooH7Kw8Ks/wRZlTriX+5U6ohX6wHN7lTqgStDH3G8eSxNfulZi4ADvcsTXaOUqxK1+/wDneq1fENitovx3/VaxfAkGfNbiNTxDula+7vlbDiIgFa875QrTGMgr2Cs58y4czxuqQ/bCorJ5bBdnPCGgb3tEf8RqI96tqMDAJ2EJEBwkJnL2jPipBosQIa7rA1RGM3B/TH2BZ9YOprjFYeNSPqaoRbvZgR1AMLHPaJBJ3MQsneEhoHKCIG+8LGvAOh6nXwhZdDCW8pAHKA6UOQgaN8hI67IgkFrgNYMyN05kBrWnYmT5ED/qixEQBJHaJGumk/ckA2SQCW+fj/8AZCVIEhocQebw9AkCS2CI11SlAanRLoCDpulMaoR2YEFXKFKR7WkxrugWmdD70lQpHLHXwSiCRulEJaE6lAWgTMa7JoHZmNEhIGp26oHXxhAiAegQBMgiepBR6wgTAnUnQefggAMCBPvSLgIAknwQJHNp4fWlpMlA5pkyRqhy/ak0Ek/SiCHF0fNdHqga7Xw/ghGjZ66p4iST4aeqA0aBG0/Ws4yGE9okHcynT2ZITSzl1JkJNBIhxHjotJkIE7p3LIS0DgESYMAIoO01TjvCG+6REIWGJTB2S80CgJcJROnkm8vM7s/X0ToLhHnJUoR7kpspxPYjf7k3wVBR+hBLoUTuU67pzT5pmqLQSUMJE5NkggeSceqKQ6IndAdEZ12UqQnGJ9FgMf0s3+YWed3vcsDmD8kd6KKv8LTOW76f++O/cat79FoXC2f5OYgPC8P7jVvjDK05+pa6og6ahE7KPmM7oHO7phRjmnqpGmRqnACEDWz1Tig7TZNBJdqgdHkq1UTdt1+arKqu0vQP0B9pUtWLQEN3UZGuyf8ANTTuo3pa/mwThNsPG9tx/wAZv8Fmam7tOqw2agfiNi387ELcf8QH7lm3iCZWaqMgwqrwddFccq1TqpWqrlMeD4KU7prtlSqrxqoHAwrL91A5SKqv2Vd4M7dFZf0UDvuVgqVgebboqVXvK/W+U9yo1u8VplSuO/7liLnQFZev3x6LEXexVgwF8J5/VazejT6Vs973XLWb3r71qMxqGJac3vWuuI9oVsOKdfUrXHfKFbZpyzGU282e8GG/8+of81qww2WeyW3n4jYE3xxC3H/FajL3ZHVIhMaTOqkBCzAYWDqCMUrn/S/+VqzqwVT/AApcjwqj90LKyLl4AQDGqxzj2jLZWSuxNJplY17gTtG/0LLcNaDzH0JMpsiJ855T4f2ATpJpnsyYkTp1iUnMEdmXCNz49UawjA5SAOv1f2+5KAWwRvqnuA5jBkDRNOxgwfFJEtRlump6pwEEFNdIMEjtdEW6kR4TqtITwY3GphNa0+0czw3Kcdam2hOnklrBEnXdAw6pHQEbz9ScQQ4ayCNvBBwEIE4c9Ijuidx18kwatkTHRF5hsc+kdB3f+qTR9aA8uxPrCbMSPfKJJG50mEJB6GCgjOo8kW7Run8onRNEkSAfGTt6KSA80BwgEoNEGEtQQnCA4GOoVCceUSNfFNE8kTMkaeGqJJAI6jdAE8nNJjzMoUnCSg4ANnqidp280jq2TsNUIa06ouMFKIeISclABIO0ynGeXZBgB1TnSEgYRAJ89Ak0aaoE8zwQnHRoKJkY2gdYTZiQNvFLmM6FDrrtCKROkIEaI7eKR1iCT6oFEEiZ2STgEuQLN1QwaPBECXEowEWwD4BJQ4bp0Jo3T1oABIhGZQ3KlAd3vcsDmD8jfHh9xWfPe9ywWYNLVySC5wu1wDE4/wC+n/lsW9tEarQuFZP8ncRP+un/AJbFvomNVXPAk6JAA9EkzmcHaHRA9zYHgmg6JBxcYJTuVWJRGqaRy6pSQmkk7pVOJgSqztb4fqD7SrLu6oAAbsk9AAosT/NTSJKeRAlNWWpcMDmcczcIZ+didAfQSfuWacJG6wmZjF9gDPzsTYfoY8rNkaQp0WdUbgq9T5ytOCr1Bus3u3OqqRqmO7qmcNdVGQIVbVnnUqE6hT1AOYqEgQpGbFZ4Vd4IBVt41VeoDBVgpViefboqVXUkq/WB5/cqVcR71plRriX+5Ye61BWYr9SPBYm7GhTA1++EBy1i/MNPvW0X/dK1jEPkytxi1p2Ju1d71rhP4wrYcT3d71rp+Vcts08bLZMgND+KWXmdXYjQ/wCYD9y1sbLaeG7OfjBlhoEk4jSMehn7kR7hIEbIJpf2tNkSsxKdzydlha2mMXA8XtP7IWaLQsJcA/hut58p+ofwWV05q5dy6k1gOkarHGRB0I68x3WSuzFBrgDJ15pVBwkBp26rLrETiANtTrCcwwC09Zk7kdJTHj8ZA0108QE0BxqAdnlnr1CFJgIZDvGTCWoBgNkeKTDzNHTQEotLZMnrt4p3REDNTcCNz5IjoAk3m5YEe9LukD3bqwHSTEmDqYS5XEyHADrpuE06tLfphO5muqDSBqAPsVA5hrrGuiRdA5Z0GyQYBHNBfGoO39tEw6mfFACAXQ0fSjOqQA52hxAaTqfJCdvrQOlpboR4e9NIBI1jw89On0IgtNMgx3uoTeVznNg7HT6EAkhxjbx80YIdpt4JDlI1Ov2p/LGsz5IGloI8URtqi5oFLmaTrO6a4AtiUA5Zdv03SiPck0jmLYOglOP2oGAacvUBFOTHmAECPeCRiNUNyISJBeII03CmQm7+CcdU2dUeYJkNIggATrKREAJx+tNcqB0CQCXlEAIkjRA0TEH6EUSZMoKUEbpwTQNU4KNFypwEIGQN0g7xVgMpHZAEJ0gqZZJu5SRCKuAD3vcsDmExauWentEeS1/Mv5K4+SoucKtcuYh53p/5bVv0xpC0LhUS3K944gjmvHe/stW+76o50g6eiPIEIRVvYIt0QBh0IknZICBJUBhAiAklPirgAGdIUDCPj1T3D6lOIhVqf5bVP6UfUFnUsWvmQmpxI5U1RWu5lM43lpvjiJP0Uai2ExHuWu5i1zPlhvQ3tQ/RQetiI6o1AfEKs8aFWHqB40Kx64ais5QP6qdyheN0jcV37qE7KZ+6hOysKiduoH/crDmmVXfpPotMyZVK2r/cqVx3R6q3UMkeiqXGzUWsfcCBHksTd7FZe47pWIu9ijLA3/cK1XEI5Ctqvx2XFaliToaVvTWK1DFSIPvWvacx9VnsVdofesBs8raJPBbhwqZ7TjblhpMRfc30U3kfYtPB0W+cGKQrceMuMmIq1n/7ttVKJHs0NG5RhNa8RCdMrKE5xlYW+7GME/nsafoJCzXL4ysTirQL+hU8Wlv0EH71lYnrkvtWuG4VExzaxB303V5pmzJiYVF8c0bgLLqiJgO+tBoYdXOI84TtSm6855QN/wCwCJg5tOdZjx8lH3Xcs69VIOTlBDQYMQRoVG4CRprET4opsRr4lOBE+cGQgdXAeAiCE0wZ19/grGQeKhMhxJbrB8dkQDrKIJjWPElI+CojgkgHTSU/qA4SI28UYlxMaJQYDiN9kDYLi4CdOiDSeRx69EQSBO0+fRAER9RHggTQ94J3PQfV/FNaA1xdOp2EJ0CIhNMFxBGsxvuUCHgnCeqHd7wiNPf4J3QeaBEnSTpsgTCRIAkjY7JrnczzG0IETBBAlBrdTrP3oxoAU9oaAQDKBkQg5sgIu2IGusyhMgFAzbcaIgyObeR18EdIPnuhJJiDHj9ymAiI8UCIBKkITSyNRulDeaA2dOgQmSj1nr4pASdVIB0hJF2hQWgkgfBNTgAshzXIhyEeSWyLg49U1JJFJOagN0USnIymj1T1YloRD58lrGaKgba1PRbQdPoWlZvrllu7UQqNp4YUgchMeAZfc1nT49oj7luzeyIWq8N6Zo8McI5+/VpGuf67nOH1ELa4VjmE+aSMJrp6KAE6hP8AmBMA8U/SEDSYEoTKdIJ5fegQANloEDRVaf5VW/pPuCtcwjRVaOt1V/X+4LnSLPzUE7Tl1Q0lGmt492s55Xp/6xXd9FB/8Vsn+S9y1zGdc/5YHg+5d/wSPvWxO0bAQpj1C7ZSPKhdMKV0iEhQvCmOyifssxqZVaggqA7KxU3KhdskaQvMBVah0KtP2KqVO4fRajKrV0dHkqlfVrVbrfKe5Ua58OhVFO4WIu9isrcnQ+iwt446oywd+7sOWo4k7slbXfHsOWoYmd4W9LNafirxr71hSQX6FZXFXdohYloHOts1K3ZdP4CWjrnjhYVWjS3tLmsT4S0M/wDOuZNAhdp+Dba83ETFL3lkUcNLJ8C+qyP3CpUw9ONouG5TxvCIfIQA1UZqQ7LF40IoUqoJ7L4MeBBWTlUMSY6rY1Qwagcw9QZ+5ZWIKDnOpPY3WN2xuFDWBFQEatjVxSw+sHGWnfTXwT6rTLpOgOyldIrO6R0Tddddd5TiBsD7ykAADLoEKNRFMxqT6ogQT4QEjGgGknqNkGvBfLpB6f8AREotHPVDQN/cmEnm0d0jTZOJlxedxromTJny+tWIXQa7gkJAiCIAJMzCOwhAzIiNpVC6ykZ5tN40RjT+KAkVJB2CB3MAyQdRrr1UQLTvIJ19U52unWPq3QY4hs9CNEyECCNENIJ8QiBp4mNEDLQQUCGunnJRkboNENI+xAAls+cIHeqEhplIAwT4JFsg6jT61MghxnpsgHauB9ENQIQIVBndNiUehS7rObdTIbB5ZCQkv10HkEWulg03CcB16qhAz9MfUlIhJsAaDrKERsgaZ5Zkx4IDRPLewmERHkAgRndP+Z7kHd1JpkIGQfOZ6owZ2Tg3tSnRopgMSRAIJn3IphcmwfBH5qcN0oTBk0AynDQIJyRKQOuqJcE2UEtSDUcGtLvJc2zzcNNu9rGkuJgDxMLoly7lt3HyXOK1N+LcRMIsdIfeMcR4hp5j9TVSu14RYNw7AbGwGnxa3p0dP0Wgfcr4PimGS4QeiRBBk6o54SJsxqlzwBomnUQEU8GUjumAlu6cCCEAAAfzIuPMNEjqEwEjVAgDOygo/lVX9b+CtSFWoj+dVPNxRYsEjl1TQRCTk35qxhuRgMTPNxCy+PzWXLv2Gj71sRIgrXb8t/ujYG2dfi10Y/8Al/xWwPIaFOwY4hROIT3FQud5JlqXqieRKhcnvOqjcdFI6Iam5UDlM92uygcUiZQVCfBVahMHRWnmVVqdw+i3E7qldx51Qru/eV6476o1/vWfVZFK5Ig+5Ye86rLXGyw14d1pmsFiDoa4dVp+KP3W1Yi6OYHVabirxyuW4xWp4k4l59Vjm99Xb8y7Q9VUaNZW2bUre6vQXwaLT8VmK+gQTRoz6czvvXn5u2phepPg6YaLbhbdX7gea8v6jgfFrGtZ9ocpU6OuNaQVICZRMQgogkwEGifenkCNk0kBZGtUW+xvK1Dc03kQfq+qFfrtEAtnWJ+9RYtTFDEaddn+VEO9R/0+xWGEVbQkakDVZrelUcA1pjaU2dIGp0PuUruUNMAkDWCoj1IGp1gI2a+OYhpJGwPko2t5RCk3O3qgeqJkz9Hx0RLS2kANTMx/b0QdoyeoRMFmpg+sfX9K0gcpmDpCaZ09E4cokAzIM+SaC2NJJ3JKmQT3fcls0nUwdY6f2+5ISYATnjtuAGngOqoY4HlI3dtPimw0NIAEAyAnO1c49PBNmZJnXT0WaEdgQNkol0mJJ9UwySCASSIgJ4EeSsBkTJG6awcoGnRO2dM7iNUBp5EKg7gTumBojcn7k4HWEIk+iBNaA6IjQn6kIMEnaNU4GIdvIIhIxyxMSgaB2j5ahB8lhA3Tj1894QLXEF2m/RTAa0aqVMaNOaYjoUttBsqDHRAd3TrqgDB1RkBMhTsPpQO8H1SQmT6CEBOpJ01MpgkFPTPnImT510RJ2jeUGnVERKKBOqMJHdKUCiDIRQJ13S0CmQoSCKA80iUSECIEp2iY46FUjG4rW5LJ5Lo0ha1w8s3YlxNuL97SaOH27oP+kqHlH7Ier2ZrwULFzS8bTqsxwnsHW+T62I1Gdq+uXVWuO5YOy0/UT70TU31micdQl6Ia+aMhEotbDk6BGyQ3RIRGiiJkqUkQokKe0yEiJSbskDKKQaAVXo/lD/1j9qsqrS/K6v6ymViZyaTCc5MKjpJ0a7eunijgjY2sbsz/AFqK2J7iWrXLwf8ArTwYz/8AD7sftUVsLu6soY4lQuKld3lC7vKVvTIheTKieSApH7qJ6qyIXkyoXEwpHnU6qBx03SHoie4yq9Q9kqZxVeq4cpWjCtWIL/csfWIIEncq7WdD/csdWdsI6oKl0QAVhLx+hWWunbrBXrtCkGDxFwLnei0vF3AFwW14pVDeb03Wj4tXBcdSfetxza7cmaxUbAJSqHmqz5pzIW2alDBA5jovZnCfDRhnBjLtvywX2vxgzvNVxqf+ZeObW3qX13Ss6bSX1ntpNjeXENH1le8cMs2YfglnYMADbeiyiAPBrQPuUrPqsknmhOhBw7WyI3WYAXuLSU0Au1T41RAUFDFbd1fD3NYPxjO20+Y6fRKx9jcAtiZBE7brPOEjYLWqtM2WKVKHL2HHnpny8PcZ+pStSrlQaSoCRuCeUdftVkOD2T2ZjYKudWns+RUbgENNXkMxMaKLmmSnag7ps+SFA9puoI8kiIIB8dEQO1GyBjSSR7lbEEaz5blMADRsR4Sngdp0ndNLewTEDTVUEOjXqNk1hLGNBJJgSfEpHRu6bEiJhTIeTLp80zQk+Z+lEHTlnZDYjSPNLQ0jtb6jYeKfOgHUDVNjSQnGOUR4BIBKB1hKNESOzI3UCAMyEB3RHrqk14DgSNtU1p0DfNA+EgDJlEkjRLpC0F2esoCYP1JH1QmECdCSRMnoJ6eCELPcAEdrm1BgemplN+YnETIHQSfJACRtCNEZRaNSiBKR0CsZFMKcHJsat67qhDfROhIDVIlTsFrCGnKjOiEyIUoA3ToMR0TQITpVkATp800mSjKoXioq1VtOi5xMQFI50BYXHLz2Fm7zbKlTLScz1auJYvb4Xa1C6vc1BSa0CYkwu6YdYUMMwm1w63HLRtqTaLB+i0AD7FybhvhgxnPV3mCuyaWHt9nRBGhquGp9zf3l2CSDqqzac4kIAy5EHm6JR2pRDigidpTSZRLQMnZIGBCIGqY4Qh1SHUaIDfVBieR1WjAKrR/Kqn6xVkmDsq1E/wA5q/rLFaid3imElJ7lGSs5bla9fO/9amCj/ULv96itgcdFrWIOjirgPSbO8H/KP3LYnHQ6qd2jnKu/qnveoHuRo1yrVHap736qJ5RpG9yrPPipn7Sq7yrhlG4lVKhMHVTvcIVSo7slMCCu78Z7lj6zjAPnorVw8CpusbcP0aJVFW6edVgb1+hWTuauhMrA3tQQ4zISM1gMWqHlfr9K0bFqkvIBW04zcjldLTBWk39ZrqhDStxi3CiIKmptlRtbtorFP0W2ZW9cIMAdjvGLB6ZbNvaPN7X/AFaYlv0vLB7yvYvNrHRcI+Djl5zbTFc0VqXKKrhZW7yNw08zyPKeUerT4LvBYNSsaqnqMghLmKaNwnjVIltJAkjZB86CEQNBIUUVisatRVsTdU2zWo9ofpN6j7/ULKPHZQHdglFjW7WsXsaQdx4K05paIG2/8VVu7c2GIubTBbRqHmYSdGnq37x/0VhtXnYNQdOiljcvREQZTHbnUgxoApXd5RuHb5YUgEy6NBpugBM8wiTt46f9EeX8Y0nYFI7+crWQnEcx180NeaRv4oAaT1BRHeIPhKzkA67oR1G6KABjUagb+aBoHaMpOlOBAcyW6TqPJGJJJgT9C1A2RzODZa0iN90G6HtbBFCNdUAE8onQxshrzRMecJ5AIkFN16EA+ayEeXl03QpsBOvuKEOntGT5J7Hjl0E+asBmSfCNEo6paaJAgk6qhjj+MI1hICRqkRuShsFICQAQ7TeISnbSNNkAPpQOrR5j6FQ5pHMZ6+CR7oHUSg0eKcdWkeIhAyT4pcxJgo6FCYdsjQxA0S2SmUhEhGQ+cjHmndmIA16lDTdTCSGEwUJ8E8gTsEIAGsx9iYXIjohzFIuESPoSBnoqEDqihGu5SMDdAys/2dIu8FzzNmIvqNFCi8ufVIa1jd5JgD6VtOPYi21tHn2vKQsRw7wV2PZqq5gu289pYv5aILdH1omf6oM+pHgjLomTsvty3lC1w6S6uQatw/8AOqu1d7hsPIBZ4CXQnAabIwEZphEbJDwRcgfFXCYOPd9yjKcCkRKYSm8zpUnK1w1TeWDqlzawo0T+x3UA5x3Th2t0QIQCAVTpGLusPBytudAhU6f5bWJ8R9gUq6e6Rx1TSnOhQucsV0w1zE4/up5dPjb3jf2WH7lsTy2CtZxZ3LxKyw7x+NMj/wAKfuWwufzaqVTXOUTjIUjlA8qrgxyge+AnPcVBUOiNehr3y1VqjtCpXHRVartUvZiInuVWq7QhSuqAKnUqaH0VjStc1O1PSFi7qoQ1uqt3FTsn0WMungsEFVM9VC8qwDBWvX9UcrtTssre1ezK1nE7oBrtQDC1Iza1zF655HgOPvWq1jzVSVl8VuQT4khYYEudMLcjFpzAVbsrWtfYhQsbdjn1q9VlGm0DUucQAPpKgYPJdi4A5Q/C+damZbqiXWmF/JEiWuruGnvaDze9pSp2eh8r4HQyzlHDsBto5bSi2mSPnO3cfe4k+9ZmZEqM6OUg7qzhAgSiDqgnRKRmCd0CYag4kHZIS5uoUayIn5yHKNUUkFS+s2Xli+i88pOrX/mnxWv2z6lN7qFw0MqsMOHmtr3WHxiwfVaLu1EVqYMtA+UH8R09/iiyoCC5hjcKN3ePXWFDbXAq0WvDgSR4qw6OQQ3Q6+9ZsdJTECEdjr12QIHKAdROqmFAamITQ0tqAayZ6ynaFu2qGsjT3+CoE9owUp7MAxpukIa0s0OsgwhzQQADzR7ijJzizlABk9R4JgdIITQI7M9Eu6SPP+32rQJPa02hAkwjrsmkzPrCmQg7WEC4apJNaJgmNJUBG/mEQyB5CEaccnMd/BJ0mXHQ7BAI0QmI0B6QjJA0+gdUokbyPtVwF3vcgR4pwKDtGz4KhpkAmD7knhwdGx6p2vRMMuPa+lAdeVLUhNBLYbOk9EZ5WhAY8koGp6wkl1OqBBsDRDlMg+CdohJQOQjSBslMppmUBPVD3JSlKmTBBrdZB201S0BgIpjiQ6YVBLo2VS9um0bcvefRSVanK2dFpGasfFJot2EuqmA0NEkkmAI8SpCqWKVL7MmOW+DYYC+4ru5ZGzGz2nu8ABqfo6rs+B4TbYDgFthNo2KVBnLPVx3Lj5kkla/w/wApfgHC3YlfsJxW9AdW5tfYt3FMfTJ8/QLcyIEwqxep4jlQmUJ0RhGcAeqbOsJ5TYl0rSkB5JGQkSZ0R33UyzIAPilypBsCUOc+CX4LTvRIHVAIgdVFIiWqnIbeVG+YP1K2TGipv0xB3m0H7R9ylXT3F7oULnSpKhhQE7rFdWtY07/1g5Ud/rFwP/wd62J+g0WtZgdyZwyrUI2v6jPptqq2B5hsI0T3kKBzzqjUdqq73wCiz4C50lQPJjdA1NVG52isUyo+AVTqv0JUlV2qp1XaFMMoqlQzMqlUqHXXopKr1SrVNT6KplVuKhmJ0WNuah5RGqsV6naErE3dwGUxM7KyM1jr+s4A6wtSxa5im4aOgLLYjdgA6xMrT8TuieaCVuJWHunmpVJ6eCjpA80o8pc6dVOynAAWmJE9hY3eI4nbYdh9u6vd3NVtGjSaNXuJgD08T0Gq9oZHyxb5OyVZYFb8jnUhzV6jR8pVdq9306egC5VwEyC6lQOd8Tpta54dSsKZaJDdnVffqB5Seq7wKQb12WbU1HATqj5INMSE7zRkIQJI2RJhKJSrILkCXAaQUCZOqO4WU7iNQo3EgqQaBAo0a0lIgHdOCUrQwGLWD7eo/ELRo5TrVpgftD7/AKVVoXDK1MPY4uDh46Lad91rOKYc/D6zr+zaXUD2qtICeTzA8PHwWWpT4mCgVDb3dOvTDmOBnwKlPaCze7cogIEgGJhFoIBG2unmgCASDoiGPMO80j1MTIhJ3yhhpOkz0SI1nzlAwAhgEAJGeXllI94+aUdVoITzglDlJf5blOG6Uw5TAXKgQAJSLtUCZVB0nTbQoukwPpQgSQPBGDJKkCgcvKd/FEt5QXgEgDYITogASDLjHTm8VQBvCOhaJ6hAO53Ep0xogWiYe8SlJ1HhCLTBQN31hIwdOu6MQmmD0lAgHTtonwmgmdtE6UDSDOhRQJdOyBPXqEDkkgZQlA13eQRO6E+aBElRvqQ3UbJznBrZnRa1juO0LOjUPtAHNGsHVAzMOP0rOi5rKgkCfIeZVvIWUX3F3TzVjlMueTz2du9vdH+ccD18B0Gu50qZLydWxu7pZizBQAsxD7W0qNk1uoe8H5vgOu58+sBp3Ri09usp0yIQEgQjsjMCCClzawgST0S5eqGR3CSE8uiMgq5U1GYCRgalLRwUSQpSACQbCOwWlLQaoAg6BHdLlAUoETqqdcct60+LY+v/AKq5zHoqd0T8ZpPI6EKausNPcyoq7inveoHPXN3jXsygNxvLNedW4q0a+Bo1R96zb3dhYLMxBdhFUkg08UtiPe4t/wDMsxWfJJ81Yhr3Qq7iSi95PVQlyqw15UL3kaJz36qu96Kjqv3VKrU7JUtapBKx9ety03Od0CMoqtTRUa1UAGfBOq1SdQsfcXIHOCDoEMq1zXl0NmeiweIXRbSkySFZvLoAkidFqmJXfNpzO039VpnKjiV66DK1qvVfWqGTorl5XdUdyhxIVQMkqxLTadPRb1wzyFcZ3zVTpPbUZhds4Ova7dIb0Y0/nO8thJ8JwuV8s4nmzMVHBcKoc9aoOZ9Q9yiyQC9x6ASPUwOq9eZUyxhuUss2+C4YzsUhLqhHaqvjV7vM/UNFb2ZtZa1tqNnZ0ra2oso0aTGsZSYIaxoEAAeACsDUJAFIDWUQfZk7OhKOUQTKcHQE0guIUyBuURCBkaJCZ6KpAITmmEoREH3LJIO4QROgTZBRRQKKStAGyBbKchImFMjXsSwY29Q3eH09z+MotIE+bfPy6qhQvadSm12sHbSJW3OZ4LD4pgbbgG4sy2jczzGe6/18D5/aiyqbavOQYA8phKNZ8VjKdy63uXW10x1Ksw6sqCDHiPEeYWRbUBAIIKmGz41PmmyANfAEp2sTpCZJjZQAwTtBlJGNJQWgkCEUOZA2CEtEZkFIN0lTAQ7JkFvlzJ2yWgEpEKhpI5gI3RIlsSkU2RsgAJBk6gJzt/Lol0hICAgBSCTu6o5LQQdyED3eEj6JTYPikQSN59EdAAgKQ0QE9UUALoOyadJ8wnECZKadgPBSggwYRPim9ZSL9FGgMSoalanTY55cIAlV7m/pW7C52sLT8UzFWvL+nheG0alxeVXctO3pCXOP8OpOw3KsZZDHMzUrai5rXjToreVMjXWJ37cdzRScyjo+3w+o2CTvzVR9jfp8Flcp5AZh9ZuK46WXeIzzU6YPNTtz5fnO8+nTxO+Brhq4QqzaIbOsJ4cANkPaCPNASUZPlA9UvJLZXAbrzJ/MOgTTMaJoBDtdClDnMLtUNW7o87diUdHbKBd5KAEmiJSdtorEhTqEHFBrT5qQDRLVMGhRmUokoOMbJYEBAVO9MOpeTiPqVyVSxJv80FXqx7frMfepYs7qjyqznKao5sbqm94krnerrKwGb6gZg9vWP+TvLZ/0VmLN3ILK9Vs91xH1rXM8u/7D3tQRNNgqif0XB33LN4hUm9rOae8eYH11WoXuY5xUL6ihdVd1eVXfWOvbQTVKiqVK2vVR1K+/bKp1ax1POh2SVqsuO6x1aqeQknom17hwJPOsdcXDjT70ToiZKvXDXiHLDXl0GtLi86pXV2KdXtP2Wu396SD24A0WpFNvr9w5tdOi1i7ujWJg6FS3l26o7ka6VRgk6BaYtQmmTJkLJ4BgGJZhxqhhWFWjri6rE8rRsAN3OPRo6n74WTyjk7F84Y9+D8KoOLWjmrXDh+Lotndx8fADU+4x6kyZkrBslYK2yw5hqV3D+cXdQD2lZ2+vg3Uw3p5nVEqLh/kaxyNlsWdECre1w195dRBqvA2A6NEmB95K20jTRHQpSJgqZZIaBIvjRImSIQII1AUAMjruiDDU3n1TtwrEpEy5OG6EBEbqkR6jqiwkaFOlvimuMuHL4LKnnUQmcp8UpjVxT9EAQ6gouAI0QbpugdKYRrKLjqi3uoE3bVB5BGyRBI0KHL1JQUr3DrXEKPs7qiHx3XTDmHxB6Fa1e4fiWEsL2F1zbAwXtHbZ5ub4eY+gLcw5mwKDmy4dEXLSqN+2pSa9r2mR0M/YrjarHNMHVXsRyzZXb/jFuTZ3MavpDsv/AFm7H1381gLm3xPCH8t5bl1EbXNLtN9/Vp+rzKmFmpk5lspk6qnbX9Or/lQREq211MtkOTDR06JbhNBBdCJ0KZCAjqiNt02NUj6JkO9UggJ+ckpAidSEZ7MJnzj4IE6jVaD0CRMTrulOiB1lAeh1lAgO3S2CSADQJjp5onzTzM6JGYQLQaAkjzKKjkTEpr6jQIJhTJhLpMSmEgFVa13ToN5nVBtKw9/mW2t6PMx4kKYMs7VuKdMw5/KsBi+ZraypOAqAxuVh7armTNN17DA7R7qbjDrqp2aLB1Jd19GyVt2B8MsNsrpl9j1U4xdtMtp1WxQpnxDD3j5umOkLSWtRwvCcxZyqe1t2Ps8OJ1vKrSA4f6Mbu9dl1DLuU8Jy1ZexsKRdVc2Kt1VPNVqn9I+HkIHksyxgawNa0NaNgBoFID0WmbQADTPROJDhCDhIgJrebrsspQLD0TmmITzsmmZ0QEHVA6lLWEqfmtBRykEnREkFF4lsBRQ6YWQfZkndPaI0Q2AlPBlAPmpo0OpT00kc0IDKYZndORidVegA6IO7yB0cEhHMVQjICr3rRUw2sDMhpcPUaj7FbhRvE8zR10Pos1Y1ypV5qJdsfJUX1TJ1KkqvFMPpEwWktj0MfcsZUuh1cFnDelVzHT+O5XvraSeeg9v0tKZhmIG/yrhN+dTcWFCodevswD9YKdcXLXUHt5QZEQVrWWr0Myha2knms31bQg9OSoY+ohGrGxvqkndVqlUg7qm++7JCx9a+bGrt0GQq3Bg7D0VCvXmZJ28Vja9/po5Y24xJoPe12VwlX7i6aWO1j3rE3F8Gy1x2Gixt1ikBw5xHqsDcYk57jIIMQtSIvX+IS5x5gsFc3TquoMglMc6pVcS6fRZzLORsyZrvG0sIsXexnt3dbs0afq7r6CT5KjWiJJMwB1PRdLyFwixTNJp3+KirhuEkgioWxVrj9AHYdOYj0B3XU8ncHcvZdqUr7E+XFsQYJD6rB7Jh8Ws2J8zJ8IXSg0NaAAAAOiZYtY7BsCwvL+FU8Owiyp2tuwd1g1cYiSdyfMrIbDZPnzROiICbEuRlEkHRZgEQUZCJjlTQNVcBhbB0Tmz1TyB1ShRMFpCACAaZT0Ig1805sgowPD6kjIRMiW6EymNBDRqpDqkGq4aAA+KKREBM5imYHR4pswU4ajVHlBUCaQUnjsHXogW8uyTSToUEQBndTMlLlb1SOmysCcNFG0SddU+SUuUJRg7/ACrhl/XNzTa+zuTqatuYDv1m913qRKwdzgeO2DnG3FPEKI/Md7OoP6pMHpsfct3BhxS5ARzdVDzOdfhV1rVFO8o1bZx0DazS0n0nQ+5XWYjTc0FzhC3StRo16TqVxRp1abhBY9ocD6grBV8nYQ9zn2rK1mXd72FQhv8AumQphqalFtxScBDgpOcHqqd1lDHLcl+G4lQuWnX2dwDSd/vNkH6AqVS2zRZsJq4NVeBv7F4qfRGv1JhfMzJcEOYHqtarY6+0AN7aXdv4+1ovaPpITqeZrJ7uVlxRJ8A8SlitiJHim8wBWGbjtB3zm/SnHGaUSQB6lQyzHOhzQViXYxQA0e0+9QPx6gxslzfeVcGWeL/JN9oAIkLVLnNuH2/yt5RZHjUCip5gq3beexs726B60Ld7x9IEKpluBrMb3jqq9W8pU3a1FgBb5xuzy22X7tgInnruZSb9ZlWbTI2bsRHNiWJWGGtPzaAdcP8Ar5QPrRLU1xjVvT+eB71hLjNgqXnxW0Y+vW6U6Tedx9wW3W/DHBQefELq+xAxBFSr7Np9zI0962jDcIwzCLUW2GWNvZ0urKDAyT4mNypgy5haZZznj1Xmq0qeFW5Or7p3M8jypt+8hbVhPDbALG4Zc4h7bFbhsQbozTafEUx2fplbkWw6QEhKrNtAUmMY1lNrWNboGtEABOGohHdIiNloANQcOiRcQYRHa1Kz3SQGiNEXCWlGIKXkl7qa0abpx6pwbomO5gUDumyZMFHWNUYlaADjzImJnRAgj0SBHRZSE7VFp6IEIgRqhgSmx2pR3lAmBoinAJHdNa4lOAkSUwZR7mUSDykokQUASTCMjMhJrdTPVOhRlxB0VrTUc0s/B90Lhphlx+8N/q19xWg3uLhlUw/612HELC3xWwfaXTJY/YjQtI2IPiFy/HOGOYTcOfhlezu6XzfaPNF/oRBHvn3BZw1NTXn46TufoK1uzxtttmLF8MNQNNR7MQognvBw5Kkejmt+lbO7hhnd2nxWzH/3z/0WJxHg3ny4xCzxO2t8PFxZud2Tda1abhDmTy+hE6SAmGvMhqY00Ag1QD6qhXxjSQ8H3rMU+Fmeqzo/BNJs/wCcuWCPoJV624K5xrj+c3OE2o8TWfUP0BgH1qs2tJrYm9whrh9JVCtdVnuOs+Uldks+BdBpacRzJWqeLba2FMfS5zvsWy4fwhybaGbizuL13jcV3EH1DYBVhl5rZa3d9cChb0XV6rj8nSaXuPuGq3TA+DubsZqNfdW9PC6B1NW7dLo8mDU++F6PssHwzCrf2GGWFrZUurLek2mD6wNVa5SO6Y9FbUy5vl3gplXB6tK5xPnxi4ZqBcgCkD4+zGh9HSF0anb0qNFtKjTp06bBytYxvKAPAAKQE8onwTgJCmWbQaNdgnAaIHs7JEmVMZQ3Z6cdQlHVJaAIlIBFJF9CRG6CSKBklOEJADdBwgSFnIdIhDm8kxup1T4RIjlEaolmm6Q7Lo8kSCRHRJGUCYVy0B1G6AbrukTOyQJBUZyeGwEwug7J0lDlBKNEDJTuXQwm8sbJEuGiJk3nMwjzT0Q5CBKcAEUiQAkHBAtkJBhRLTuUHWUuWOqAJTtSEJASiQkQYQD0U6NENCe6NEdUoQKPJU7rD7C41uLG2rE6/jKTXfaFc5imuHMgwz8r5cr/ACmCYefSg0fYof5C5TOv4EtRPgHD71ng0dEQXT5ImWvHJGVdvwLbkefMfvT6eSsqU3gjL+Hujbnoh32ys8ASU6PBaXKlbYPhVnBtMLs7eNvZUGs+wK4kXQEtxosgFspBpBRS5lcAxCDiAjOqDhKnqBvqjHkg0QISlaCJjVIGeiI1MIGGrIRbIlNaTOyeHSEgAD6oDugRGqOyGpMdEDeczrsidkS0BNRKUeaUmYSmUdytIW/RGI6IxCRMhS1oEkITgUwmSkR0TQebolCWjQoQ7lQ2EJB0pIoR2t06AEwkzKIdJ1RMiXdqISLQQkW6ylOiKXKAEktxCEELTMIgRCQ222S+cjEBTC5ANAMwJRJEwkfJNLSTOiWKcdBMISQj0goEiEiWgSTsClBRCKqSgB2Up0S66JRopTuCUEnqknA6JAANN0UO1MowU7LCR0hA7JoBBU7qc0zIhCO1MogAJa8yuA0kgoalOIlCCDoozg7lgTKSHPojEjqjRe1b4FCQTI8EkkBQIlJJWhcsJEJJKMQI0mUQdQkkjZxEhCISSQJI6JJIACQnSkkrGTeXWUJLSkklaHnnSEg3RJJQLnAMFGZhJJEpEaIDRJJIWhzQY8UkkkQucNMdSnBxISSRYJbITSeXRJJClKRGu6SStIdEapSkkpFMMko8sD1SSVyzCGhScOZJJRYAEPhP8EkkUt0tikkgBdKbE6JJIyPLCWxlJJX0Dp0QOglJJRoJRSSVjIapESEklFhAQlKSSFCJ0RDYKSSJDplBJJGi67JEykkrEvYPnI7pJK0gGUpSSUyvqRKcQI2SSVZN2CJ2SSQAbo9CkkgBSGySSBalFx0SSWVgAyikktKSSSSBJJJLIHswiNDCSSD/2Q=="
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
        version: '0.4.13',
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
