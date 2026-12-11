# Google TV remote voice input ｜ 谷歌遥控器语音输入

用**谷歌遥控器**（Chromecast / Google TV）在 DeepSeek Harness 网页里**说话、发送、换行、删字**——
不用碰键盘，少打很多字。

![遥控器按键演示](assets/demo.gif)

> 为什么需要它：遥控器上真正的「语音键」在电脑上**不会产生键盘事件**（走蓝牙专有通道），
> 但**主页键、返回键、方向环这些是会发键盘事件的**——把它们接过来，就能一边躺着，
> 一边用网页里的麦克风说话、删改文字、发出消息。

---

> ☕ **觉得好用？** 插件永久免费（MIT）。[点这里支持作者](https://tonyli7762.github.io/dsh-remote-keymap/sponsor.html)
> —— 打赏完全自愿，不点也照样能用到全部功能。

---

## 功能

**日常就用这四个**（下面的绑定是**默认值，全部可在设置页改**；改完不会影响别人）：

| 动作 | 默认绑定（**可改**） | 说明 |
|---|---|---|
| 语音输入 | **主页键** | 点一下网页里的「开始录音」按钮，等于用鼠标点了它（**需官方语音组件已启用**，见下方「已知限制」） |
| 删除一个字符 / 一个词 | **返回键** | 原生编辑命令，走真实输入事件，不会把 `@文件` 变成纯文字 |
| 发送消息 | **OK 键（Enter）** | 发送走官方提交接口 |
| 换行 | 自选 | 在输入框里插一个换行（不是发送） |

其余动作（清空整段、复制草稿、聚焦输入框、插入一段文本、消息区上下翻）也都留着，按需要自己绑。

- **学习式绑定**：设置页点「学习」→ 按一下那个键 → 立刻绑定，不用记键码。
- **两种语音键行为**：按住说话（松开结束）／按一下开始、再按一下结束。
- **连说多段自动编号**：一段一段接着说，草稿自动排成 `1. …` / `2. …` / `3. …`（第二段常被语音粘在第一段尾巴上，插件会自动拆行）。
- **自动清理口水词**：把「嗯、呃、额、唔、哎、唉、哦、噢、欸、诶」这类语气词删掉，词表可在设置里改；只删独立成词的字，不动「额度」「金额」这种词中间的字。
- **方向键、音量键保持不处理**：绑了会干扰正常打字和系统音量（设置页有提示）。
- **面板分三段**：① 三步上手（选按键来源）→ ② 动作绑定表 → ③ 两组折叠（遥控器按键对照、高级/排错）。
  日常只用得到前两段，排错的东西默认收起。
- **遥控器按键对照图**：正面 + 右侧面，每个键标着它的**内置按键编号**，绑键时对着图找就行。

## 怎么用（三步）

1. 装好插件，刷新网页 → 账号菜单 → 设置 → **通用设置** → 找到「Google TV remote voice input ｜ 谷歌遥控器语音输入」。
2. **选按键来源**（卡片第 1 步的那个单选）：
   - 只是试试 → 选「浏览器（默认，免安装）」；
   - 装了本机服务 → 选「本机服务（更准）」，键名不会被输入法吃掉。
3. **给动作绑键**：在表里找到要用的动作（比如「语音输入」），点右边的「学习」，
   20 秒内按一下遥控器上的那个键 —— 按下就写进去了，不用点保存。
4. **回对话页试一下**：按那个键。想换键，再点一次「学习」重新按；想解绑，点「清除」。

> 两个默认已经绑好：**主页键 = 语音输入**、**返回键 = 删除一个字符**。
> 主页键默认是「按一下开始 / 再按一下结束」，所以第二次按它是**结束录音并识别**。

### 三种「制定按键功能」的方式

| 方式 | 怎么做 | 注意 |
|---|---|---|
| 学一个键 | 点该动作行的「学习」→ 行变「按键中…」→ 按遥控器上的键 | 按下就立刻写入，不用点保存；重复的键会被新绑定覆盖 |
| 取消某个键 | 点该行的「清除」 | 只解绑这一个动作，其它不受影响 |
| 全部复原 | 卡片最底「高级」里的「重置全部绑定与设置」 | 默认只有两个：主页键=语音输入、返回键=删除一个字符 |

### 卡片里每个控件是干什么的

**日常用得到的（卡片上半部分）**

| 控件 | 作用 |
|---|---|
| 启用映射（开关） | 总开关。关掉后所有按键恢复浏览器原生行为 |
| 按键来源（第 1 步） | 浏览器 / 本机服务，二选一，见下文「两种按键来源」 |
| 动作表（15 行） | 语音输入、删字符/删词/清空、发送、换行、复制、聚焦、插入文字、光标左右移动 ×4、上下翻页 ×2 |
| 语音键行为 | 「按住说话」= 按住时录音、松手结束；「按一下开始」= 按一次开始、再按一次结束 |
| 语音结束后补标点 | 识别完成时自动补 。/，/？/！，结尾已有标点则不补 |
| 连说多段自动编号 | 每多说一段自动加 `1.` `2.` …，第 2 段起自动拆行（发送/清空后重新从 1 开始） |
| 清理口水词 | 默认开。删掉「嗯/呃/额…」这类语气词；词表可改，只删独立出现的词 |

**默认收起的两块（用到才展开）**

| 控件 | 作用 |
|---|---|
| 遥控器按键对照 | 你的遥控器**实拍图**的正面 + 右侧面，每个键标着内置按键编号，绑键时对着找 |

**不在面板上、但需要时在哪找**

| 想干什么 | 去哪 |
|---|---|
| 按了没反应，想知道浏览器到底收到了什么 | **第 2 步下面**的「扫描按键（15 秒）」 |
| 语音键按了没反应 | **「语音键」小节**里的「检测语音按钮」 |
| 改了 DSH 版本、语音按钮文案变了 | **「高级」**折叠里的「语音按钮选择器」，补一条 CSS 选择器即可 |
| 想全部从头再来 | **「高级」**折叠里的「重置全部绑定与设置」 |
| 想改「插入一段文本」插什么 | 给那个动作绑好键后，**输入框会出现在该动作正下方** |

### 遥控器按键对照

![遥控器正面与右侧面按键编号](docs/remote-keys.jpg)

- 图上的数字是按键的**内置编号**（Linux keycode，`/dev/input/event*` 里读到的那个数）。
- 绑键后表格里显示的是**浏览器收到的键名**（`BrowserHome`、`BrowserBack`…），两者不是一回事，别混。
- **语音键本身不发任何键盘事件**（不同型号可能没有这个键），所以默认用**主页键**代替它——也可以绑到任意你顺手的键。
- 底图是**你这台遥控器的照片**（`docs/remote-photo.png`），编号是按照片坐标贴上去的：改照片或挪编号只改
  [`bin/build-diagram.mjs`](bin/build-diagram.mjs) 里的 `KEYS`，然后跑一次 `node bin/build-diagram.mjs`。
- 设置面板里内联的是同一次生成的 JPEG（data URI），`node bin/build-diagram.mjs --check` 可校验两者是否一致。

## 已知限制

- 遥控器上的**语音键本身不产生键盘事件**（走 BLE 专有通道），所以做不到「按语音键说话」，只能借别的键当语音键。
- 按键只会送到**当前有焦点的窗口**：网页不在前台时按遥控器，等于在对别的程序打字。
- 方向键、音量键建议留空：方向键绑了会让输入框里的光标乱跑，音量键绑了会和系统音量打架。
- 映射存在浏览器本地（`localStorage`），换浏览器/清缓存会丢，需要重新学一遍。

### ⚠️ 语音功能的前提：官方「语音输入」组件必须已启用

本插件的「语音输入」动作做的是**点击页面上的麦克风按钮**。如果那个按钮根本不存在，按了会提示「没找到，换个选择器」。

麦克风按钮由 DSH 官方的 **语音输入 Bundle** 提供，不在本插件里：

| 端 | 现状 | 怎么办 |
|---|---|---|
| 网页端 | 一般已具备 | 若没有 → 侧栏 **插件 → 官方 → 语音输入** → 启用 → 下载并准备模型（约 240MB） |
| **桌面端（Electron）** | **默认没有，且插件管理里常常看不到「语音输入」这一项** | 见下方「桌面端语音怎么补上」 |

**桌面端语音怎么补上**（官方组件没被启用时的修法，已在本机实测通过）：

桌面端的 profile 里，这个 bundle 必须**同时**出现在两个地方，只加一处不生效：

```jsonc
// ~/.dsh/profiles/desktop/package.json
"dependencies": {
  "@deepseek-ai/dsh-experimental-voice-input-bundle": "0.2.2-rc.1"   // ← 没有这行，插件管理看不到它
},
"dsh": { "profile": { "bundles": [
  "@deepseek-ai/dsh-experimental-voice-input-bundle"                   // ← 没有这行，不生效
] } }
```

然后在桌面端 profile 目录里 `pnpm add "@deepseek-ai/dsh-experimental-voice-input-bundle@<与你的 dsh 同 rc 号的版本>"`，
重启桌面端。

- ⛔ **版本号要对齐你桌面端内置的 dsh**（桌面端 app.asar 里能看到 `dshVersion`）。装错会被 DSH **静默禁用**，
  界面照样没有麦克风，只在 `~/.dsh/logs/desktop-next.log` 里留一行 `disabling profile plugin row "speech-to-text"`。
- ⛔ **别直接 `pnpm add` 裸包名**：npm 的 `latest` 标签指向很老的版本，要显式写 rc 号。
- 桌面端后端**不归 systemd 管**：`systemctl --user stop dsh-desktop-next` 之后 Electron 进程还活着，
  要再 `kill -TERM <Electron 主进程 PID>`，否则改依赖时可能挂死。
- 麦克风授权按「来源」记录，桌面端页面地址带**随机端口**，端口一变就要重新点一次「允许」。

## 截图

市场详情页用 [`screenshots.json`](screenshots.json) 里声明的 4 张（顺序即展示顺序）：

| ① 遥控器按键编号（正面 + 右侧面） | ② 遥控器实拍 |
|---|---|
| ![按键编号](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/screenshot-key-numbers.png) | ![遥控器照片](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/docs/remote-photo.png) |

| ③ 设置页（深色） | ④ 设置页（浅色） |
|---|---|
| ![深色](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/screenshot-settings-dark.png) | ![浅色](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/screenshot-settings-light.png) |

回归测试截图（设置卡片 / 按键冲突提示）：

| 设置卡片 | 冲突提示 |
|---|---|
| ![卡片](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/test/verify-screenshot.png) | ![冲突](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/test/conflict-screenshot.png) |

## 开发

```bash
node test/smoke.mjs         # 纯逻辑冒烟（17 项）
node test/browser-verify.mjs  # 真浏览器端到端（headless Chrome + CDP，10 项）
bash install.sh             # 装到 ~/.dsh/profiles/web（幂等，自动备份）
bash uninstall.sh           # 卸载
```

`lib/client.js` 是全部逻辑（浏览器端），`lib/index.js` 是空的宿主侧入口。

## English

Use your **Google TV remote** (Chromecast / Google TV) in DeepSeek Harness — in the browser UI and
in the desktop app — to **dictate, send, insert a newline and delete text**, without touching the
keyboard.

> Why: the remote's dedicated voice button does not emit HID key events, but its **Home, Back and
> D-pad keys do**. Bind those and you can talk, edit and send while lying on the sofa.
> Every key is user-assignable via a *Learn* button. Bindings live in `localStorage`.

**The four everyday actions** (two are bound by default):

| Action | Default | Notes |
|---|---|---|
| Dictate | **Home** | Clicks the page's "start recording" button; press again to stop and transcribe |
| Delete a character / a word | **Back** | Native editing command through a real input event, so `@file` is not turned into plain text |
| Send | bind your own | Goes through the official submit path |
| Newline | bind your own | Inserts a newline instead of sending (the composer is Lexical, where the naive newline "succeeds" and does nothing) |

**Fifteen actions in total**, all rebindable: dictate, delete a character, delete a word, clear the
draft, send, newline, copy the draft, focus the input, insert a snippet, cursor left/right by one
character, cursor left/right by one word, scroll the message area up/down. Also included: two voice
key modes (hold-to-talk / press-once-to-start and press-again-to-stop), optional trailing punctuation,
automatic numbering of consecutive voice segments in one draft, and the D-pad / volume keys left
alone by default so ordinary typing and system volume keep working.

**Where it runs**

| | Browser UI | Desktop app |
|---|---|---|
| Settings page, binding table, on-page key panel | ✅ | ✅ |
| Dictation | ✅ | ✅ (needs the official voice bundle enabled first — see the Chinese section) |
| Local service mode (reads evdev) | ✅ Linux only | ✅ Linux only |

| Platform | Plugin body | Local service |
|---|---|---|
| Linux | ✅ everything | ✅ `remotekeyd` reads `/dev/input`, key names are exact and IME-proof, D-pad also adjusts system volume |
| Windows | ✅ installs and runs (browser key events) | ❌ no counterpart (RawInput) |
| macOS | ✅ installs and runs (browser key events) | ❌ no counterpart (IOKit) |

The plugin body is plain browser JavaScript on all three platforms (Windows and macOS are not verified
on real hardware — stated as such in the Chinese section). On non-Linux systems dictation still works
through the on-page microphone button; what you cannot get is the remote's real key signal.

**Two key sources**: the browser's own keydown events (zero install, every platform, but the input
method swallows most remote keys and reports `Process`/229), or the local `remotekeyd` service on
Linux (`/dev/input` with `EVIOCGRAB`, device discovered by name, never by a hard-coded event number).
The voice key is a state machine — idle starts a recording, recording stops and transcribes,
transcribing is skipped silently, a failure re-clicks the retry button — driven by the official voice
plugin's `[data-voice-activity]` phase rather than by guessing at button labels.

```sh
dsh plugin --profile web add dsh-remote-keymap
```

MIT.

## 各平台能用哪些功能

| 功能 | Linux | Windows | macOS |
|---|---|---|---|
| 插件本体（设置页、按键绑定、页面按钮面板） | ✅ | ✅ | ✅ |
| **本机服务模式**（`remotekeyd` 直读 `/dev/input`） | ✅ **只有 Linux** | ❌ | ❌ |
| 语音键 / 音量键 / Hold 的真实按键信号 | ✅ | ❌ 无信号源 | ❌ 无信号源 |

- 插件本体是纯浏览器 JS（Win/macOS 可装可开设置页，**未在真机验证**）；`remotekeyd` 依赖 Linux 的
  `/dev/input`，Windows 是 RawInput、macOS 是 IOKit，没有对应实现。
- 非 Linux 上，「语音输入」这类动作**仍然可用**（点页面上的麦克风按钮），只是**读不到遥控器的真实按键** ——
  换句话说：能映射，但遥控器按下去电脑收不到信号。

## 两种按键来源（重要）

| 模式 | 说明 | 适合 |
|---|---|---|
| 浏览器（默认） | 插件直接听浏览器 keydown。免安装，但**输入法会把多数遥控器键吃掉**（只报 `Process`/229），返回键在英文态会变成 `Backspace` 去删字 | 上架市场给别人用 |
| 本机服务 | `tools/remotekeyd.py` 直接读 `/dev/input/event*`（**自动按设备名发现，不写死编号**）并用 `EVIOCGRAB` 独占，键名永远准确、不受输入法影响；音量的两个键由它调 `pactl` | 自己这台机器 |

装本机服务（一次性，脚本会自己写 systemd 单元）：

```bash
sudo usermod -aG input "$USER"          # 读 /dev/input 需要 input 组，之后重新登录
bash tools/install-daemon.sh --grab      # 装好并启动
curl -s http://127.0.0.1:8941/healthz    # {"grabbed":true,"device":"/dev/input/event13"}   ← 编号会随插拔变，别写死
```

> 不需要独占设备就去掉 `--grab`：按键仍会传给系统（能用，但可能触发系统默认行为）。
> 卸载：`systemctl --user disable --now remotekeyd && rm ~/.config/systemd/user/remotekeyd.service`

然后在插件卡片里把「按键来源」切到 **本机服务**。

实测按键表（2026-12-06，读设备所得，14 键全部确认）：

| 物理键 | Linux keycode | 插件里看到 |
|---|---|---|
| 返回 | 158 | `BrowserBack` / 166 |
| 主页 | 172 | `BrowserHome` / 172 |
| OK（中间圆键） | 353 | `Enter` / 13 |
| 静音 | 113 | `AudioVolumeMute` / 173 |
| YouTube | 588 | `Key588` / 588 |
| NETFLIX | 589 | `Key589` / 589 |
| 电源 | 152 | `Key152` / 152 |
| 输入源 | 426 | `Key426` / 426 |
| 音量 + / − | 115 / 114 | `AudioVolumeUp` / 175、`AudioVolumeDown` / 174 |
| 方向 | 103/108/105/106 | `ArrowUp/Down/Left/Right` / 38/40/37/39 |

### 语音键是怎么工作的（状态机，不是「点一个按钮」）

语音插件在不同阶段渲染的按钮完全不同，所以语音键按下去做什么，取决于**当前阶段**：

| 当前阶段 | 按语音键的结果 |
|---|---|
| 空闲 | 开始录音 |
| 正在录音 | **结束录音并识别**（这就是「再按一下结束」） |
| 正在识别 / 正在唤醒 | 什么都不做，安静跳过（不弹任何提示，等下一次按） |
| 识别失败 / 没听到声音 | 点「重新录音」，直接再录一遍 |
| 语音模型没准备好 | 提示「语音还没准备好（模型在下载）」，而不是报「没找到」 |

- 只有**按钮真的不在页面上**时才会提示「没找到，换个选择器」。
- 「按住说话」模式：按下开始、**松手结束**；松手时如果已经在识别中，就安静结束，不会重新开录。

### 语音结束后自动补标点

说完一段话、再按一次主页键（或松手）结束录音时，识别结果写进输入框后会**自动补一个标点**，
默认「。」。设置卡片里「语音结束后补标点」可以换成「，」「？」「！」或「不补」。

- 结尾已经是标点（。，、！？；：… 等半角/全角）就不重复补，不会出现「。。」
- 补在**光标处**（说完话光标就停在识别文字末尾），不会把你写了一半的句子挤到最后
- 识别是异步的，插件会等文本稳定 700ms 再补，短句长句都不会漏

## 上架（npm / 插件市场）

详细资料（渠道对比、能否收费、三平台适配结论、可直接复制的商店文案与提交用 YAML）见
[`docs/marketplace.md`](docs/marketplace.md)。

一句话版：

- **npm 是真正的分发源**，DSH 市场只收录 npm 上有版本的包；
- 再向 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提一个 YAML（`data/plugins/<owner>__dsh-remote-keymap.yml`）；
- 应用内市场 dsh-market 与 `dshmarket.com` 读同一份索引，不用单独提交；
- 图标/截图放仓库 `assets/`（`icon-180.png`、`screenshot-*.png`），市场从 GitHub raw 抓；
- 生态**没有付费通道**，想收钱只能「免费开源 + 赞助」或「免费版 + 私有增强版」。
