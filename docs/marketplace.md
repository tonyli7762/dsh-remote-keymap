# 上架资料（插件市场 / npm / GitHub）

> 这份文件是「怎么把它摆到货架上」的资料包：渠道清单、能否收费、跨平台结论、
> 以及可直接复制粘贴的商店文案与提交用 YAML。
> 事实来源见每节末尾的「证据」，都是本机实测或拉下来的原始数据，不是印象。

---

## 一、能上哪儿（按「值不值得做」排序）

| # | 渠道 | 要做什么 | 谁会用到这里 | 值不值 |
|---|---|---|---|---|
| 1 | **npm**（`npmjs.com`） | `npm publish` 一个公开包，名字建议 `dsh-remote-keymap` | DSH 市场**只收录 npm 上有版本的包**才会显示版本号与一键安装 | ★★★ 必做，是另外几个渠道的前提 |
| 2 | **awesome-dsh-plugin**（[列表](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) / [站点](https://awesome-dsh-plugin.com)） | 提一个 PR，加**一个** YAML：`data/plugins/<owner>__<repo>.yml` | 这是 DSH 官方推荐的社区索引，15082 条；`dsh 0.2.1+` 的「插件 → 发现 → 索引源」直接读它 | ★★★ 必做，PR 门槛低（见 §五） |
| 3 | **dsh-market / dshmarket.com** | 不用单独提交，它读上面同一份索引 | 应用内市场 UI，一键装/升级 | ★★ 自动获得 |
| 4 | **GitHub 仓库 + Release** | 打 tag、发 release、仓库加 topic `dsh-plugin` | 清单里的 `install` 命令、`icon`/`screenshots` 都从 GitHub raw 抓 | ★★★ 必做（其它渠道都指向它） |
| 5 | **npmmirror / 腾讯云 npm 镜像** | 不用做，npm 发布后自动同步 | 国内网络下市场走镜像才快 | ★★ 自动获得 |
| 6 | **dsh-find-plugin**（让 agent 自己找插件） | 不用做，读同一索引 | 对话里让 agent 搜插件的人 | ★ 自动获得 |

**没有其它「官方商店」了。** 我翻过本机市场缓存 `/home/li/.dsh/profiles/web/.dsh-market/`：
只有 `discovery-compatibility-v1.json`（npm 源）与 `discovery-github-compatibility-v1.json`（GitHub 源）两套索引；
日志里实际请求的也只有 `registry.npmmirror.com/dsh-plugin-catalog`、`mirrors.cloud.tencent.com/npm/dsh-plugin-catalog`、
`awesome-dsh-plugin.com/plugins.json` 三处。所以「GitHub + 市场」之外，剩下的就是 **npm 本体**——它才是真正的分发源。

> 证据：
> - `~/.dsh/profiles/web/.dsh-market/state.json`、`log.ndjson`（含上面三个 URL 的请求记录）
> - `https://registry.npmmirror.com/dsh-plugin-catalog/latest` → `description: "The DeepSeek Harness plugin catalog (15082 entries)"`，
>   `readme` 说明它就是 `awesome-dsh-plugin.com/plugins.json` 的 npm 镜像，`index.json` 是给 `Plugins → Discover → Index sources` 用的 format-1 索引。

---

## 二、能收费吗

**结论：这套生态里没有「付费插件」的通道。** 清单是 CC0 的公开索引，npm 公开包谁都能下，
`dsh plugin add` 也没有授权校验环节，所以**做不了「不付钱就装不上」**。

能落地的三种收钱方式（按推荐度）：

1. **免费开源 + 赞助**（最省事）：README 里放爱发电 / 赞赏码 / GitHub Sponsors。
   同一份索引里有 236 条提到「订阅 / 付费」，绝大多数是「用你自己的订阅/API」，不是插件本身卖钱。
2. **免费版 + 付费增强版**：公开版功能完整，增强版（比如「多设备切换」「云端同步绑定」「企业批量部署」）
   放私有 npm / GitHub private repo，用激活码或 license 校验。代价是：市场条目只能链接公开版，
   增强版得自己搞支付与发码。
3. **企业定制 / 上门部署**：按项目报价，签合同。这个和上不上架无关。

不建议：在插件里塞试用期/联网校验。审查者会当成「描述不实」打回，而且 README 明确写了
「这条清单不做质量评级，但描述必须与代码一致」。

---

## 三、跨平台适配（Linux / macOS / Windows）

这个插件是**两半**，要分开说：

| 部分 | 形态 | Linux | macOS | Windows | 说明 |
|---|---|---|---|---|---|
| 按键映射本体（`lib/client.js`） | 纯浏览器 JS，跑在 DSH 网页端 / 桌面端的渲染进程里 | ✅ | ✅ | ✅ | 不碰系统 API。来源选「浏览器」时，靠的是浏览器自带的 `BrowserHome` / `BrowserBack` 这类键名，**三个系统一样能用** |
| `remotekeyd` 本地服务（`tools/remotekeyd.py`） | 直接读 `/dev/input/event*`（evdev） | ✅ | ❌ | ❌ | 只有它能抓到「被输入法吞掉的键」和鼠标/手柄事件。macOS 要 IOKit，Windows 要 RawInput/HID，**目前都没写** |

所以现在的准确说法是：

- **「浏览器」来源：三平台都能装、都能用**（前提是遥控器/小键盘在系统里被认成键盘，Windows 上表现为多媒体键/浏览器键）。
- **「本机服务」来源：仅 Linux**。macOS / Windows 上这一档会连不上 `127.0.0.1:8941`，
  面板里会提示服务未启动——功能降级，不会崩。
- **Win / macOS 是按代码推断，未在真机验证**；上架文案不要写「三平台已验证」。

### ⚠️ 商店文案必须提示的一件事：语音按钮依赖官方组件

「语音输入」这个动作的本质是**点击页面上的麦克风按钮**，而那个按钮由 DSH 官方的
`@deepseek-ai/dsh-experimental-voice-input-bundle` 提供，**不在本插件里**。

| 端 | 麦克风按钮默认有没有 |
|---|---|
| 网页端 | 一般有（侧栏 插件 → 官方 → 语音输入 → 启用 + 下载模型约 240MB） |
| **桌面端** | **默认没有**，且插件管理里常常**看不到**「语音输入」这一项 |

桌面端这一项是官方已知问题（anywhere-labs/dsh-desktop commit `12be4d2`，2026-09-24）：
上游 `listBundles` 只把安装锚点 `package.json` 的 **dependencies** 里出现的可选包列为「官方可选」，
桌面端把该 bundle 间接装进来 → 插件管理永远不提供它。修法见 README 的
「⚠️ 语音功能的前提」一节。

→ **文案建议**：在「语音输入」这一行注明「需官方语音输入组件已启用；桌面端默认不启用，
详见 README」。否则用户装完发现没有麦克风按钮，会当成插件坏了。

> 证据：
> - https://github.com/anywhere-labs/dsh-desktop/commit/12be4d2f7c938531fd7c9dd4eae653b0719cb72c
> - 本机实测：`~/.dsh/profiles/desktop/package.json` 的 `dependencies` 里没有语音 bundle →
>   插件管理「官方」栏为空；补上 `dependencies` + `dsh.profile.bundles` 两处后按钮出现（用户 12-09 目视确认）。

---

## 四、商店文案（可直接复制）

**一句话（英文，清单必填，单行、句号结尾）**

> Map a TV remote, gamepad or keypad to DeepSeek Harness actions — dictate, delete a character, send, newline, scroll — with per-key rebinding and a voice key that works as a real state machine.

**一句话（中文）**

> 把电视遥控器、手柄或小键盘的按键映射成 DeepSeek Harness 里的动作：语音输入、删字、发送、换行、滚动，每个键都能自定义，语音键按第二次就结束并识别。

**分类**：`remote`（Remote & Mobile 远程与移动端）

**安装命令**

```sh
dsh plugin --profile web add dsh-remote-keymap
```

**技术优势（写进 README / 详情页的那五条）**

1. **映射的是动作，不是按键。** 15 个动作（语音输入、删一个字符/一个词、清空草稿、发送、换行、复制草稿、聚焦输入框、插入一段文本、光标左右各一格/各一个词、消息区上下翻），换设备只改绑定，不动代码。
2. **两种按键来源。** ①浏览器直吃：零安装、三平台通用；②本机服务 `remotekeyd`：读 evdev，能把被输入法吃掉（浏览器只收到 `Process/229`）的键救回来，还能顺手用方向键调系统音量。
3. **语音键是一个状态机，不是一个按钮。** 空闲→开始录音；录音中→结束并识别；识别中→安静跳过（不弹「没找到」）；失败→自动点「重新录音」；模型没就绪→明确告诉你「语音还没准备好」。依据是官方语音插件的 `[data-voice-activity]` 阶段，而不是猜按钮文案。
4. **语音结束自动补标点。** 默认补句号，可换逗号/问号/叹号或关掉；判定用 800 ms 静默 + 20 s 窗口 + 迟到兜底，已经以标点结尾就不重复补。
5. **设置面板不添乱。** 三步上手（选来源→学习绑定→回对话页试）、20 秒就学、Esc 取消、冲突检测、遥控器正侧面**实拍**编号图、15 秒按键扫描；暗色/浅色两套主题都跟手走；配置存 `localStorage`，卸载不残留。
6. **说话之前先告诉你前提。** 设置页顶部直接标出「当前系统」和每项功能在三个系统上的可用性；
   语音功能依赖官方语音输入组件，桌面端默认未启用（官方已知问题），README 给了一行修法。

**图标**：`assets/icon-180.png`（180×180 PNG，深色圆角底）
**截图**：`assets/screenshot-settings-dark.png`、`assets/screenshot-settings-light.png`、`assets/screenshot-key-numbers.png`

> 清单的 `icon` / `screenshots` 字段是从 **GitHub raw** 抓的，所以我放在仓库的 `assets/` 下，
> 文件名保持稳定；`npm pack` 里不带 `assets/`（省体积），反正市场不读 npm 的图。

---

## 五、提交用的 YAML（awesome-dsh-plugin）

新建 `data/plugins/<owner>__dsh-remote-keymap.yml`（`<owner>` 换成你的 GitHub 用户名，文件名必须和 url 推出的 slug 一致）：

```yaml
url: https://github.com/<owner>/dsh-remote-keymap
name: <owner>/dsh-remote-keymap
category: remote
description:
  en: Map a TV remote, gamepad or keypad to DeepSeek Harness actions — dictate, delete a character, send, newline, scroll — with per-key rebinding and a voice key that works as a real state machine.
  zh: 把电视遥控器、手柄或小键盘的按键映射成 DeepSeek Harness 里的动作：语音输入、删字、发送、换行、滚动，每个键都能自定义，语音键按第二次就结束并识别。
icon: https://raw.githubusercontent.com/<owner>/dsh-remote-keymap/main/assets/icon-180.png
```

自动检查项（不过就直接红叉）：文件名 slug、`url` 形状、`category` 取值、`description.en` 非空单行、`icon` 必须 GitHub 托管且是位图。
有人会读：描述是否属实、分类是否贴切、`name` 是否写成 `owner/repo`。

---

## 六、发布清单（还差什么）

| 步骤 | 命令 / 动作 | 卡在哪 |
|---|---|---|
| 1 | 把 `package.json` 的 `homepage` / `repository.url` 改成真实仓库地址 | **需要你给 GitHub 用户名**（现在是占位的 `github.com/li/…`） |
| 2 | `npm login` → `npm publish` | 需要 npm 账号（没账号我可以带你注册） |
| 3 | `git tag v0.3.0 && git push --tags` + 发 GitHub Release | 需要仓库已经在 GitHub 上 |
| 4 | 提 PR 到 `awesome-dsh-plugin` | 需要 1–3 完成 |
| 5 | （可选）`dsh plugin --profile web add dshmarket` 自测市场里能否搜到 | 本机已装市场，可直接验 |

**当前包状态**：`npm pack --dry-run` → 13 个文件、151.5 kB（已排除 `*/*.bak-*`、`bin/build-*.mjs`、`tools/__pycache__`、`tools/keylog.jsonl`）。
