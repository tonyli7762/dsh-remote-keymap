# 遥控器按键映射（dsh-remote-keymap）

把遥控器、手柄、小键盘、蓝牙小遥控上的按键，映射成 DeepSeek Harness 网页里的动作：
**语音输入、删字、发送、换行、聚焦输入框、翻消息……** 每个键都能自己指定，还能选「按住说话」还是「按一下开始、再按一下结束」。

> 为什么需要它：电视遥控器上的「语音键」在电脑上根本不会产生键盘事件（它走蓝牙专有通道），
> 而返回键、主页键、方向环这些**是会发键盘事件的**——把它们接过来，就能一边躺着一边用网页里的麦克风说话、删改文字。

---

## 功能

| 动作 | 说明 |
|---|---|
| 语音输入 | 点一下网页里的「开始录音」按钮，等于用鼠标点了它 |
| 删除一个字符 / 一个词 / 清空整段 | 原生编辑命令，走真实输入事件，不会把 `@文件` 变成纯文字 |
| 发送消息 / 换行 | 发送走官方提交接口 |
| 复制草稿 / 聚焦输入框 | 快捷操作 |
| 插入一段文本 | 一键塞常用短语 |
| 消息区向上 / 向下翻 | 长回答不用摸鼠标滚轮 |

- **学习式绑定**：设置页点「学习」→ 按一下那个键 → 立刻绑定，不用记键码。
- **两种语音键行为**：按住说话（松开结束）／按一下开始、再按一下结束。
- **方向键、音量键保持不处理**：绑了会干扰正常打字和系统音量（设置页有提示）。
- **诊断区**：设置页里能实时看到「最近一次按键」，还能一键检测语音按钮选择器是否命中。

## 怎么用

1. 装好插件，刷新网页。
2. 账号菜单 → 设置 → **通用设置** → 找到「遥控器按键映射」。
3. 想让哪个键干活，就在那一行点「学习」，然后按一下遥控器上那个键。
4. 语音键行为按习惯选一种；用遥控器或蓝牙遥控都行。

## 已知限制

- 遥控器上的**语音键本身不产生键盘事件**（走 BLE 专有通道），所以做不到「按语音键说话」，只能借别的键当语音键。
- 按键只会送到**当前有焦点的窗口**：网页不在前台时按遥控器，等于在对别的程序打字。
- 方向键、音量键建议留空：方向键绑了会让输入框里的光标乱跑，音量键绑了会和系统音量打架。
- 映射存在浏览器本地（`localStorage`），换浏览器/清缓存会丢，需要重新学一遍。

## 开发

```bash
node test/smoke.mjs         # 纯逻辑冒烟（17 项）
node test/browser-verify.mjs  # 真浏览器端到端（headless Chrome + CDP，10 项）
bash install.sh             # 装到 ~/.dsh/profiles/web（幂等，自动备份）
bash uninstall.sh           # 卸载
```

`lib/client.js` 是全部逻辑（浏览器端），`lib/index.js` 是空的宿主侧入口。

## English

Map buttons on a TV remote, gamepad or Bluetooth keypad to actions in the DeepSeek Harness web UI:
voice input, delete, send, newline, focus, scroll. Every key is user-assignable via a *Learn* button,
and the voice key can be push-to-talk or toggle. The remote's dedicated voice key does not emit HID
key events, so bind another button for dictation instead. Bindings live in `localStorage`.

MIT.
