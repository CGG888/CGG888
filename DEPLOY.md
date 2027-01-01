# mtoo.vip — 发布与维护说明

风格：**Liquid Glass（液态玻璃）**，取自 stylekit.top 的 liquid-glass 规范：
纸面底 `#f3f2ed`、墨色 `#202929`、深海底 `#25414a`、薄雾 `#e4efeb`、焦点 `#557b79`；
玻璃只用在**操作层**（浮动导航胶囊、胶囊按钮），正文与卡片一律用实色面 `#fcfcfa`；
系统字体 400/500/600，圆角 24px（卡片）/ 999px（按钮与导航），页宽 1120px，section 间距 88px。
没有霓虹、没有彩虹描边、没有发光。零依赖静态站，没有任何构建步骤、没有 npm 包、没有框架。

> ⚠️ **仓库根目录的 `README.md` 是你的 GitHub 个人主页展示文件。**
> 这个文件夹就是 `github.com/CGG888/CGG888`，那个 `README.md` 会**直接渲染在你的 GitHub 主页上**。
> 改它之前想清楚。本说明文件故意叫 `DEPLOY.md`，就是为了不跟它抢位置。

---

## 1. 本地预览

```bash
node tools/serve.cjs 8788      # → http://127.0.0.1:8788/
```

`tools/serve.cjs` 复刻 GitHub Pages 的解析规则（`/projects` 不带 `.html` 也能开、
未知路径返回自定义 404 页 + 真实 404 状态码），所以本地看到的 = 线上看到的。

## 2. 自检

```bash
node tools/build.cjs
```

离线检查七件事，输出 `BUILD OK` 才算可发布：

| # | 检查 |
|---|---|
| 1 | 每页所有本地 `href`/`src` 都能解析到真实文件 |
| 2 | 没有任何 `<img>` 缺 `src` |
| 3 | 入口项目的 cover / gallery 图都在磁盘上 |
| 3b | `docs/assets/img/` 里没有没被引用的图（死重） |
| 4 | 五页的 `lang` / charset / viewport / title / description / canonical / og:* / favicon 齐全（`404.html` 按 `noindex` 标准） |
| 5 | 生成物不比生成脚本旧 |
| 6 | `docs/` 里没有 `_*` / `.bak` / `.orig` 之类的开发残留 |
| 7 | 统计发布体积 |

## 3. 重新生成数据与图片

```bash
node tools/build-projects.cjs   # → docs/assets/data/projects.json
python tools/prepare-assets.py  # → docs/assets/img/**（需要 Pillow）
python tools/prepare-assets.py --og-only   # 只重画 OG 分享卡
```

`build-projects.cjs` 只产出**两个入口项目**（OmniIPTV Engine 与 SrcBox），
名单与文案写在脚本内的 `PINNED` 常量表里，那是唯一真源：中文名、一句话定位、
chips、亮点、截图归属，以及**站点用的简介**（`description` 故意用自己写的，
仓库简介是给仓库页看的）。星标数据来自 GitHub GraphQL `pinnedItems`
（token 依次从 `$GH_TOKEN` 或 `C:\Users\Administrator\.git-credentials` 运行时读取，**从不打印**），
失败时依次回退 ungh.cc → api.github.com → 上次发布的快照 → `tools/stars-cache.json`，
所以任何一次限流都不会把已知星标清零。

`prepare-assets.py` 从**相邻仓库**读取原始截图
（`D:\github\OmniIPTV_Engine\site\assets\screens`、`D:\github\SrcBox\docs\screenshots`），
所以它只能在这台机器上重跑；产物已提交，线上不依赖它。
本地 `OmniIPTV_Engine` 克隆里没有 `site/` 时脚本会跳过那四张图——需要先把仓库更新到最新。

### GitHub 个人主页的图

```bash
node tools/build-profile.cjs            # 抓最新 GraphQL 数据 → tools/profile-snapshot.json + 全部 SVG
node tools/build-profile.cjs --offline  # 不联网，用上一次快照重画
node tools/build-profile.cjs --telemetry-only --out=telemetry.svg  # 每日工作流跑这条（遥测）
node tools/build-profile.cjs --cards-only --out=some/dir           # 每日工作流也跑这条（项目卡，stars/forks/版本号实时）
```

`docs/assets/profile/**` 是 `github.com/CGG888` 个人主页 README 的全部配图：横幅、五个导航胶囊、
11 个工具徽章、GitHub 遥测、两张内嵌**真实界面截图**的项目卡（`project-omniiptv.svg`、`project-srcbox.svg`）、
近况和赞助卡。项目卡的文案（标题、一句话、chips）直接读 `projects.json`，文件名取 `slug`，
所以换入口项目时只要改 `PINNED` 再重跑一次。

遥测和项目卡由 `.github/workflows/profile-telemetry.yml` 每天 10:17（北京时间）刷新，
提交到 `profile-assets` 分支的 `telemetry.svg` 与 `project-*.svg`，README 只引用那张分支上的图
（stars、forks、最新版本号都是当天实抓）；因此每日提交不会动 `main`，
也不会触发 mtoo.vip 的 Pages 重新构建。`.github/FUNDING.yml` 把仓库的 Sponsor 按钮指向赞助页。

## 4. 发布

发布源：仓库 `CGG888/CGG888`，从 **main 分支的 `/docs` 目录**发布（不需要 Actions）。

### 4.1 为什么不是 `git push`

**这台机器上 `github.com` 的 git 通道经常是断的**（TLS 交换被重置 / 吊销服务器不可达）。
`api.github.com`、`codeload.github.com` 正常。所以发布走 `tools/deploy.cjs` ——
它用 Git Data API 造一个**真正的 commit**（`blobs → tree → commit → PATCH refs/heads/main`），
历史、blame、网页版全都跟 push 上去的一模一样，而且顺手还能开 Pages（`git push` 做不到）。

只有被改动的文件才会传 blob（本地先算 git 的 `sha1("blob <len>\0"+content)` 比对），
未改动路径靠 `base_tree` 自动保留 —— 所以 `CGG888_PROFILE.md` 不受影响。

### 4.2 发布命令

```bash
node tools/deploy.cjs                 # 干跑：列出会新增/修改哪些文件
node tools/deploy.cjs --push          # 真的提交并移动 main
node tools/deploy.cjs --push --pages  # 顺便开通 Pages（main /docs）
node tools/deploy.cjs --status        # 仓库 / 分支 / Pages / 构建状态
```

token 依次取 `$GH_TOKEN` → `~/.git-credentials` 里的 github.com 条目（需要 `repo` scope），
**从不打印**。发布前先 `node tools/build.cjs` 跑到 `BUILD OK`。

**本地删掉一个文件，线上也会跟着删。** 新树是用 `base_tree` 建的，没被提到的路径会原样保留，
所以 `deploy.cjs` 会拿「远端有、本地没有、且属于本工具管辖」的路径去发 `sha: null` 删除项，
干跑时会打印在 `to retire` 一栏。判断归属用的是 `managed()`——只认 `docs/**`、`tools/*.cjs|py|json`
和几个根文件，所以同仓库里的 `CGG888_PROFILE.md` 永远不会被误删。

### 4.2.1 页面上的实时数字

星标、fork、版本、最后提交都不是写死的：`projects.js` 在页面打开时现抓，
`docs/index.html` 的读数格带 `data-count` 钩子，
`tools/build-projects.cjs` 生成的 `projects.json` 只是**构建快照**（无 JS、断网、接口挂了时的兜底）。

抓取顺序是 **api.github.com → ungh.cc**，理由写在 `projects.js` 里：
GitHub 的限额是公开的（匿名 60 次/小时），ungh.cc 没有限额文档、而且一并发几个请求就会回 403/429，
所以只能当备胎。为了不把 60 次额度浪费在反复刷新的自己身上，成功的取值会在 `sessionStorage` 里缓存 5 分钟。

两种失败都必须**如实说出来**：接口全挂时页面保留快照并把戳记改成「实时源暂时不可用」，
只有真的抓到了才显示焦点色的 `LIVE hh:mm · n/m 个仓库已实时核对`。
单个 `/releases` 请求失败时 `release` 记为 `null` 而不是空串——否则会用 `—` 把快照里正确的版本号盖掉。

### 4.3 首次开通 Pages 之后要做的事

1. 确认 `docs/CNAME` 内容是 `mtoo.vip`（已就位）。
2. 仓库 → Settings → Pages 确认 Source 是 **Deploy from a branch** / `main` / `/docs`。
3. 勾上 **Enforce HTTPS**（证书签发要等几分钟，签发完才能勾）。
4. 在 Actions 之外，Pages 每次提交 main 都会自动重新发布。

`docs/.nojekyll` 已就位 —— 没有它，Jekyll 会吞掉以 `_` 开头的路径。

### 4.4 GitHub 个人主页的置顶仓库

站点与 README 只展示两个入口项目，**但 GitHub 个人主页上的置顶（pinned repositories）
只能在网页里点**：个人主页 → 头像 → Customize your pins → 只勾 `OmniIPTV_Engine` 与 `SrcBox`。
`build-projects.cjs` 会读 `pinnedItems`，没被置顶的仓库会回退到 REST 取数，不会报错，
但页面上写的「置顶」要和实际一致，所以改完记得去网页上同步。

## 5. 玻璃层是怎么做的

`site.css` 里的 `.glass` 只是**降级态**：着色玻璃 + `backdrop-filter: blur(16px) saturate(1.2)` + 浮动阴影，
`::before` 跟随指针画一层高光（`--mx` / `--my`）。

真正的折射在 `site.js`：带 `data-glass` 的元素（导航胶囊、首页 hero 的两个按钮）会被
现场生成一张**圆角矩形位移图**（canvas：中心平坦，边缘 8–20px 的带状区域弯曲，R/G 通道编码偏移、128 为零位移），
塞进 SVG `<filter>`（`feImage` + `feDisplacementMap`），再把 `backdrop-filter` 换成
`url(#id) blur(2px) saturate(1.15)`。窗口尺寸变化时 220ms 防抖重建。

能不能折射由 `CSS.supports("backdrop-filter", "url(#lg-probe)")` 探测 ——
只有 Chromium 系支持 `url()` 形式的 backdrop-filter，其余浏览器（Safari / Firefox）自动停在降级态，
**不会报错、不会白屏**，只是没有边缘弯折。改这块时务必两种状态都看一眼。

首页的 `.scene`（深海底 + 径向渐变 + 内联 SVG 等高线）是刻意给玻璃垫的「背后有细节」的场景：
玻璃只在这层上才看得出折射，纯色纸面上它和普通半透明没区别。
导航滚过 `.scene` 之后，`IntersectionObserver` 给 `.nav` 加 `is-paper`，
胶囊从清透玻璃切成着色玻璃 + 墨色文字，保证在浅色纸面上仍然读得清。

按下按钮是 ~110ms 压到 `scale(.96)`，松开 ~420ms 弹回 —— 改 `.btn` 的 transition 时别把这两段合成一段。

## 6. DNS（阿里云万网，`dns1/dns2.hichina.com`）

根域需要 4 条 GitHub A + 4 条 AAAA，`www` 保持 CNAME 到 `cgg888.github.io`；
根域上不要加 CNAME，也不要留指向家宽的旧 A / AAAA 记录，否则 GitHub 会一直报域名配置不正确。

| 主机记录 | 类型 | 记录值 |
|---|---|---|
| `@` | A | `185.199.108.153` |
| `@` | A | `185.199.109.153` |
| `@` | A | `185.199.110.153` |
| `@` | A | `185.199.111.153` |
| `@` | AAAA | `2606:50c0:8000::153` |
| `@` | AAAA | `2606:50c0:8001::153` |
| `@` | AAAA | `2606:50c0:8002::153` |
| `@` | AAAA | `2606:50c0:8003::153` |

## 7. 联系邮箱

站上（页脚、关于页、作品页、赞助页）用的是 **`cgg@mtoo.vip`**。
如果这个邮箱还没在阿里云企业邮里开通，记得去开一个，或者在 `docs/*.html` 里全局替换掉。

## 8. 目录

```
README.md                 ← GitHub 个人主页展示文件（改之前想清楚）
CGG888_PROFILE.md         ← 历史遗留的模板副本，没被引用，保持原样
DEPLOY.md  .gitignore
docs/                     ← 只有这里会发布
  index.html              首页 · 入口两件 + 原则 + 读数
  projects.html           项目 · 两个项目的完整展示
  about.html              关于 · 一份自白
  sponsor.html            赞助 · 不必赞助，也能用一辈子
  404.html                404
  CNAME  .nojekyll  robots.txt  sitemap.xml
  assets/
    css/site.css          唯一全站样式表（Liquid Glass 变量与玻璃层；旧的 neon.css 已删）
    js/site.js            页脚年份 + 导航 is-paper 切换 + 玻璃折射 + 指针高光
    js/projects.js        渲染入口项目 + 打开页面时现抓星标/版本
    img/og.png            OG 分享卡（Liquid Glass 配色）
    img/projects/*.webp   9 张真实截图（omni-01..04、srcbox-01..05）
    img/qr/wechat.png     微信收款码
    img/qr/alipay.png     支付宝收款码
    data/projects.json    构建期快照（页面不调 GitHub API）
    profile/**            GitHub 个人主页 README 的配图（生成物）
tools/                    ← 不发布
  deploy.cjs              发布到 GitHub（REST API）
  build.cjs  build-projects.cjs  build-profile.cjs  prepare-assets.py
  serve.cjs  verify-live.cjs  stars-cache.json  profile-snapshot.json
```

`tools/_*`（`_shots/`、`_pull/`、`_contact-sheet.png` 等）都是给人眼验收或一次性侦察用的
工件，已被 `.gitignore` 与 `deploy.cjs` 双重排除，永远不会进提交。
