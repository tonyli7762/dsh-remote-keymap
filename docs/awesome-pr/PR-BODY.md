# PR 正文（复制到 awesome-dsh-plugin 的 PR 描述框）

## 标题

```
Add tonyli7762/dsh-remote-keymap
```

## 正文

> ✅ 2026-12-10 17:10 已同步到 GitHub PR #22138（正文 4262 字符，API 实读含「Link text」段）。

```markdown
- [x] I added **one file** at `data/plugins/<owner>__<repo>.yml` — that single file is the whole submission. The READMEs are regenerated on `main` after merge: don't edit them by hand, and you don't need to commit them either / 我新增了一个 `data/plugins/<owner>__<repo>.yml` 文件——**这一个文件就是全部投稿**。README 会在合并后由 `main` 自动重新生成：不要手工编辑，也不需要提交
- [x] My repo's `package.json` declares **`dsh.bundle`** (not just `dsh.client`) — [example](../blob/main/contributing.md) / 仓库 `package.json` 已声明 `dsh.bundle`（只有 `dsh.client` 无法安装）
- [ ] My repo is at least **1 day old** / 仓库创建满 1 天
- [x] `category` is one of `agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun` ([full list with descriptions](../blob/main/contributing.md)), and themes/skins go under `theme` / `category` 取值正确（完整清单见 contributing.md），主题/皮肤类请用 `theme`
- [x] Description states what the plugin does, no superlatives / 描述只说功能，不带营销词
- [x] My repo has the `dsh-plugin` topic / 仓库已打 `dsh-plugin` topic

- **Link text / 链接文字**：`dsh-remote-keymap ｜ 谷歌遥控器智能体语音输入` —— 希望列表里同时看到英文包名和中文显示名（仓库地址在 `url` 字段和列表的图标链接里，不会丢）。如果维护者更希望统一成 `owner/repo`，直接改即可，我没有异议。
  If you'd rather keep the link text as `owner/repo`, change it freely — the repo URL is already in `url`, so nothing is lost.

---

# 谷歌遥控器智能体语音输入 / Google Remote Voice Input for Agents

用**谷歌遥控器**（Chromecast / Google Remote）在 DeepSeek Harness 里**说话、发送、换行、删字**，不用碰键盘。

Use your **Google Remote** in DeepSeek Harness to dictate, send, insert a newline and delete
text, without touching the keyboard.

> 为什么需要它 / Why: 谷歌遥控器的「语音键」在电脑上不产生键盘事件（走蓝牙专有通道），
> 但**主页键、返回键、方向环**是发键盘事件的 —— 把它们接过来，就能躺着说话、改字、发消息。
> The dedicated voice button emits no HID key events, but **Home, Back and the D-pad do**.

## 名称 / Names

| 用途 | 名称 |
|---|---|
| 安装用的包名（ASCII） | `dsh-remote-keymap` |
| 显示名 · 中文界面 | **谷歌遥控器智能体语音输入** |
| 显示名 · 英文界面 | **Google Remote Voice Input for Agents** |

- 安装命令里只有 ASCII 包名，**中文只用于显示，不参与安装路径**，不会带来任何安装问题。
- The install path is the ASCII package name; Chinese is display-only.
- 显示名跟随界面语言自动切换（`locale/zh.json`、`locale/en.json` 的 `meta.title`），
  英文用户与中文用户看到的都是自己的语言。

## 做什么 / What it does

**日常四个动作**（默认已绑好两个）：

| 动作 / Action | 默认绑定 / Default | 说明 |
|---|---|---|
| 语音输入 / dictation | **主页键 Home** | 等价于点页面上的「开始录音」；再按一次 = 结束并识别 |
| 删除一个字符或一个词 / delete a character or word | **返回键 Back** | 原生编辑命令，走真实输入事件，不会把 `@文件` 变成纯文字 |
| 发送消息 / send | 自选 / bind your own | 走官方提交接口 |
| 换行 / newline | 自选 / bind your own | 插入换行而不是发送（DSH 输入框是 Lexical，原生换行方式在它上面是假成功） |

**全部 15 个动作 / All fifteen actions**：语音输入、删除一个字符、删除一个词、清空草稿、发送、
换行、复制草稿、聚焦输入框、插入一段文本、光标左/右移一个字、光标左/右移一个词、消息区上翻/下翻。
**Fifteen actions in total**, every one rebindable from the settings panel.

- **学习式绑定 / Learn-to-bind**：点「学习」→ 按一下那个键 → 立刻生效，不用记键码。
- **两种语音键行为 / Two voice modes**：按住说话（松开结束）／按一下开始、再按一下结束。
- **语音结束自动补标点**（句号 / 逗号 / 问号 / 叹号，可关）。
- **连续语音自动编号**：同一草稿里连说多段自动编成 1. 2. 3.（只有 1 段时不编号）。
- **方向键、音量键默认不处理**，避免干扰正常打字和系统音量。

## 在哪能用 / Where it runs

| | 网页端 / Browser UI | 桌面端 / Desktop app |
|---|---|---|
| 设置页、动作绑定表、页面按钮面板 | ✅ | ✅ |
| 语音输入 | ✅ | ✅（需先启用官方语音组件，见下） |
| 本机服务模式（读 evdev，救回被输入法吞掉的键） | ✅ 仅 Linux | ✅ 仅 Linux |

| 平台 / Platform | 插件本体 / Plugin body | 本机服务 / Local service |
|---|---|---|
| Linux | ✅ 全部功能 | ✅ `remotekeyd` 读 `/dev/input`，按键名永远准确、不受输入法影响，还能用方向键调系统音量 |
| Windows | ✅ 可装可用（浏览器直吃按键） | ❌ 无对应实现（Windows 是 RawInput） |
| macOS | ✅ 可装可用（浏览器直吃按键） | ❌ 无对应实现（macOS 是 IOKit） |

- 插件本体是**纯浏览器 JS**，三平台都能装、都能开设置页（Windows / macOS 未在真机验证，已在 README 注明）。
- **桌面端（Electron）与网页端是同一套界面**，插件本体照常工作；桌面端**默认没启用**官方语音组件，
  README 里给了两行修法（`dependencies` + `dsh.profile.bundles` 两处都要加）。
- 非 Linux 上「语音输入」这类动作**仍然可用**（点页面上的麦克风按钮），只是读不到谷歌遥控器的真实按键。

> The plugin body is plain browser JavaScript, so it installs on all three platforms.
> `remotekeyd` reads Linux `/dev/input` only; Windows (RawInput) and macOS (IOKit) have no counterpart.

## 怎么工作 / How it works

**两种按键来源 / Two key sources**

1. **浏览器直吃 / Browser keys** — 免安装、三平台通用；缺点是输入法会把多数谷歌遥控器键吃掉（只报 `Process`/229）。
2. **本机服务 `remotekeyd` / Local service** — 直接读 `/dev/input/event*`（按设备名自动发现，不写死编号），
   `EVIOCGRAB` 独占，键名永远准确。

**语音键是状态机 / The voice key is a state machine**：空闲 → 开始录音；录音中 → 结束并识别；
识别中 → 安静跳过；失败 → 自动点「重新录音」。判据是官方语音插件的 `[data-voice-activity]` 阶段，
不是猜按钮文案。

## 装 / Install

```sh
dsh plugin --profile web add dsh-remote-keymap
```

装好刷新页面 → 账号菜单 → 设置 → 通用设置 → 「谷歌遥控器智能体语音输入」。

本机服务（Linux，可选）：

```sh
npx --yes dsh-remote-keymap-install-daemon
```

## 截图 / Screenshots

已在本仓库 `screenshots.json` 声明 4 张：谷歌遥控器**正面 + 右侧面按键编号图**、谷歌遥控器实拍图、
设置页深色 / 浅色。Screenshots are declared in the plugin's own repository via `screenshots.json`,
so they can be updated without a pull request here.

## Entry checks / 条目自查

- `package.json` declares `dsh.bundle` (`./cordis.patch.yml`), and the file is at the repository root.
- Published to npm as `dsh-remote-keymap`; `dist-tags.latest` is `0.3.6` and the tarball downloads.
- The repository is public and carries the `dsh-plugin` topic.
- No official `@deepseek-ai/*` packages are declared, so there is nothing to put in `peerDependencies`.
- `description.en` is a single line stating what the plugin does, with no superlatives.
```
