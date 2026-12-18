/**
 * dsh-remote-keymap — 浏览器端。
 *
 * 作用：把「谷歌遥控器」的按键映射成 DSH 网页里的动作，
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
    title: `Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入`,
    description: `Use your Google Remote in the web UI — dictate, send, newline, delete — so you don't have to type. Three steps:`,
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
    remoteDiagram: `谷歌遥控器按键对照（1–14 号）`,
    sidebarEntered: `Session list: ↑↓ choose, → open, Esc cancel`,
    rightPanelEntered: `Right panel: ↑↓ scroll, ← / Esc back`,
    segmentCleared: `Cleared the last paragraph`,
    micPermissionHint: `Microphone permission is asked every time, so recording cannot start while this tab is in the background. Allow it once for this site (address bar → microphone → Always allow).`,
    rightPanelMissing: `No scrollable panel on the right`,
    remoteDiagramHint: `图上编号 1–14 与下表「当前按键」显示的编号一一对应。这些是**默认绑定**，不是写死的：任何一个键都能在表格里点「学习」换成你喜欢的键，编号会跟着变。`,
    enabledHint: `When off, every key keeps the browser default behaviour`,
    voiceMode: `Voice key behaviour`,
    browserSection: `This browser handles the remote`,
    browserClaim: `Let THIS browser respond to the remote`,
    browserHint: `The setting is stored per browser. If you open DeepSeek Harness in two browsers at once, switch it off in the one you are not using — otherwise the remote is handled twice and the other page may start recording behind you.`,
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
    tidySpeech: `Tidy up spoken dictation`,
    tidySpeechHint: `fixes what speech recognition gets wrong: pauses split into stray periods, the same phrase said twice, 嗯/呃 fillers, sentence-initial 然后呢/那么, English Oh/OK, and duplicated punctuation`,
    connectorWords: `Sentence-initial connectors to drop`,
    connectorWordsHint: `only at the start of a sentence; the same word inside a sentence is kept`,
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
    title: `Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入`,
    description: `用谷歌遥控器在网页里说话、发送、换行、删字——少打字。三步就能用：`,
    step1Label: `第一步`,
    step2Label: `第二步`,
    step3Label: `第三步`,
    step1: `选按键来源 ——`,
    step2: `在下面的表里找到要用的动作，点「学习」，再按一下谷歌遥控器上的那个键。`,
    step3: `回到对话页按一下这个键试试。想换键，再点一次「学习」重新按即可。`,
    voiceSection: `语音键`,
    // ── 系统说明（只做说明，不改行为）──
    osBanner: (name) => `当前系统：${name}。下面这张表说明本系统上有哪些功能可用：`,
    osDetecting: `当前系统：识别中…`,
    osColFeature: `功能`,
    osColHere: `本系统`,
    osFeatureShortcuts: `快捷键映射`,
    osFeaturePanel: `页面按钮面板`,
    osFeatureVoice: `谷歌遥控器语音键`,
    osFeatureVolume: `谷歌遥控器音量键`,
    osFeatureHold: `按住说话（Hold）`,
    osFeatureLearn: `学习按键`,
    osFeatureDaemon: `本机按键服务（remotekeyd）`,
    osYes: `可用`,
    osNo: `不可用`,
    osPartial: `部分可用`,
    osNote: `Windows 和 macOS 的支持情况是按代码推断的，没有在真机上验证过。这两个系统上页面能正常打开，标「不可用」的功能是因为那里没有谷歌遥控器信号的来源。`,
    advanced: `高级`,
    remoteDiagram: `谷歌遥控器按键对照（1–14 号）`,
    sidebarEntered: `已进入会话列表：↑↓ 选择，→ 打开，Esc 退出`,
    rightPanelEntered: `已进入右侧面板：↑↓ 滚动，← / Esc 回输入框`,
    segmentCleared: `已清空最后一段`,
    micPermissionHint: `麦克风权限还在「每次询问」，所以切到别的页面时无法开始录音。请在地址栏左侧把麦克风设为「始终允许」，之后后台也能直接开始。`,
    rightPanelMissing: `右侧没有可滚动的面板`,
    remoteDiagramHint: `图上编号 1–14 与下表「当前按键」显示的编号一一对应。这些是**默认绑定**，不是写死的：任何一个键都能在表格里点「学习」换成你喜欢的键，编号会跟着变。`,
    enabled: `启用映射`,
    enabledHint: `关掉后所有按键都按浏览器的默认行为处理`,
    voiceMode: `语音键行为`,
    browserSection: `由哪个浏览器响应遥控器`,
    browserClaim: `让我这个浏览器响应遥控器`,
    browserHint: `这项设置在每个浏览器里各存一份。同时用两个浏览器打开 DeepSeek Harness 时，把不用的那个关掉这一项——否则遥控器会被处理两遍，另一个页面会在后台偷偷开始录音。`,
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
    learnBanner: (name) => `正在等待按键：「${name}」——按谷歌遥控器上那个键，或按 Esc 取消`,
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
    tidySpeech: `整理口语（修识别断句）`,
    tidySpeechHint: `修语音识别常见的毛病：停顿被切成碎句、同一句说两遍、嗯/呃口水词、句首「然后呢/那么」、英文 Oh/OK、重复标点`,
    connectorWords: `句首口头连接词`,
    connectorWordsHint: `只删句首的；出现在句子中间的同一个词会保留`,
    fillerWords: `口水词表`,
    fillerWordsHint: `逗号/空格分隔；只删独立出现的词，不碰词中间的字`,
    sourceHint: `浏览器模式下输入法会把谷歌遥控器多数按键吃掉（只报 229），返回键还会变成退格删字。装了本机服务后切到这里，键名永远准确。`,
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
    scanHint: `扫描中…请把谷歌遥控器上的键各按一遍`,
    scanEmpty: `还没捕获到按键`,
    scanCopy: `复制结果`,
    scanCount: (n) => `已捕获 ${n} 个键`,
    conflictBanner: (list) => `⚠ 这些键本来是平时打字的键，却被绑成了动作，打字时会误触发：${list}`,
    clearConflicts: `清除这些绑定`,
    clear: `清除`,
    unbound: `未绑定`,
    scanWhy: `按了没反应？先扫描，再按一遍谷歌遥控器，看浏览器到底收到了什么。`,
    findVoice: `检测语音按钮`,
    voiceProbeWhy: `语音键没反应？`,
    findVoiceOk: `找到了`,
    findVoiceFail: `没找到，换个选择器`,
    voiceNotReady: `语音还没准备好（模型在下载）。先打开一次语音输入插件完成准备，再按谷歌遥控器。`,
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

  /** 当前页面所在的浏览器家族（只用来做「哪个浏览器响应遥控器」的仲裁）。 */
  function currentBrowserFamily() {
    const ua = String(navigator.userAgent || '')
    if (/Edg\//.test(ua)) return 'edge'
    if (/Firefox\//.test(ua)) return 'firefox'
    if (/Chrome\//.test(ua)) return 'chrome'
    return 'other'
  }

  /** 当前语言对应的文案表（懒加载：每次取用都按当前语言判断）。 */
  const DICT = new Proxy({}, { get: (_, key) => pickDict()[key] })

  /**
   * 麦克风权限自检（2026-12-13）。
   * 现象：页面在别的标签页/应用上时按主页键 → 浏览器弹出的「请允许使用麦克风」对话框无法显示，
   * 录音直接失败。根因是权限每次都要现问；把权限设成「始终允许」之后，后台也能直接开始录。
   */
  let micHintShown = false
  async function micPermissionState() {
    try {
      const status = await navigator.permissions?.query?.({ name: 'microphone' })
      return String(status?.state ?? 'unknown')
    } catch {
      return 'unknown'
    }
  }
  async function hintMicPermissionOnce() {
    if (micHintShown) return
    const state = await micPermissionState()
    if (state === 'granted') return
    micHintShown = true
    toast(DICT.micPermissionHint, () => {
      window.open?.('chrome://settings/content/microphone', '_blank')
    })
  }

  /** 长按这几个键 = 清掉「最后一段」（用户 2026-12-13 要求）。 */
  const LONG_PRESS_ACTIONS = new Set(['deleteChar', 'deleteWord', 'deleteLine'])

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
    // 本浏览器是否响应遥控器（每个浏览器各存一份；多个浏览器同时开着时，只留一个 true）
    respondRemote: true,
    // 语音说完自动补标点：'' = 关；'。' / '，' / '？' / '！'
    autoPunct: '。',
    // 语音结束后等转写文字的静默时长（ms）：文字这么久没再变才插标点
    autoPunctQuietMs: 800,
    // 语音回填后自动清掉口水词（嗯/呃/额…）。默认开：用户 2026-12-10 明确要求
    cleanFillers: true,
    tidySpeech: true,
    connectorWords: '然后呢,然后,那么,这个呢,那么呢,接下来呢,就是说,怎么说呢',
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

  /**
   * 取「当前真正在用的」编辑器。
   * 切过会话后 DOM 里会同时存在新旧两个 contenteditable，旧的看不见但仍是第一个，
   * 直接用 querySelector 会把标点/编号打到隐藏节点上（真机「编号突然消失」的根因之一）。
   */
  function visibleEditor() {
    const all = [...document.querySelectorAll('[contenteditable="true"]')]
    return all.find((node) => node.getClientRects && node.getClientRects().length > 0) ?? all[0] ?? null
  }

  /** 读当前草稿（优先正文可编辑区）。 */
  function readDraft() {
    const el = visibleEditor()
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
    const el = visibleEditor()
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
        // ⓪ 整段就是这个水词（「呃。」「嗯，」「嗯 呃」）→ 整段清空。
        //    【2026-12-14 修】必须放在 ①② 之前：FILLER_SEP 里含「。」，
        //    规则②会把「呃。」里的「呃」先吃掉、剩下一个「。」，
        //    而「。」非空 → 函数以为「已清理」就返回，水词其实还在输入框里。
        if (SAFE_LEAD.has(w) || w.length <= 1) {
          // ⛔ 不能写成 `[${FILLER_SEP}]`：FILLER_SEP 本身就是 [...]，
          //    套一层会变成嵌套字符类 `[[...]]` → 「。」根本匹配不到（2026-12-14 实测）。
          //    直接用 FILLER_SEP 本身即可（它已经是「一个字符」的类）。
          s = s.replace(new RegExp(`^${e}(?:${FILLER_SEP}*)$`, 'g'), '')
        }
        // ⓪-b 「水词 + 正文字」这种**紧贴**的情况。
        //    【2026-12-14 修】规则②要求水词后面跟分隔符或结尾，
        //    「我说呃。」这种紧贴正文的永远匹配不到（用户 2026-12-14 实测）。
        //    只对 SAFE_LEAD 里的字（嗯/呃/唔/唉/欸/诶）做，
        //    「额」「哎」「啊」「哦」会误伤「哎呦」「金额」「哦不错」这类真词，不动。
        if (SAFE_LEAD.has(w) && w.length === 1) {
          s = s.replace(new RegExp(`${e}(?=[一-鿿])`, 'g'), '')
        }
        // ① 被标点/空白包着、后面还带逗号的：「，嗯，」→「，」
        s = s.replace(new RegExp(`(^|${FILLER_SEP})${e}[，,、]\\s*`, 'g'), '$1')
        // ② 后面跟分隔符或结尾的：「，嗯。」→「，」「话说呃。」→「话说。」
        //    【2026-12-14 修·二】原来要求水词**前面**必须有分隔符，
        //    于是「话说呃。」这种「水词紧贴在正文后面」的永远删不掉
        //    （用户 2026-12-14 实测：「我再发一段话呃。我。我再发一段话。」一字未改）。
        //    现在前面可有可无、后面必须跟分隔符或结尾。
        //    ⛔ 但「哦」不能这么干：「哎呦不错哦」的「哦」是句尾感叹语气，
        //    不是水词 → 「哎呦不错哦」不能被改成「哎呦不错」（2026-12-14 实测）。
        //    所以这条规则只对 SAFE_LEAD 里的字生效（嗯/呃/唔/唉/欸/诶）。
        if (SAFE_LEAD.has(w) || w.length > 1) {
          s = s.replace(new RegExp(`${e}(?=${FILLER_SEP}|$)`, 'g'), '')
        }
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
    // 【2026-12-14 修】原来写的是 `out || src`：「清空了」就退回原文。
    // 但「整段只有一个水词」（「呃。」「嗯，」）清空后 out 恰好是空串，
    // 于是原样返回 → 水词还在输入框里（用户 2026-12-14 实测报告）。
    // 现在区分两种「空」：
    //   · 原文本来就没内容 → 原样返回；
    //   · 原文有内容、被我们清空了 → 返回空串（真清干净了）。
    if (!src.trim()) return src
    // 【2026-12-14 用户决定·二】整段只有水词时，**保留一个标点**，不要清空。
    //   用户原话：「一是改成保留一个标点吧」。
    //   原因：清空后输入框是空的，编辑器会以为「这一段没内容」→
    //   后续的换行/编号逻辑拿不到这一段，用户看着像「这段丢了」。
    //   保留一个句号：这段仍然存在（可继续编号），但水词已经没了。
    //   ⛔ 只在「原文确实有内容、且被我们清空了」时补；原文本来就没内容 → 原样返回。
    if (!out) {
      const mark = /[。．.！!？?]/.exec(src)?.[0] || '。'
      return mark
    }
    return out
  }

  // ── 口语整理（用户 2026-12-14 需求：把「呃。」「然后呢，」「Oh。」这些整理成人话）──
  //
  // 背景：ASR 会把说话时的停顿写成句号，把口头过渡词留在句首，
  // 于是回填出来是「我再发一段话呃。我。我再发一段话。然后呢，你把…」。
  // 这几条规则**只作用于本次语音回填的那一段**，绝不扫用户手打的历史文字。
  //
  // ⛔ 三条铁律（都是会改语义的操作，代价高）：
  //   1. 碎句合并只在「短句孤零零」时才做，不改正常句子的边界；
  //   2. 重复片段只删**完全相同**的长片段（≥4 字），不删短语避免误伤；
  //   3. 口头连接词只在**句首**删，正文里的「然后」不动。

  /** 句首口头过渡词（口语里没有信息量，但删掉会改变语气 → 做成可配置词表）。 */
  const CONNECTOR_WORDS = ['然后呢', '然后', '那么', '这个呢', '那么呢', '接下来呢', '就是说', '怎么说呢']
  /** 英文感叹词/附和词，独立成句时删掉。 */
  const ENGLISH_FILLERS = ['oh', 'ok', 'okay', 'yeah', 'yes', 'hmm', 'uh', 'um', 'ah', 'wow']

  /** 把一段文字切成「句子」数组（保留句末标点）。 */
  function splitSentences(text) {
    const out = []
    let buf = ''
    for (const ch of String(text ?? '')) {
      buf += ch
      if ('。！？!?；;\n'.includes(ch)) {
        out.push(buf)
        buf = ''
      }
    }
    if (buf) out.push(buf)
    return out
  }

  /** 句子的「正文」部分（去掉首尾空白与句末标点）。 */
  function sentenceBody(sentence) {
    return String(sentence ?? '').replace(/^[\s“”"']+/, '').replace(/[\s。！？!?；;，,、]+$/, '')
  }

  /**
   * R1 碎句合并：孤立的极短句（≤2 字，且不是问句）并到前一句尾巴上。
   * 「我。」→ 前句变成「…我。」；「Oh。」属于英文水词，由 R3 单独处理。
   */
  function mergeTinySentences(sentences) {
    // 【2026-12-14 收紧】孤立的 ≤2 字短句并回前一句，要同时满足三个条件：
    //   ① 前一句**还没收尾**（不以句末标点结束）—— 已经收尾的是完整句子，
    //      把碎片塞进去会变成「我再发一段话我。」这种病句；
    //      真正该合并的是「ASR 断句处被切断的半句」。
    //   ② 碎片不是纯代词/应答词（「我」「你」「好」「是」「对」…）——
    //      这类字单独成句是说话人自己重复，不是断句碎片。
    //   ③ 碎片不是问句/感叹句。
    const PRONOUN = new Set(['我', '你', '他', '她', '它', '咱', '好', '是', '对', '嗯', '呃', '哦', '啊'])
    const out = []
    for (const s of sentences) {
      const body = sentenceBody(s)
      const isTiny = body.length > 0 && body.length <= 2 && !/[？?！!]/.test(s)
      const prev = out.length ? out[out.length - 1] : null
      const prevOpen = prev && !/[。．.！!？?；;：:]\s*$/.test(prev)
      if (isTiny && prevOpen && !PRONOUN.has(body)) {
        // 前一句以句号收尾 → 把句号换成逗号（语气是延续，不是结束）
        const merged = prev.replace(/[。；;]\s*$/, '') + s
        out[out.length - 1] = merged
        continue
      }
      // 【2026-12-14 修】孤立碎片（说话人重复起头的「我。」）直接丢掉。
      //   原判据要求「前一句还没收尾」才合并，但「这是重点。我。」这种是
      //   前一句**已经收尾**、后面跟了个孤零零的「我。」——那是说话人自己
      //   重启了句子，不是 ASR 断句碎片，并进去会变成「这是重点我。」这种病句。
      //   判据：碎片是纯代词/应答词 + 前面一句已收尾 + 后面没有句子跟着
      //   → 丢掉这个碎片。
      const next = sentences[sentences.indexOf(s) + 1]
      if (isTiny && PRONOUN.has(body) && prev && !prevOpen && !next) continue
      out.push(s)
    }
    // 【2026-12-14 新增】R1b：半截句 + 后续句合并。
    //   「你把优化完的。」+「发出来。」→ 用户本意是「你把优化完的发出来」。
    //   判据：前一句以「的/地/得/了/在/和/把/跟/给」等**未完成介词或助词**结尾
    //   （说话说到一半被 ASR 切断了），且后一句**不以问号/感叹号**收尾 → 合并。
    //   ⛔ 只在「前句像半截、后句像补充」时合并，避免把两个独立短句粘成一句。
    const DANGLING = /[的地得了在和把跟给对着]$/
    const merged = []
    for (const s of out) {
      const prev = merged.length ? merged[merged.length - 1] : null
      if (prev) {
        const prevBody = sentenceBody(prev)
        const curBody = sentenceBody(s)
        if (
          prevBody &&
          DANGLING.test(prevBody) &&
          curBody &&
          curBody.length >= 2 &&
          !/[？?！!]/.test(s) &&
          !/[？?！!]/.test(prev)
        ) {
          // 前半截的句号改成逗号，两句合成一句
          merged[merged.length - 1] = prev.replace(/[。；;]\s*$/, '') + s
          continue
        }
      }
      merged.push(s)
    }
    return merged
  }

  /**
   * R2 句首口头连接词清理：只删句首、后面必须跟逗号或正文。
   * 「然后呢，你把…」→「你把…」。正文中间的「然后」不动。
   */
  function stripConnectors(sentences, words) {
    const list = (Array.isArray(words) ? words : parseFillerWords(words))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
    if (!list.length) return sentences
    return sentences.map((sentence) => {
      let s = sentence
      let changed = true
      while (changed) {
        changed = false
        for (const w of list) {
          const e = FILLER_ESC(w)
          // 句首 + 可选逗号 + 后面的内容（必须还有东西，不能整句删空）
          const m = s.match(new RegExp(`^(${e})[，,、]?\\s*(?=\\S)`))
          if (m) {
            s = s.slice(m[0].length)
            changed = true
          }
        }
      }
      return s
    })
  }

  /**
   * R3 英文感叹词独立成句 → 删除：「Oh。」→「」。
   * 只在**整句就是它**时删，不碰句中的英文（"OkHttp" 之类）。
   */
  function stripEnglishFillers(sentences) {
    const out = []
    for (const s of sentences) {
      const body = sentenceBody(s).toLowerCase()
      if (ENGLISH_FILLERS.includes(body)) continue
      out.push(s)
    }
    return out
  }

  /**
   * R4 段内完全重复的长片段去重（≥4 字），保留最后一次出现。
   * 「我再发一段话。我再发一段话。」→ 只留一份。
   * ⛔ 短片段不删：「好的。好的。」这种可能是真重复对话，删了会丢信息。
   */
  function dedupeRepeated(text, minLen = 4) {
    const sentences = splitSentences(text)
    // 先统计每个句子的出现次数（只统计够长的句子：短句重复往往是说话人故意的）
    const seen = new Map()
    for (const s of sentences) {
      const body = sentenceBody(s)
      if (body.length < minLen) continue
      seen.set(body, (seen.get(body) ?? 0) + 1)
    }
    // 【2026-12-14 修】原来先找「最后一次出现的位置」，再 filter 掉**所有**同内容的句子。
    // 问题有两个：
    //   ① filter 的回调下标 i 是**过滤后**数组的下标，不是原下标 →
    //      有前置删除时会把「本该保留的那句」也删掉，最后一次反而丢了；
    //   ② 短句（「我。」）根本不在 seen 里，不算「重复」→ 一律保留，
    //      于是「我再发一段话。我。我再发一段话。」变成「我。我再发一段话。」——
    //      碎片留在最前面，读起来像开场就在说「我」。
    // 现在改成：从后往前扫；**重复的内容只保留最后一次**，
    // 重复内容之间的短碎片一并丢弃（它是重复时带出来的残渣）。
    const out = []
    const used = new Set()
    for (let i = sentences.length - 1; i >= 0; i -= 1) {
      const body = sentenceBody(sentences[i])
      const repeated = seen.get(body) ?? 0
      if (repeated >= 2) {
        if (used.has(body)) continue // 前面那份是重复，丢掉
        used.add(body)
      } else if (body.length < minLen) {
        // 短碎片：只有在它前后有「马上会被删掉的重复句」时才丢
        // （判据：下一句（更靠后）的 body 属于 used 且与本句紧邻）
        const nextBody = i + 1 < sentences.length ? sentenceBody(sentences[i + 1]) : null
        if (nextBody && used.has(nextBody) && seen.get(nextBody) >= 2) continue
      }
      out.unshift(sentences[i])
    }
    return out.join('')
  }

  /**
   * R5 标点归一：连续标点、句末多余标点、中文标点后的多余空格。
   */
  function normalizePunctuation(text) {
    let s = String(text ?? '')
    s = s.replace(/[，,]{2,}/g, '，')
    s = s.replace(/[。.]{2,}/g, '。')
    // 连续重复的同一标点（「真的吗？？」→「真的吗？」）
    // ⛔ 「？！」这种组合不动——它有语义（反问）。
    s = s.replace(/([。！？；;：:，,])\1+/g, '$1')
    // 中文标点后紧跟的英文句点（「真的吗？.」）→ 去掉多余句点
    s = s.replace(/([。！？；;：:])[.．]+/g, '$1')
    s = s.replace(/[，,]([。！？；;：:])/g, '$1')
    s = s.replace(/([。！？；;：:])\s*([一-鿿])/g, '$1$2')
    s = s.replace(/([一-鿿])\s+([一-鿿])/g, '$1$2')
    s = s.replace(/^\s+/, '').replace(/\s+$/, '')
    return s
  }

  /**
   * 口语整理总入口：把一段 ASR 原始输出整理成人写的句子。
   * @param {string} text 原始识别文本
   * @param {object} opts
   *   - fillerWords  水词表（先走 stripFillers）
   *   - connectors    句首连接词表（默认 CONNECTOR_WORDS）
   *   - mergeTiny     是否合并碎句（默认 true）
   *   - dropEnglish   是否删英文感叹词（默认 true）
   *   - dedupe        是否去重长片段（默认 true）
   */
  function tidySpoken(text, opts = {}) {
    const {
      fillerWords = '',
      connectors = CONNECTOR_WORDS,
      mergeTiny = true,
      dropEnglish = true,
      dedupe = true,
    } = opts
    let s = String(text ?? '')
    if (!s.trim()) return s
    // ① 水词
    const cleaned = stripFillers(s, fillerWords)
    if (cleaned !== s) s = cleaned
    // ② 切句
    let sentences = splitSentences(s)
    // ③ 英文水词（整句只有 Oh / OK / Yeah 的先删掉）
    //    【2026-12-14 调顺序】必须早于「碎句合并」：否则「Oh。」会先被并进前一句，
    //    变成「你把优化完的Oh。」，再想按「整句是水词」删就删不掉了。
    if (dropEnglish) sentences = stripEnglishFillers(sentences)
    // ④ 去重（完全相同的句子只留最后一次）
    //    【2026-12-14 调顺序】必须早于「碎句合并」：合并会改写句子文本，
    //    改完就不再「完全相同」，去重就失效了。
    if (dedupe) {
      const deduped = dedupeRepeated(sentences.join(''))
      sentences = splitSentences(deduped)
    }
    // ⑤ 碎句合并
    if (mergeTiny) sentences = mergeTinySentences(sentences)
    // ⑥ 句首连接词（然后呢 / 那么 / 就是说 …）
    sentences = stripConnectors(sentences, connectors)
    s = sentences.join('')
    // ⑦ 标点归一
    return normalizePunctuation(s)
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

  /**
   * 清掉草稿里「最后一段」（整段，不是整篇）。
   * 用户 2026-12-13 要求：长按清除键 = 清当前这一段；再长按一次 = 清上一段。
   * 实现：选中最后一段的全部内容 → 触发 deleteContentBackward，交给编辑器自己删。
   */
  function clearLastSegment(el) {
    if (!el) return false
    const segs = collectEditorSegments(el).filter((seg) => seg.text.trim())
    const last = segs[segs.length - 1]
    if (!last) return false
    const sel = window.getSelection()
    if (!sel) return false
    const range = document.createRange()
    range.selectNodeContents(last.node)
    sel.removeAllRanges()
    sel.addRange(range)
    const ev = new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true, composed: true })
    el.dispatchEvent(ev)
    if (!ev.defaultPrevented) document.execCommand('delete', false)
    return true
  }

  /**
   * 只清理编辑器里最后一段的水词（用户手打的前几段一个字都不动）。
   *
   * 【2026-12-14 修】原来在这里同步读 DOM 判断「有没有变」——但 Lexical 是**异步提交**的：
   * dispatch 之后当次读到的还是旧文本，于是它以为「没变化」就放弃了，表现为
   * 「设置里明明勾了清理口水词，语音里的『嗯/呃』却还在」。
   * 现在改成：先算好要替换成什么，派发事件，然后**等 DOM 落地**再回读校验。
   */
  async function cleanLastSegmentFillers(el, words) {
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
    if (!ev.defaultPrevented) return false
    // Lexical 下一拍才重建 DOM：等它落地，再回读确认真的换掉了
    for (let i = 0; i < 12; i += 1) {
      await sleep(40)
      const now = collectEditorSegments(el).filter((s) => s.text.trim())
      const tail = now[now.length - 1]
      if (tail && tail.text.trim() === cleaned) return true
      if (tail && !/嗯|呃|额|唔|哎|唉|哦|噢|欸|诶/.test(tail.text)) return true
    }
    return false
  }

  /**
   * 整理刚回填的那一段口语：碎句合并、去重、去连接词、去英文水词、标点归一。
   *
   * 【2026-12-14 新增】语音识别的输出有几个固定毛病：
   *   ① 停顿被写成句号 → 「我。」单独成句；「你把优化完的。」+「发出来。」被切断；
   *   ② 同一句说两遍（复述）→ 完全相同的句子出现两次；
   *   ③ 句首口头连接词 → 「然后呢，…」「那么，…」；
   *   ④ 英文感叹词 → 「Oh。」「OK。」单独成句；
   *   ⑤ 重复标点、标点前空格。
   *
   * ⛔ 只清刚回填的**这一段**，不碰用户手打的历史文字。
   * ⛔ Lexical 写入是异步的：派发后必须等它落地再回读确认（同 cleanLastSegmentFillers）。
   */
  async function tidyLastSegment(el, cfg = {}) {
    if (!el) return false
    const segs = collectEditorSegments(el).filter((s) => s.text.trim())
    const last = segs[segs.length - 1]
    if (!last) return false
    const before = last.text.trim()
    const cleaned = tidySpoken(before, {
      fillerWords: cfg.fillerWords,
      connectors: cfg.connectorWords,
    }).trim()
    if (!cleaned || cleaned === before) return false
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
    if (!ev.defaultPrevented) return false
    for (let i = 0; i < 12; i += 1) {
      await sleep(40)
      const now = collectEditorSegments(el).filter((s) => s.text.trim())
      const tail = now[now.length - 1]
      if (tail && tail.text.trim() === cleaned) return true
    }
    return false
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

  /**
   * 右侧面板里「真正在滚」的那个元素（2026-12-13 修）。
   * 语雀式布局下外层是 panelBody（不可滚），文件树/预览各自是内部 scroll 容器（实测 `nArs4W_explorerBody`），
   * 原来直接对 panelBody 调 scrollBy → 一点反应都没有。
   */
  function rightScroller(panel) {
    if (!panel) return null
    const W = window.innerWidth
    let best = null
    let bestRoom = 10
    const consider = (el) => {
      const cs = getComputedStyle(el)
      if (!/auto|scroll|overlay/.test(cs.overflowY)) return
      const room = el.scrollHeight - el.clientHeight
      if (room <= bestRoom) return
      const r = el.getBoundingClientRect()
      if (r.width < 80 || r.height < 60) return
      best = el
      bestRoom = room
    }
    consider(panel)
    for (const el of panel.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.left < W * 0.5 || r.width < 80) continue
      consider(el)
    }
    return best ?? panel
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

    // 面板里没有可选行（例如打开了长文件预览）→ 退回滚动；要滚「真正能滚」的那层
    const target = rightScroller(panel)
    const step = Math.max(80, Math.round((target?.clientHeight || panel.clientHeight || 300) * 0.35))
    switch (key) {
      case 'ArrowUp':
      case 'Up':
        target.scrollBy({ top: -step, behavior: 'instant' })
        swallow()
        return true
      case 'ArrowDown':
      case 'Down':
        target.scrollBy({ top: step, behavior: 'instant' })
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

  /**
   * 录音期间保持页面「有声音输出」，避免 Chrome 把后台标签页冻结（内存节省模式，约 5 分钟）。
   * 做法：AudioContext + 增益几乎为 0 的振荡器；录音结束立刻关掉，不占资源。
   */
  const keepAwake = { ctx: null }
  function startKeepAwake() {
    if (keepAwake.ctx) return
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      gain.gain.value = 0.0001 // 近乎无声，但足以让标签页「在放音」而不被冻结
      osc.frequency.value = 40
      osc.connect(gain).connect(ctx.destination)
      osc.start()
      keepAwake.ctx = ctx
      keepAwake.osc = osc
    } catch {
      keepAwake.ctx = null
    }
  }
  function stopKeepAwake() {
    try {
      keepAwake.osc?.stop()
      void keepAwake.ctx?.close()
    } catch {
      /* ignore */
    }
    keepAwake.ctx = null
    keepAwake.osc = null
  }

  //#region 录音防打断（2026-12-13）
  /**
   * 官方语音插件在两种情况下会主动放弃正在录的音：
   *   ① `document` 的 visibilitychange：页面隐藏（切标签页）且不是转写中 → cancel()
   *   ② `window` 的 blur：窗口失焦（切到别的应用）且正在录音 → cancel()
   * 用户要求「说话过程中切走页面不能中断」，所以这里做两件事：
   *   A. 把 `document.hidden` / `visibilityState` 固定成「可见」（只影响页面内脚本的判断，不改浏览器节流）
   *   B. 拦截注册到 window 的 blur 监听：源码里同时出现 `phase===\`recording\`` 和 `cancel()` 的那个（就是语音插件的），
   *      换成空函数，避免窗口失焦时把录音取消掉
   * 只动这两处，其它 blur / visibility 逻辑（自动保存、通知等）不受影响。
   */
  function keepRecordingAlive() {
    // 先把「真实值」存下来：多实例仲裁要靠它，后面会被覆盖成永远可见
    try {
      keepRecordingAlive.realHidden = () => Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')?.get?.call(document) ?? false
      keepRecordingAlive.realVisible = () => document.visibilityState
    } catch {
      /* ignore */
    }
    try {
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false })
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' })
    } catch {
      /* 改不了就算了，不影响其它功能 */
    }
    const rawAdd = window.addEventListener.bind(window)
    const patched = (type, listener, options) => {
      if (type === 'blur' && typeof listener === 'function') {
        let src = ''
        try {
          src = Function.prototype.toString.call(listener)
        } catch {
          src = ''
        }
        // 语音插件的失焦取消：if (current.current?.phase===`recording`) cancel()
        if (/phase===`recording`/.test(src) && /cancel\(\)/.test(src)) {
          if (window.__dshRemoteKeymap) window.__dshRemoteKeymap.debug.lastBlurGuard = Date.now()
          return rawAdd(type, () => {}, options)
        }
      }
      return rawAdd(type, listener, options)
    }
    try {
      window.addEventListener = patched
    } catch {
      /* 冻结的 window 就跳过 */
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
            engine.lastFinalizeAt = Date.now() // 与观察器互斥：这一次收尾只做一遍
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
      if (!repeating) {
        this.pressAt = Date.now()
        this.pressAction = act.id
      }
      if (repeating && (config.ignoreRepeat || !act.repeat)) {
        swallow()
        return true
      }

      // 语音键：先确认麦克风权限（否则在后台标签页里根本弹不出授权框）
      if (act.id === 'voice' && !repeating) void hintMicPermissionOnce()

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
        return
      }
      this.handleLongPress(act, config)
    },

    /**
     * 长按清除键 = 清掉草稿的最后一段（再长按一次清上一段）。
     * 阈值默认 650ms，可在设置里改（config.longPressMs）。
     */
    handleLongPress(act, config) {
      const started = this.pressAt || 0
      this.pressAt = 0
      this.pressAction = null
      if (!act || !started || !LONG_PRESS_ACTIONS.has(act.id)) return
      if (Date.now() - started < (config.longPressMs ?? 650)) return
      const el = visibleEditor()
      if (el && clearLastSegment(el)) toast(DICT.segmentCleared)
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
      // 【2026-12-13 修】以前直接 querySelector 取第一个编辑器：切过会话后页面上会残留**隐藏的旧编辑器**，
      // 拆行/编号全打到那个看不见的节点上 → 用户看到的正是「换行和编号都没了」。
      // 统一改成「取看得见的那个」（与 focusComposer 同一判据）。
      const el = visibleEditor()
      // ① 先拆行：第二次说的往往粘在第一段尾巴上，不拆开就没法按段编号
      // 【2026-12-10 修·真机】拆行是异步提交的（beforeinput → Lexical 下一拍才重建段落）。
      // 原来拆完立刻编号，读到的还是「一行」，于是编号被静默跳过——用户看到的正是
      // 「换行成功、编号没有」。所以拆行动作发生后必须先等 DOM 落地。
      const didSplit = Boolean(el && voiceState.count >= 2 && splitAppendedSegment(el, before, now))
      if (didSplit) await sleep(200)
      // ② 清口水词（只动刚进来的这一段）
      if (el && cfg.cleanFillers) {
        await cleanLastSegmentFillers(el, cfg.fillerWords)
        await sleep(60)
      }
      // ②b 整理口语（只动刚进来的这一段）
      //   【2026-12-14 新增】修语音识别常见的毛病：停顿被切成碎句（「我。」单独成句）、
      //   同一句说两遍、句首「然后呢」、英文「Oh。」、重复标点。
      //   ⛔ 只清刚回填的这一段，不碰用户手打的历史文字。
      //   ⛔ 必须排在「补标点」之前：整理会把标点归一，补标点是往末尾加。
      if (el && cfg.tidySpeech) {
        await tidyLastSegment(el, cfg)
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
      // 每次收尾都给一句可见反馈：用户能立刻看出「这一次被算成第几段」，
      // 段数停在第 1 段 = 回填没被识别到（比"什么都没发生"好排查得多）。
      toast(voiceState.count >= 2 ? `已编号：${voiceState.count} 段` : `第 ${voiceState.count} 段`)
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
        // 【2026-12-13 修】再加「转写真的结束」这个条件：短句时识别会中途停顿 >800ms，
        // 只看 quiet 会提前收尾（拿到半句）→ 后半句再落进来时已经算完，编号就丢了。
        const activityEl = [...document.querySelectorAll('[data-voice-activity]')].find(
          (node) => node.getClientRects().length > 0,
        )
        const phase = String(activityEl?.getAttribute('data-voice-activity') ?? 'idle')
        const done = phase === 'feedback' || phase === 'idle' || phase === ''
        if ((filled && settled && done) || Date.now() - started > 25000) {
          clearInterval(timer)
          this.punctWatch = null
          engine.lastFinalizeAt = Date.now()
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
    /**
     * 语音阶段观察器（2026-12-13 新增）。
     * 之前「开始录音时快照草稿」只写在按键路径（case 'voice'）里：
     * 用户改用页面上的麦克风按钮、或插件自己 VAD 自动结束时，就没快照、也不触发收尾 →
     * 第二段语音不换行、不编号（用户反馈「这项没有了」）。
     * 现在改成观察官方语音容器的 data-voice-activity：
     *   idle → recording：记下此刻草稿（= 这一段开始前的内容）
     *   recording → 其它：触发 expectVoicePunct()（补标点 + 拆行 + 编号都靠它）
     * 不依赖任何按键路径，三种触发方式都能覆盖。
     */
    watchVoicePhase() {
      if (this.phaseTimer) return
      const readPhase = () => {
        const el = [...document.querySelectorAll('[data-voice-activity]')].find(
          (node) => node.getClientRects().length > 0,
        )
        return String(el?.getAttribute('data-voice-activity') ?? 'idle')
      }
      let last = readPhase()
      let pendingBefore = null // 本段开始前的草稿
      this.phaseTimer = setInterval(() => {
        const phase = readPhase()
        if (phase === last) return
        const prev = last
        last = phase
        if (phase === 'recording') {
          if (store.get().keepAwake !== false) startKeepAwake()
          pendingBefore = readDraft()
          engine.voiceDraftBefore = pendingBefore
          engine.voiceStartedAt = Date.now()
          return
        }
        // 离开录音态 → 等它真正转写完成（feedback / 面板收起），再一次性收尾。
        // ⛔ 不要在「录音→转写」这一瞬间就收尾：那时文字还没回填，
        //    短句更容易被当成「没有新文字」而漏掉整段（用户报的「第一段太短就不编号」）。
        if (prev === 'recording') stopKeepAwake()
        if (prev === 'recording' && pendingBefore !== null) {
          const before = pendingBefore
          pendingBefore = null
          this.finalizeWhenWritten(before)
        }
      }, 400)
    },

    /** 等这次转写把文字真正写进草稿（最长 30 秒），然后拆行 + 编号。 */
    finalizeWhenWritten(before) {
      const started = Date.now()
      let lastText = readDraft()
      let lastChange = Date.now()
      const timer = setInterval(() => {
        const phase = (() => {
          const el = [...document.querySelectorAll('[data-voice-activity]')].find(
            (node) => node.getClientRects().length > 0,
          )
          return String(el?.getAttribute('data-voice-activity') ?? 'idle')
        })()
        const now = readDraft()
        if (now !== lastText) {
          lastText = now
          lastChange = Date.now()
        }
        const grew = now.length > before.length || (now.trim() !== before.trim() && now.trim().length > 0)
        const settled = Date.now() - lastChange > 500
        const done = phase === 'feedback' || phase === 'idle'
        if ((grew && settled && done) || Date.now() - started > 30000) {
          clearInterval(timer)
          if (grew && now.trim() && Date.now() - (engine.lastFinalizeAt || 0) > 2000) {
            engine.lastFinalizeAt = Date.now()
            void engine.finishVoiceSegment(before, now)
          }
        }
      }, 200)
    },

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
      // 多个页面（比如同时开着 Firefox 和 Chrome）都连着本机服务时，按键会被两边同时处理，
      // 结果是「在 Chrome 里按键，反而是后台的 Firefox 开始录音」。仲裁规则：
      //   正在录音/转写 → 一定处理（用户切走了也要能停）
      //   否则 → 只有「窗口有焦点」的页面处理（谁在前台谁响应）
      if (!this.daemonShouldHandle()) return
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

    /** 本页是否该响应本机服务的按键（多页面仲裁）。 */
    daemonShouldHandle() {
      const cfg = store.get()
      if (cfg.multiInstanceGuard === false) return true
      // 本浏览器被明确关掉时，除了「正在录音要收尾」之外一律不响应
      if (cfg.respondRemote === false && !(voiceState?.phase && voiceState.phase !== 'idle')) return false
      const phase = voiceState?.phase
      if (phase && phase !== 'idle') return true
      if (typeof document.hasFocus === 'function' && document.hasFocus()) return true
      // hasFocus 在部分无头/嵌入式环境恒为 false，退回到「真实可见性」
      const realHidden = keepRecordingAlive.realHidden?.()
      return realHidden === false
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
      if (act && LONG_PRESS_ACTIONS.has(act.id)) {
        this.handleLongPress(act, config)
        return
      }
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
      this.watchVoicePhase()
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
      alt: '谷歌遥控器按键对照：正面与右侧面，标着每个键的内置编号',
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

      // ── 本浏览器是否响应遥控器（多浏览器同时开着时用）──
      h('div', { style: { fontSize: '13px', fontWeight: 600, margin: '0 0 6px' } }, t('browserSection')),
      h(
        'label',
        { style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '4px', fontSize: '13px' } },
        h('input', {
          type: 'checkbox',
          checked: config.respondRemote !== false,
          onChange: (e) => patch({ respondRemote: e.target.checked }),
        }),
        h('span', null, t('browserClaim')),
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, `（当前：${currentBrowserFamily()}）`),
      ),
      h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginBottom: '14px' } }, t('browserHint')),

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

      // 口语整理：开/关（修语音识别的碎句、重复、句首连接词…）
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '4px', fontSize: '13px', flexWrap: 'wrap' } },
        h(
          'label',
          { style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
          h('input', {
            type: 'checkbox',
            checked: Boolean(config.tidySpeech),
            onChange: (e) => patch({ tidySpeech: e.target.checked }),
          }),
          h('span', null, t('tidySpeech')),
        ),
      ),
      h(
        'div',
        { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px', fontSize: '13px', flexWrap: 'wrap' } },
        h('input', {
          type: 'text',
          value: String(config.connectorWords ?? ''),
          placeholder: '然后呢,那么',
          onChange: (e) => patch({ connectorWords: e.target.value }),
          style: { flex: '1 1 180px', minWidth: '140px', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '3px 6px', fontSize: '13px' },
        }),
        h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, t('connectorWordsHint')),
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

      // ── 折叠：谷歌遥控器按键对照（正 / 侧面，带内置编号）──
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
        version: '0.8.2',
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
        cleanLastSegmentFillers: (el, w) => cleanLastSegmentFillers(el, w),
        tidySpoken: (text, opts) => tidySpoken(text, opts),
        tidyLastSegment: (el, cfg) => tidyLastSegment(el, cfg),
        splitSentences,
        mergeTinySentences,
        stripConnectors,
        stripEnglishFillers,
        dedupeRepeated,
        normalizePunctuation,
        splitAppendedSegment,
        finishVoiceSegment: (before, now) => engine.finishVoiceSegment(before, now),
        voiceState,
        readDraft,
        clearLastSegment: () => clearLastSegment(visibleEditor()),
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

    // 录音防打断：把「页面隐藏 / 窗口失焦」两个会让官方语音插件取消录音的判断关掉。
    keepRecordingAlive()

    // 本浏览器认领遥控器时，顺手把麦克风权限「预热」一次：前台弹一次授权框，之后后台也能直接录
    void (async () => {
      try {
        if (store.get().respondRemote === false) return
        if ((await micPermissionState()) === 'granted') return
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((track) => track.stop())
      } catch {
        /* 用户拒绝或没有设备：交给语音键按下时的提示 */
      }
    })()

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
    __test: { signatureOf, sameSignature, labelOf, computeDelete, DEFAULT_CONFIG, ACTIONS, numberVoiceSegments, stripFillers, parseFillerWords, splitAppendedSegment, clearLastSegment, visibleEditor, tidySpoken, tidyLastSegment, splitSentences, mergeTinySentences, stripConnectors, stripEnglishFillers, dedupeRepeated, normalizePunctuation },
  }
}})
