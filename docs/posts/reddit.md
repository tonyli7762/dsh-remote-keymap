# Reddit post draft (r/GoogleTV · r/selfhosted · r/DeepSeek) — English + 中文

**Title (English)**: I turned a Google TV remote into a dictation keyboard for a browser app

**Title (中文，发中文社区时用)**: 我把谷歌遥控器变成了浏览器里的语音键盘

**Body (English, post this first)**:

If you have a Chromecast / Google TV remote lying around, it can type for you.

![demo](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/demo.gif)

I built a small open-source plugin for DeepSeek Harness (a coding agent with a web UI) that binds the
remote's keys to dictation and editing — every key has two jobs:

- **Home** = start/stop dictation (the page's own mic)
- **OK** = send
- **Back** = delete one character
- **Left** = move the caret one character; press again at the very start to open the left sidebar
- **Right** = move one character; press again at the very end to open the right sidebar (↑↓ scroll it)
- **Up / Down** = scroll the transcript; inside the sidebar they select sessions

Time saved: typing 60 Chinese characters with a D-pad takes ~10–12 minutes; dictating them takes ~1 minute.

```bash
dsh plugin --profile web add dsh-remote-keymap
```

Plain JS, installs on Linux, Windows and macOS. On Linux there's an optional daemon reading `/dev/input`
(EVIOCGRAB) so key names stay exact and aren't swallowed by input methods.

Known limit: the black Assistant button emits no key events at all (verified — no evdev event, no
notification on any vendor GATT characteristic), so use Home instead.

Repo: https://github.com/tonyli7762/dsh-remote-keymap · MIT

---

**中文版（发中文社区 / 回复中文提问时用）**

闲置的 Chromecast / Google TV 谷歌遥控器能替你打字。

![演示动图](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/demo.gif)

我做了一个开源小插件，把谷歌遥控器按键接到 DeepSeek Harness（带网页端的编程 Agent）上：

- **主页键**：开始 / 结束语音输入（用页面自己的麦克风）
- **OK**：发送 · **返回**：删一个字
- **← / →**：逐字移光标；到最左 / 最右再按一次 → 打开左侧边栏 / 右侧边栏
- **↑ / ↓**：翻历史；在左侧边栏里则切换会话

省时：同样 60 个字，谷歌遥控器手打约 10–12 分钟，语音约 1 分钟。

```bash
dsh plugin --profile web add dsh-remote-keymap
```

MIT；Linux / Windows / macOS 都能装。已知限制：黑色助理键不发键盘事件，用主页键代替。
