# 上游 Discussions 开串草稿（category: Plugins）

**标题**：dsh-remote-keymap ｜ 谷歌遥控器智能体语音输入（Google Remote Voice Input for Agents）— 问题与建议请在这里留言

**正文**：

这是一个问题反馈帖，配合市场条目
[tonyli7762/dsh-remote-keymap](https://github.com/tonyli7762/dsh-remote-keymap) 使用。

![演示动图](https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/assets/demo.gif)

**它解决什么**
把 Google TV / Chromecast 谷歌遥控器当成输入法：主页键说话、OK 发送、返回删字、方向键移光标；
← 在草稿最左再按一次进左侧边栏，→ 在最右再按一次开右侧边栏。

**装法**
```bash
dsh plugin --profile web add dsh-remote-keymap
```

**有问题请按这个格式回帖**，我看到会跟进：

```
系统：Linux / Windows / macOS
DSH 版本：
现象：（截图或录屏更好）
复现步骤：
```

已知限制：谷歌遥控器上的黑色助理键不发任何键盘事件（evdev 与厂商 GATT 都实测过），请用主页键代替。

---

**English**

Issue thread for the marketplace entry
[tonyli7762/dsh-remote-keymap](https://github.com/tonyli7762/dsh-remote-keymap).

Turns a Google TV remote into a dictation keyboard for the DeepSeek Harness web UI:
Home dictates, OK sends, Back deletes a character, the D-pad moves the caret; Left at the very start of the
draft opens the left sidebar, Right at the very end opens the right sidebar.

```bash
dsh plugin --profile web add dsh-remote-keymap
```

When reporting a problem, please include: OS, DSH version, what happened (screenshot/recording welcome),
and the steps to reproduce.

Known limit: the black Assistant button emits no key events at all — use Home instead.
