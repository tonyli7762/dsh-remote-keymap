# V2EX 分享节点发帖草稿

**标题**：用电视遥控器在浏览器里打字：说一句、按一个键就发出去（开源插件）

**正文**：

家里有 Chromecast / Google TV 遥控器的可以试试这个：把遥控器按键接到 DeepSeek Harness 网页端上，
躺着说话、发送、删字、翻消息，不用碰键盘。

- 主页键 = 语音输入（再按一次结束并识别）
- OK 键 = 发送
- 返回键 = 删一个字
- 方向键 = 光标 / 翻消息；草稿最左再按 ← 跳侧栏、最右再按 → 进右侧面板

省时对比（估算）：同样 60 个字，遥控器方向键手打要 10–12 分钟，语音约 1 分钟。
插件本体 Linux/Windows/macOS 都能装；Linux 另有本机服务（读 /dev/input，键名不被输入法吞）。

⚠️ 遥控器上那颗黑色助理键**不发键盘事件**（实测 evdev 和蓝牙 GATT 都没信号），只能用主页键代替。

安装：
```bash
dsh plugin --profile web add dsh-remote-keymap
```

GitHub：https://github.com/tonyli7762/dsh-remote-keymap
市场：https://awesome-dsh-plugin.com/p/tonyli7762/dsh-remote-keymap/

MIT、免费、无遥测。有问题回帖或提 issue。
