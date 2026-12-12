# V2EX 分享节点发帖草稿（中英双语 + 动图）

**标题**：用谷歌遥控器在浏览器里打字：说一句、按一个键就发出去（开源插件）

---

**正文**：

家里有 Chromecast / Google TV 谷歌遥控器的，可以试试这个：把谷歌遥控器按键接到 DeepSeek Harness 网页端，
躺着说话、发送、删字、翻消息，不用碰键盘。

![演示动图](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/demo.gif)

（图不动就点这里看：https://github.com/tonyli7762/dsh-remote-keymap#readme ）

**按键怎么分（每个键两种用法）**

- **主页键**：语音输入（再按一次结束并识别）
- **OK 键**：发送
- **返回键**：删一个字
- **←**：输入框里逐字左移；到最左再按一次 → 跳进左侧边栏
- **→**：逐字右移；到最右再按 → 打开右侧边栏，进去后 ↑↓ 翻动
- **↑ ↓**：主会话里翻历史；在左侧边栏里则选会话

**省多少时间（估算）**

| 方式 | 打 60 个字 | 备注 |
|---|---|---|
| 谷歌遥控器方向键手打 | 约 10–12 分钟 | 一格一格选字 |
| 语音输入 | 约 1 分钟 | 说完自动断句、编号、去掉「嗯/呃」 |

**装法**

```bash
dsh plugin --profile web add dsh-remote-keymap
```

插件本体纯 JS，Linux / Windows / macOS 都能装；Linux 另有可选的本机服务（读 `/dev/input`，键名不会被输入法吞掉）。

已知限制：谷歌遥控器上那颗黑色助理键**不发任何键盘事件**（实测 evdev 无事件、厂商 GATT 也无通知），所以用主页键代替。

（中文在上、英文在下 —— 英文版英文在上、中文在下）

---

**English**

Plug a Google TV / Chromecast remote into DeepSeek Harness's web UI and dictate, send, delete and scroll
without touching a keyboard.

![demo](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/demo.gif)

- **Home**: start/stop dictation · **OK**: send · **Back**: delete one character
- **←**: move the caret one character; at the very start it opens the left sidebar
- **→**: move one character; at the very end it opens the right sidebar (↑↓ scroll inside it)
- **↑ ↓**: scroll the conversation; inside the left sidebar they pick the previous/next session

Time saved: ~10–12 min to thumb-type 60 Chinese characters on a D-pad vs ~1 min by voice.

```bash
dsh plugin --profile web add dsh-remote-keymap
```

MIT, plain JS, installs on Linux/Windows/macOS. Known limit: the black Assistant button sends no key events
at all, so the Home key is used instead.
