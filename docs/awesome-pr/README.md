# awesome-dsh-plugin 收录 PR · 操作手册

**状态**：材料已全部备好并校验通过，**等仓库满 1 天**即可提。

⛔ **时间门槛**：仓库创建于 `2026-12-09T15:46:24Z`，CI 要求满 1 天
→ **最早 2026-12-10 15:46 UTC = 北京时间 2026-12-10 23:46** 之后提。
（CI 自动检查这一项，早提会被红叉挡回；**不需要**在满 1 天后推空提交重触发，gate 结论会自己刷新。）

---

## 一、提 PR 前必须先完成的两件事（在本仓库做）

| # | 事项 | 怎么做 | 验证 |
|---|---|---|---|
| 1 | **加 topic `dsh-plugin`** | 仓库页 https://github.com/tonyli7762/dsh-remote-keymap → 右侧 **About** → **Topics** 那行的齿轮 ⚙️ → 输入 `dsh-plugin` → 回车 | 刷新后 About 里出现灰色标签 |
| 2 | **建 GitHub Release** | 仓库页 → **Releases** → **Draft a new release** → Tag 选 `v0.3.5` → Title `v0.3.5` → 正文粘 `docs/release-body.md` 内容 → **Publish release** | Releases 列表里出现 v0.3.5 |

> Release 不是收录的硬门槛（我们发 npm，不走 `tarball:` 字段），但市场会显示下载量，值得做。

---

## 二、提 PR 的完整步骤

### 步骤 1 · Fork 上游仓库

打开 https://github.com/awesome-dsh-plugin/awesome-dsh-plugin → 右上角 **Fork** → 确认。

Fork 后的地址：`https://github.com/tonyli7762/awesome-dsh-plugin`

### 步骤 2 · 在 GitHub 网页上新建文件（不需要 git 命令）

1. 打开 fork 后的仓库，切到分支 **`main`**（右上角分支下拉框）
2. 点 **Add file** → **Create new file**
3. 文件名框里输入完整路径：

   ```
   data/plugins/tonyli7762__dsh-remote-keymap.yml
   ```

   ⚠️ **必须是 `tonyli7762__dsh-remote-keymap.yml`**（双下划线）。CI 要求文件名由 `url` 推导出的 slug 决定，写错直接红叉。

4. 内容粘贴 `data-plugins-tonyli7762__dsh-remote-keymap.yml` 的**全部内容**
5. 底部 **Commit changes** → 保持默认分支 `main` → 选 **Commit changes**（直接提交到 main 最省事）
   - 想留个分支也行，CI 一样跑

### 步骤 3 · 开 PR

1. 打开 https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/compare/main...tonyli7762:awesome-dsh-plugin:main
   （或从自己 fork 的仓库页点 **Pull requests** → **New pull request**）
2. 确认 base 是 `awesome-dsh-plugin/awesome-dsh-plugin` 的 `main`，compare 是你的 `main`
3. **标题**：`Add tonyli7762/dsh-remote-keymap`
4. **正文**：粘 `PR-BODY.md` 里 ``` 代码块内的内容
5. 点 **Create pull request**

### 步骤 4 · 看 CI

CI 依次检查：
1. 条目数 ≤ 3（我们 1 条 ✅）
2. `dsh.bundle` manifest（✅ 已声明）
3. 仓库满 1 天（⛔ 23:46 前会红）
4. `awesome-lint` + 站点构建

**红叉时看提示**：CI 会明确说要改什么。改完推到同一分支即可，**不需要重开 PR**。

**被打了 `held: author` 标签** = 维护者要求改点东西，不是被拒。按评论改 → 推同一分支 → **留一条评论说明改了什么** → 等复审。标签不会自动摘掉。

---

## 三、几条容易踩的坑（来自 contributing.md）

| 坑 | 说明 |
|---|---|
| **只声明 `dsh.client` 会被拒** | 必须有 `dsh.bundle`（含 `cordis.patch.yml`）。我们已补 ✅ |
| **描述含 `: ` 必须加引号** | 否则 YAML 解析成嵌套 key。我们的 en/zh 都加了引号 ✅ |
| **PR 最多 3 条** | 我们 1 条 ✅ |
| **不要手改两个 README** | 它们是脚本生成的。我们只加 `data/plugins/` 下一个文件 ✅ |
| **不要在 YAML 里写注释** | 注释会变成条目内容的一部分 |
| **不要碰别人的条目** | 我们只新增自己那一个文件 |
| **`npm:` 键不能手写** | 映射从 registry 自动采集。我们没写 ✅ |
| **描述不能夸大** | 评审会拿代码核。我们只说功能、没写数字 ✅ |
| **`tarball:` 别用 `latest/download/`+带版本号文件名** | 下次发版就 404。我们没用该字段 ✅ |
| **官方 `@deepseek-ai/*` 要放 peerDependencies** | 我们**没有任何** @deepseek-ai 依赖（纯 react + primitives），不适用 ✅ |
| **镜像可能把 `-stage` 占位当 latest** | 已实测 npmmirror 的 latest = 0.3.5 ✅ |

---

## 四、本地自查（可选，能提前发现文件名/url 写错）

```sh
git clone https://github.com/tonyli7762/awesome-dsh-plugin.git
cd awesome-dsh-plugin
npm ci && node scripts/generate-readme.mjs
```

这条命令跑的就是 CI 那套条目校验，出错会以非零退出并打印原因。

⚠️ **本地重新生成 README 后不要把生成结果一起提交** —— 历史上造成过 296 条 PR 中 218 条无法合并。
我们只提交 `data/plugins/tonyli7762__dsh-remote-keymap.yml` 这**一个文件**。

---

## 五、我们仓库侧已就绪的证据

| 项 | 状态 |
|---|---|
| `package.json` → `dsh.bundle.patch` | ✅ `./cordis.patch.yml` |
| 仓库根 `cordis.patch.yml` | ✅ 存在 |
| npm `dist-tags.latest` | ✅ `0.3.5` |
| npm tarball 可下载 | ✅ HTTP 200 / 158437 B |
| npm `repository.url` 指回本仓库 | ✅ `git+https://github.com/tonyli7762/dsh-remote-keymap.git` |
| `icon` 位图可下载 | ✅ HTTP 200 + 真 PNG 头 |
| `screenshots.json` 在自己仓库 | ✅ 3 张（已加入 git） |
| 仓库 public | ✅ |
| topic `dsh-plugin` | ⛔ 待加 |
| 仓库满 1 天 | ⛔ 2026-12-10 15:46 UTC 后 |
