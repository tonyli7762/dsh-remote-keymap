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

### 三种「制定按键功能」的方式

| 方式 | 怎么做 | 注意 |
|---|---|---|
| 学一个键 | 点该动作行的「学习」→ 行变「按键中…」→ 按遥控器上的键 | 按下就立刻写入，不用点保存；重复的键会被新绑定覆盖 |
| 取消某个键 | 点该行的「清除」 | 只解绑这一个动作，其它不受影响 |
| 全部复原 | 卡片最底「恢复默认」 | 默认只有两个：主页键=语音输入、返回键=删除一个字符 |

### 卡片里每个控件是干什么的

| 控件 | 作用 |
|---|---|
| 启用映射（开关） | 总开关。关掉后所有按键恢复浏览器原生行为 |
| 语音键行为：按住说话 / 按一下开始、再按停止 | 「按住」= 按住时开始录音、松手结束；「按一下」= 按一次开始、再按一次结束 |
| 动作表（11 行） | 语音输入、删除一个字符、删除一个词、清空输入框、发送、换行、复制、聚焦输入框、插入文字、向上滚动、向下滚动 |
| 检测语音按钮 | 立刻探测当前页面能不能找到麦克风按钮，绿色显示它读到的按钮名 |
| 语音按钮选择器 | 备用：DSH 改版后按钮名字变了，在这里补一条 CSS 选择器即可，不用改代码 |
| 插入文字 | 「插入文字」动作要插入的内容（默认「你好」） |
| 诊断（最后按下的键） | 显示最近一次按键的 Key / keyCode，用来确认「这个键到底报什么码」 |

## 已知限制

- 遥控器上的**语音键本身不产生键盘事件**（走 BLE 专有通道），所以做不到「按语音键说话」，只能借别的键当语音键。
- 按键只会送到**当前有焦点的窗口**：网页不在前台时按遥控器，等于在对别的程序打字。
- 方向键、音量键建议留空：方向键绑了会让输入框里的光标乱跑，音量键绑了会和系统音量打架。
- 映射存在浏览器本地（`localStorage`），换浏览器/清缓存会丢，需要重新学一遍。

## 截图

| 设置卡片 | 冲突提示 |
|---|---|
| ![卡片](https://raw.githubusercontent.com/OWNER/dsh-remote-keymap/main/test/verify-screenshot.png) | ![冲突](https://raw.githubusercontent.com/OWNER/dsh-remote-keymap/main/test/conflict-screenshot.png) |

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

## 两种按键来源（重要）

| 模式 | 说明 | 适合 |
|---|---|---|
| 浏览器（默认） | 插件直接听浏览器 keydown。免安装，但**输入法会把多数遥控器键吃掉**（只报 `Process`/229），返回键在英文态会变成 `Backspace` 去删字 | 上架市场给别人用 |
| 本机服务 | `tools/remotekeyd.py` 直接读 `/dev/input/event15` 并用 `EVIOCGRAB` 独占，键名永远准确、不受输入法影响；音量的两个键由它调 `pactl` | 自己这台机器 |

装本机服务（一次性，脚本会自己写 systemd 单元）：

```bash
sudo usermod -aG input "$USER"          # 读 /dev/input 需要 input 组，之后重新登录
bash tools/install-daemon.sh --grab      # 装好并启动
curl -s http://127.0.0.1:8941/healthz    # {"grabbed":true,"device":"/dev/input/event15"}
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

### 语音结束后自动补标点

说完一段话、再按一次主页键（或松手）结束录音时，识别结果写进输入框后会**自动补一个标点**，
默认「。」。设置卡片里「语音结束后补标点」可以换成「，」「？」「！」或「不补」。

- 结尾已经是标点（。，、！？；：… 等半角/全角）就不重复补，不会出现「。。」
- 补在**光标处**（说完话光标就停在识别文字末尾），不会把你写了一半的句子挤到最后
- 识别是异步的，插件会等文本稳定 700ms 再补，短句长句都不会漏
