# Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入

用**谷歌遥控器**在 DeepSeek Harness 里**说话、发送、换行、删字、翻消息**——
不用碰键盘，少打很多字。网页端和桌面端都能用。

Type with a **Google Remote** inside DeepSeek Harness — **dictate, send,
insert a newline, delete text and scroll**, without touching the keyboard. Works in the browser UI and
in the desktop app.

![谷歌遥控器按键演示 / Remote key demo](assets/demo.gif)

> **为什么需要它**：谷歌遥控器上那颗「语音键」（黑色圆键／助理键）在电脑上**不发键盘事件**，走蓝牙语音通道——
> 2026-12-12 实测：按下时 `/dev/input` 零事件，蓝牙 3 个可订阅私有特征也零通知；
> 但**主页键、返回键、方向环这些会发**——把它们接过来，就能躺着说话、删改、发送。
>
> **Why this exists**: the remote's dedicated voice button (the black Assistant key) emits no key events on a computer —
> measured 2026-12-12: zero `/dev/input` events and zero notifications on all three subscribable vendor characteristics;
> (it goes over a Bluetooth voice channel), while **Home, Back and the D-pad do**. Bind those and you
> can talk, edit and send while lying on the sofa.

> ☕ **觉得好用？** 插件永久免费（MIT）。[点这里支持作者](https://tonyli7762.github.io/dsh-remote-keymap/sponsor.html) —— 完全自愿，不打赏也能用全部功能。
>
> ☕ **Useful?** It is free and MIT. [Buy the author a coffee](https://tonyli7762.github.io/dsh-remote-keymap/sponsor.html) — entirely optional; every feature works either way.

---

## 到底省多少时间 / How much time it saves

**一句话：同样 60 个字，用谷歌遥控器方向键打字约 10–12 分钟，用语音约 1 分钟。**

| 输入方式 | 速度（估算） | 打 60 个字要多久 | 说明 |
|---|---|---|---|
| 谷歌遥控器方向键选字 | **4–6 字/分钟** | **10–15 分钟** | 方向环逐格移动 + OK 确认，一个常用字常要按 3–6 下 |
| 手机 / 电脑键盘 | 30–40 字/分钟 | 1.5–2 分钟 | 基准对照 |
| **本插件 + 语音** | **50–70 字/分钟** | **约 1 分钟** | 说 60 字约 25–30 秒，加上修正与标点 |

- **一段 60 字的话：谷歌遥控器手打 ≈ 12 分钟 → 语音 ≈ 1 分钟，省 90% 以上。**
- 一天写 10 段这样的话：**少按 100 分钟以上**。
- 上面是**估算**（插件无法实测打字速度）：方向键按 4–6 字/分、语音按 50–70 字/分（已算上口误和修改）。

**In one line: for the same 60 characters, D-pad typing takes about 10–12 minutes; dictation takes about 1 minute.**

| Input | Speed (estimate) | 60 characters | Note |
|---|---|---|---|
| D-pad on the remote | **4–6 chars/min** | **10–15 min** | move the ring, press OK — 3–6 presses per common character |
| Phone / physical keyboard | 30–40 chars/min | 1.5–2 min | baseline |
| **This plugin + voice** | **50–70 chars/min** | **about 1 minute** | ~25–30 s of speech plus corrections and punctuation |

- **One 60-character paragraph: ~12 minutes by D-pad vs ~1 minute by voice — over 90% saved.**
- Ten such paragraphs a day: **100+ minutes of button presses saved**.
- These are **estimates** (a plugin can't measure typing speed): 4–6 chars/min for the D-pad, 50–70 chars/min for dictation including corrections.

---

## 功能 / Features

中文：

- **十六个动作**，每个都能自己绑：语音输入、删一个字符、删一个词、清空草稿、发送、换行、复制草稿、聚焦输入框、插入一段文本、光标左右各移一格/一个词、消息区上下翻、进左侧会话栏。（右侧文件面板不用单独绑——光标移到最右再按 → 就会打开。）
- **长按清除键 = 清掉这一段**：短按删一个词；按住 0.65 秒松手，整段清空（只清最后一段，不影响上一段；再长按一次清上一段）。
- **学习式绑定**：设置页点「学习」→ 按一下谷歌遥控器 → 立刻生效，不用记键码。
- **默认值可改**：下表只是出厂默认，随时点「学习」换成你顺手的键，也能点「清除」解绑。
- **三区方向键导航（同一个键两种用法）**：
  - **←**：输入框里**逐字**左移；移到最左再按一次 → 跳进左侧会话列表。
  - **↑**：主会话里向上翻历史；**处在左侧栏里**则向上选会话（↓ 反过来）。
  - **→**：输入框里**逐字**右移；移到最右再按一次 → 打开右侧边栏（文件 / 详情面板），进去后 ↑↓ 翻动面板。
  - **OK**：把输入框里的消息发出去。
- **连说多段自动编号**：接着说，草稿自动排成 `1. …` / `2. …`。
- **自动清理口水词**：默认删掉「嗯/呃/额/唔/哎/唉/哦/噢/欸/诶」，词表可改，只删独立成词的字。
- **整理口语（修识别断句）**：语音识别常见毛病一次修完——停顿被切成的碎句（「我。」单独成句）、
  说话重头的重复句（保留最后一次）、句首的「然后呢/那么」、英文感叹词「Oh。/OK。」、重复标点、半截句被切断
  （「你把优化完的。」+「发出来。」→「你把优化完的发出来。」）。连接词表可改，只删**句首**的。
- **语音键两种行为**：按住说话 / 按一下开始再按一下结束；识别完自动补标点（可关）。
- **翻页有度**：主会话 ↑↓ 每次翻 30%，不会一下跳过头。

English:

- **Sixteen actions**, all rebindable: dictate, delete a character, delete a word, clear the draft, send,
  newline, copy the draft, focus the composer, insert a snippet, move the caret by a character or a word,
  scroll the transcript up/down, jump into the left session list. (The right-hand panel is an extra effect
  of → at the end of the caret — it needs no separate binding.)
- **Long-press the delete key = clear this paragraph**: short press deletes a word; hold ~0.65 s to clear the
  last paragraph only (press again to clear the previous one).
- **Learn-to-bind**: click *Learn* on a row, press the remote key once — done. No keycodes to remember.
- **Defaults are editable**: the table below is only the factory default; use *Learn* to change any key,
  *Clear* to unbind.
- **Three-zone D-pad navigation — every key has two jobs**:
  - **←** moves the caret **one character** inside the composer; press it again at the very start to open the
    left sidebar (session list).
  - **↑** scrolls the transcript in the conversation; inside the session list it selects the previous session
    (↓ the other way).
  - **→** moves the caret one character; press it again at the very end to open the right sidebar (file / details panel),
    where ↑↓ scroll the panel.
  - **OK** sends the draft.
- **Auto-numbered dictation**: keep talking and the draft becomes `1. …` / `2. …`.
- **Filler cleanup**: strips 嗯/呃/额/唔/哎/唉/哦/噢/欸/诶 by default, list editable, only standalone words.
- **Spoken-dictation tidy-up**: fixes what speech recognition gets wrong — pauses split into stray
  periods ("我。" on its own), the same phrase said twice (the last one is kept), sentence-initial 然后呢/那么, English
  "Oh。"/"OK。", duplicated punctuation, and sentences cut mid-phrase
  ("你把优化完的。" + "发出来。" → "你把优化完的发出来。"). The connector list is editable and
  only matches at the **start** of a sentence.
- **Two voice-key modes**: hold-to-talk or press-once-to-start / press-again-to-stop, plus optional
  trailing punctuation.
- **Gentle paging**: ↑↓ scrolls 30% of the viewport at a time.

## 遇到问题？/ Questions?

有问题、装不上、想加功能，请到 **[Discussions](https://github.com/tonyli7762/dsh-remote-keymap/discussions/1)** 留言（中英文都行）；
开 issue 也可以，但讨论区回复更快。

For bugs, install problems or feature requests, please use
**[Discussions](https://github.com/tonyli7762/dsh-remote-keymap/discussions/1)**. Issues are fine too.

## 三步上手 / Three steps

中文：

1. 装好插件 → 刷新网页 → 账号菜单 → 设置 → **通用设置** → 找到「Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入」。
2. 选**按键来源**：只是试试选「浏览器（默认，免安装）」；装了本机服务选「本机服务（更准）」。
3. 在动作表里点「学习」→ 20 秒内按一下谷歌遥控器上的键；回对话页试一下。

English:

1. Install the plugin → reload the page → account menu → Settings → **General** → find
   “Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入”.
2. Pick the **key source**: “Browser (default, nothing to install)” to try it out, or “Local service
   (more accurate)” if you installed `remotekeyd`.
3. Click *Learn* on an action, press the remote key within 20 seconds, then try it in the chat.

## 在市场里怎么找到它 / Finding it in the marketplace

中文：

| 你输入什么 | 能不能搜到 | 说明 |
|---|---|---|
| `dsh-remote-keymap` | ✅ 最准 | 包名，全站唯一 |
| `谷歌遥控器`、`谷歌遥控器` | ✅ | 两个词都能搜到 |
| `remote`、`Google Remote`、`voice` | ✅ | 命中标题与描述里的英文 |

- **入口**：DSH 左侧「插件市场」→ 顶部搜索框。
- **卡片标题**：`Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入` —— 认这个就是本插件。
- **标题下面那行灰色小字 `tonyli7762/dsh-remote-keymap` 是仓库标识**，不是插件名；它用来区分同名插件，也是安装行的定位依据。
- 市场里还有名字相近的「手机遥控」插件（`dsh-gb`、`dsh-mini-remote`）；请认准 **Google Remote + remote voice input** 这一条。

English:

| What you type | Found? | Notes |
|---|---|---|
| `dsh-remote-keymap` | ✅ best match | the package name, unique on the site |
| `谷歌遥控器`, `谷歌遥控器` | ✅ | either term finds it |
| `remote`, `Google Remote`, `voice` | ✅ | matches the English title and description |

- **Where**: DSH left sidebar → *Plugin Marketplace* → the search box on top.
- **Card title**: `Google Remote Voice Input for Agents ｜ 谷歌遥控器智能体语音输入` — that is this plugin.
- **The small grey `tonyli7762/dsh-remote-keymap` under the title is the repository handle**, not the plugin
  name; it tells same-named plugins apart and is what the install line uses.
- A few similarly named *phone-remote* plugins exist (`dsh-gb`, `dsh-mini-remote`); look for
  **Google Remote + remote voice input**.

## 和同类插件有什么区别 / How it differs

中文：

一句话：market 里只有这个插件直接吃**谷歌遥控器上的按键**；同类插件要么用手机，要么用键盘热键。

| | 本项目 | 手机遥控类（dsh-gb / dsh-mini-remote） | 热键听写类（dsh-voice-hotkey / dsh-dictation-hotkey / dsh-voice-scribe） |
|---|---|---|---|
| 按什么 | **谷歌遥控器** | 手机屏幕 | 电脑键盘热键（Alt+V 等） |
| 完全不碰键盘/手机 | ✅ | ⚠️ 要先掏手机 | ❌ 要先按热键 |
| 三区方向键导航 | ✅ | ❌ | ❌ |
| 连说多段自动编号 + 去口水词 | ✅ | ❌ | ❌ |

**适合**：浏览器 + 一颗谷歌遥控器——不用键盘，也不用掏手机。
**不适合**：想用手机远程看进度（用 `dsh-gb` / `dsh-mini-remote`），或键盘就在手边、只想要更顺的听写（用 `dsh-voice-hotkey`）。

English:

In one line: this is the only plugin in the marketplace that drives DSH **straight from a Google Remote's keys**;
the alternatives use either a phone or a keyboard hotkey.

| | This plugin | Phone remotes (dsh-gb / dsh-mini-remote) | Hotkey dictation (dsh-voice-hotkey / dsh-dictation-hotkey / dsh-voice-scribe) |
|---|---|---|---|
| What you press | **Google Remote** | phone screen | keyboard hotkey (Alt+V …) |
| No keyboard, no phone | ✅ | ⚠️ grab your phone first | ❌ press a hotkey first |
| Three-zone D-pad navigation | ✅ | ❌ | ❌ |
| Auto-numbered multi-segment dictation | ✅ | ❌ | ❌ |

**Fits**: a browser with only a Google Remote within reach.
**Does not fit**: remote *watching* progress from a phone (`dsh-gb`, `dsh-mini-remote`) or a keyboard already at hand
with the only wish being smoother dictation (`dsh-voice-hotkey`).

## 默认绑定 / Default bindings

| 动作 / Action | 默认键 / Default | 说明 / Notes |
|---|---|---|
| 语音输入 / Dictate | **主页键 Home**（9 号） | 点页面上的麦克风按钮；再按一次结束并识别 / clicks the mic button; press again to stop |
| 删除一个字符 / Delete a character | **返回键 Back**（8 号） | 原生删除，不会把 `@文件` 变成纯文字 / native edit, keeps `@file` intact |
| 发送消息 / Send | **OK 键 Enter**（3 号） | 走官方提交接口 / official submit path |
| 左侧会话列表 / Session list | **←**（2 号） | 光标在草稿最左再按一次才进 / only when the caret is already at the very start |
| 右侧文件面板 / Right panel | **→**（4 号） | 光标在草稿最右再按一次才进 / only when the caret is at the very end |
| 消息区上翻 / Scroll up | **↑**（1 号） | 每次 30% / 30% of the viewport |
| 消息区下翻 / Scroll down | **↓**（6 号） | 每次 30% / 30% of the viewport |

> 以上全部是**默认值**，可在设置页逐条改；改完只影响你自己的浏览器。
>
> Everything above is a **default**: change any row in the settings page; your changes stay in your browser.

## 谷歌遥控器按键对照（1–14）/ Key map (1–14)

![谷歌遥控器正面与右侧面按键编号 / Numbered keys](assets/remote-diagram-numbered.jpg)

| # | 键 / Key | Linux keycode |
|---|---|---|
| 1 | 上 / Up | 103 |
| 2 | 左 / Left | 105 |
| 3 | OK（中间圆键）/ OK | 353 |
| 4 | 右 / Right | 106 |
| 5 | 音量 + / Volume + | 115 |
| 6 | 下 / Down | 108 |
| 7 | 音量 − / Volume − | 114 |
| 8 | 返回 / Back | 158 |
| 9 | 主页 / Home | 172 |
| 10 | 静音 / Mute | 113 |
| 11 | YouTube | 588 |
| 12 | NETFLIX | 589 |
| 13 | 电源 / Power | 152 |
| 14 | 输入源 / Input | 426 |

- 图上的数字是**按键内置编号**（Linux keycode），与设置页表格里的编号**一一对应**。
- **黑色的圆键（语音助理键）不编号**：它在多数型号上不发键盘事件（声音走蓝牙语音通道），所以接不过来。
  如果你这台按它能在「扫描按键（15 秒）」里刷出键码，就能照常绑定。
- 你的谷歌遥控器型号不同、键位不同也没关系：编号只跟「学习」结果对应，实际以你按下去时表格显示的那一行为准。

- The numbers are the **built-in key codes** (Linux keycodes) and match the numbers shown in the
  settings table one-to-one.
- **The black round button (Assistant / mic) is deliberately not numbered**: on most models it emits no
  key events (the audio goes over a Bluetooth voice channel), so it cannot be captured. If pressing it
  shows a code in *Scan keys (15 s)*, you can bind it like any other key.
- Different remote model? No problem: numbers only need to match what *Learn* reports for your device.

## 两种按键来源 / Two key sources

| 模式 / Mode | 说明 / What it does | 适合 / Best for |
|---|---|---|
| 浏览器 / Browser（默认） | 插件直接听 keydown，免安装；**输入法会吞掉多数谷歌遥控器键**（只报 `Process`/229） / listens to keydown; zero install, but the IME swallows most remote keys | 上架给别人用 / shipping to others |
| 本机服务 / Local service | `tools/remotekeyd.py` 直接读 `/dev/input/event*`（按设备名自动发现）并 `EVIOCGRAB` 独占，键名永远准确 / reads evdev directly and grabs the device, exact key names | 自己这台 Linux 机器 / your own Linux box |

装本机服务 / Install the service:

```bash
sudo usermod -aG input "$USER"          # 读 /dev/input 需要 input 组，之后重新登录
bash tools/install-daemon.sh --grab     # 装好并启动 / install and start
curl -s http://127.0.0.1:8941/healthz   # {"grabbed":true,"device":"/dev/input/event13"}
```

> 不需要独占就去掉 `--grab`。卸载 / Uninstall：
> `systemctl --user disable --now remotekeyd && rm ~/.config/systemd/user/remotekeyd.service`

## 平台支持 / Platforms

| 功能 / Feature | Linux | Windows | macOS |
|---|---|---|---|
| 设置页、绑定表、页面按钮面板 / Settings, bindings, panel | ✅ | ✅ | ✅ |
| 本机服务（直读 evdev）/ Local service | ✅ | ❌ | ❌ |
| 谷歌遥控器真实按键信号 / Real key signal | ✅ | ❌（RawInput 无实现） | ❌（IOKit 无实现） |

插件本体是纯浏览器 JS；Windows / macOS **未在真机验证**（能装、能开设置页，但读不到谷歌遥控器按键）。
The plugin body is plain browser JavaScript; Windows and macOS are **not verified on real hardware**
(it installs and opens the settings page, but cannot read the remote's keys).

## 语音键状态机 / Voice-key state machine

| 当前阶段 / Phase | 按一下的结果 / Result |
|---|---|
| 空闲 / idle | 开始录音 / starts recording |
| 正在录音 / recording | 结束并识别 / stops and transcribes |
| 识别中 / transcribing | 安静跳过 / silently ignored |
| 失败 / failed | 点「重新录音」 / clicks *record again* |
| 模型未就绪 / model not ready | 提示「语音还没准备好」 / says the model is still downloading |

- 状态取自官方语音组件的 `[data-voice-activity]`，不是猜按钮文案。
- 语音功能依赖官方「语音输入」组件已启用（网页端一般已有；桌面端需要显式装，见
  [`docs/marketplace.md`](docs/marketplace.md)）。

## 已知限制 / Known limits

- 谷歌遥控器语音键本身通常不发键盘事件，只能借主页键等代替。
- 按键只送到**有焦点的窗口**；网页不在前台时按谷歌遥控器等于在别的程序里打字。
- 方向键/音量键已改成可用，但**绑了会占用光标移动和系统音量**，不想要就在设置里「清除」。
- 绑定存在浏览器 `localStorage`，换浏览器或清缓存会丢，需要重新学。

- The remote's own voice button normally emits no key events; another key stands in for it.
- Keys go to the **focused window** only.
- D-pad / volume bindings work but **compete with caret movement and system volume**; clear them if
  you don't want that.
- Bindings live in `localStorage`: switching browsers or clearing storage means re-learning.

## 开发 / Development

```bash
node test/smoke.mjs            # 纯逻辑冒烟 / logic smoke test
node test/browser-verify.mjs   # 真浏览器端到端 / end-to-end in headless Chrome
node test/sidebar-nav.mjs      # 侧栏导航 / session-list navigation
node test/binding-numbers.mjs  # 默认绑定↔图上编号 / defaults ↔ key numbers
bash install.sh                # 装到 web profile（幂等）/ install into the web profile
bash uninstall.sh              # 卸载 / uninstall
```

`lib/client.js` 是全部逻辑 / all of the logic; `lib/index.js` is the (empty) host entry.

### 文案检查 / Wording check

- `bash tools/check-wording.sh`：禁止对外文案出现「电视 / 大屏 / 机顶盒」，统一叫「谷歌遥控器」（已接入发版门禁）。

## 上架与许可 / Publishing and license

- npm 是真正的分发源；插件市场（dsh-market / awesome-dsh-plugin）从 npm 与仓库读取。
  详见 [`docs/marketplace.md`](docs/marketplace.md)。
- npm is the real distribution channel; the marketplaces read from npm and this repository.
  See [`docs/marketplace.md`](docs/marketplace.md).
- 安装 / Install: `dsh plugin --profile web add dsh-remote-keymap`
- 许可证 / License: MIT.
