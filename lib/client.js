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
      const sig = { key: m.key, code: m.code ?? '', keyCode: m.keyCode ?? 0, location: 0 }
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
        version: '0.3.0',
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
      el.textContent = `/* dsh-remote-keymap：只约束自己渲染的元素，不碰宿主样式 */`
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
