# 七圣召唤 · 卡牌与牌组浏览器

纯前端单页应用：查卡、组牌、解析与生成牌组分享码，并带时间机器、规则手册、社区样本与对局回放。无运行时框架、无后端、不运行时抓取；Node 只用于构建数据与跑回归测试。

| 方式 | 入口 | 说明 |
| --- | --- | --- |
| 在线版（GitHub Pages） | <https://persoul-coder.github.io/gcg-card/> | 推送到 `master` 自动构建发布；可安装为 PWA，离线打开最近一次部署 |
| 离线单文件（推荐分享） | `dist/七圣召唤-卡牌与牌组浏览器.html` | 约 1.51 MB（gzip 约 0.82 MB），样式 / 脚本 / 数据包全部内联，双击即开、断网可用 |
| 多文件开发版 | 根目录 `deck-viewer.html` | 加载构建产物 `dist/app.js`，便于调试 |
| 对局回放页 | `site/replay.html`（托管站点） | 独立静态页：导入 gi-tcg 的 `gameLog.json`，逐步查看生命 / 骰子 / 手牌（不进单文件版） |

## 功能

- **卡库**：类别 / 元素 / 费用 / 充能 / 标签 / 机制 / 获取方式 / 版本 / 伤害档位 / 伤害类型 / 目标 / 状态类型筛选；八维分面计数（可构筑 / 不可构筑双计数）；两阶段检索（中文 / 拼音 / 俗称 / 英文 / 描述）；「截至版本」时间机器；「拥有」过滤；样本热度排序与角标；分页 + 视口外卸载。
- **查卡**：详情弹层（技能 / 特技 / 限制 / 打出与在场文本 / 状态 / 获取方式 / 调整历史 / 官方牌面变体 / 样本热度 / 相似卡牌）、概念词典逐层下钻、技能图鉴、最近查看、概念链接悬浮预览；`#card=ID@vX` 可分享某一版文本。详情采用「顶栏只放导航 / 行动独立一行 / 事实成组」的版式，桌面 1000px 双栏、窄屏单列重排。
- **组牌**：分享码解析与生成、硬校验（3 角色 / 30 张 / 秘传限 1 / 同名上限 / 构筑门槛）、**牌组医生**（规则感知的警告与建议、按指定版本校验、按获取方式列出缺卡、规则跳转、按角色与行动牌重合度推荐最接近的**社区参照牌组**并可载入副本）、**规则感知换牌建议**（通过硬规则 / 警告 / 容量 / 元素骰 / 版本试算的候选，已拥有优先，一键换入并撤销）、多牌组管理（备注 / 核心牌 / 历史版本快照与恢复 / 备份恢复 v2：含拥有标记与对局记录 / 文本牌表导入）、费用曲线、**牌组指南 Markdown**（牌表 + 医生摘要 + 确定性读数）。编辑活动牌组后卡面 / 列表 / 概览即时同步；删除 / 清空 / 移出 / 换牌 / 恢复 / 清空拥有与对局等操作支持全局撤销（提示条按钮或 `Ctrl/⌘+Z`）。
- **统一指令面板**：`Ctrl/⌘+K` 或页头放大镜打开；同一输入框可搜卡牌 / 角色 / 概念 / 技能 / 社区牌组 / 规则 / 情报 / 版本 / 我的牌组 / 我的视图，也可执行页面切换、资料库十个分区、随机一卡、牌组管理、文本导入、缓存管理、主题 / 字号、七个导出动作；空态顶部按当前牌组 / 对比 / 撤销列出上下文动作（记一局、复制分享码、换牌建议、标记拥有、打开对比、撤销）。动作与检索都由注册表统一维护，空态附带最近查看。
- **命名视图**：把 12 维筛选 + 排序 + 时间机器 + 收藏 / 拥有模式保存为「我的视图」，`Ctrl+K` 随时恢复；`#v=` 链接可把同一屏状态分享给别人；「管理我的视图」可重命名、应用、复制链接或删除（可撤销）。
- **收藏规划**：资料库「收藏进度」新增跨牌组「缺卡总账」，按获取方式与缺卡套数聚合，支持单张 / 全部标记拥有、复制清单；`#kb=ver&v=v5.0.0` 版本页还会显示「我的牌组影响」（调整卡、当时缺失卡）。
- **对比与分享**：多卡对比（仅看差异 / 相似卡替换）、牌组差异、牌组分享图 v3（版本徽标 / 分享码二维码 / 核心牌描金）、单卡分享图（称号 / 获取方式 / 效果摘要 / 技能图标）。
- **资料库**（页签 5）：版本动态（37 个版本的新增与调整 + 我的牌组影响）、机制图谱（按效果文本归类的机制与相关卡牌）、规则手册、社区牌组（官方卡牌广场 936 套 + KQM 14 套，可筛选 / 载入 / 复制分享码）、环境情报（热斗档期与规则、公告）、收藏进度（拥有 / 缺卡总账 / 卡背 / 牌盒 / 等级奖励）、魔物牌（136 张 PvE 对手）、对局记录（战绩 / 先后手 / 对手矩阵 / 按牌组筛选）、牌组总览（我的全部牌组：医生 / 缺卡 / 战绩 / 社区参照）、beta 前瞻。
- **SEO / 分享入口**：每张可构筑卡牌与独立概念各有一个静态页（title / description / canonical / OG / JSON-LD）+ `sitemap.xml` / `robots.txt`，供搜索引擎与 IM 链接预览。
- **体验**：主题三态、字号三档、移动端适配（390px 下列表头 / 详情 / 指令面板 / 页签均专门重排）、长按/右键菜单、PWA、错误兜底与离线壳；全局撤销、个人数据变更广播（跨界面收藏 / 拥有 / 牌组即时一致）、新建 / 复制 / 切换牌组自动落盘并在卡面视图同步。

细节设计（数据模型、构建流程、取舍与坑的完整记录）见 [docs/DESIGN.md](docs/DESIGN.md)，实施清单与验收见 [docs/ENHANCEMENT.md](docs/ENHANCEMENT.md)，能力路线见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 开发

```powershell
npm install
npm run check          # tsc --noEmit
npm test               # Node 回归测试（22 个文件）
npm run build          # 打包 dist/app.js + 生成 dist 单文件（含 replay.js）
npm run build:site     # 生成 site/：单页 + 静态卡页 + 回放页（部署产物）
```

开发版预览（`file://` 下数据请求受限，走本地静态服务器）：

```powershell
npm run build:app
python -m http.server 8080
# 打开 http://localhost:8080/deck-viewer.html
```

## 数据管线与更新

```powershell
node scripts/build-concepts.mjs     # genshin-db 快照 → gi-data/concepts-extra.{json,js}
node scripts/build-icons.mjs        # assets 矢量 → gi-data/element-icons.js
node scripts/build-history.mjs --fetch   # 37 版本 changelog（默认读缓存）
node scripts/build-beta.mjs --fetch      # beta 差异（默认读缓存）
npm run snapshot:hoyowiki           # 官方观测枢：获取方式 / 牌面变体 / 魔物头像
npm run snapshot:cardsquare         # 官方卡牌广场：结构化牌组样本（UGC）
npm run snapshot:kqm                # KQM 策展牌组（Apache-2.0）
npm run snapshot:news               # 米游社公告：热斗档期 / 版本 / 赛事
npm run build:dataset               # 以上全部 → gi-data/dataset.{json,gz,br,meta.json}
```

快照脚本只写 `gi-data/community/`（结构化字段，正文与图片不入库），原始响应留在 `gi-data/_cache/`（gitignore）。日常构建 `npm run build` 不访问网络。

判定（影子 / 镜像 / 可构筑 / 可链接 / 出边 / 拼音 / 效果摘要 / 目标类别 / 获取方式归一）全部在构建期一次算好，运行时只读；当前数据版本 **v7.3.0**（2026-12-16 快照，beta `v7.3.50-beta`），数据集 gzip 约 612 KB，单文件上限 3 MB（`tests/test-single.mjs` 守护）。

## 部署与 PWA

推送到 `master` 触发 GitHub Actions（`.github/workflows/deploy-pages.yml`）：`npm ci` → `npm run build:site` → 部署 Pages，全程无本地操作。

`build:site` 产出：`index.html`（单页，内联一切）+ `manifest.json` / `sw.js` / 两张图标 + `card/*.html` / `term/*.html` / `sitemap.xml` / `robots.txt` + `replay.html` / `replay.js` / `replay-names.js`。`sw.js` 只拦文档导航且 network-first：在线永远最新，断网回落最近一次部署。

## 目录结构

```
.
├─ .github/workflows/        GitHub Pages 部署
├─ deck-viewer.html / .css   多文件开发入口与全局样式（设计令牌在 :root）
├─ replay.html               对局回放独立页（site 构建时复制）
├─ src/                      应用源码（TypeScript，标准 ESM）
│  ├─ main.ts                入口（仅固定模块求值次序）
│  ├─ replay.ts              回放页入口（独立产物 dist/replay.js，不进单文件）
│  ├─ core/                  gesture / menu / motion / dom / history / layers / resources / store / undo / similar
│  ├─ data/                  model 分类与身份 / records 查表 / state / deck-view 投影 / history / community /
│  │                         ownership 拥有标记 / matches 对局记录 / assets / beta
│  ├─ 07-dataset … 98-       按编号的功能模块（数据 / 编解码 / 检索 / 牌组 / 医生 / 视图 /
│  │                         对比 / 详情 / 资料库 / 导出 / 分享 / PWA …）
│  ├─ types.ts               数据集与界面共用的类型契约
│  └─ test-api.ts            测试专用导出面（不进浏览器产物）
├─ gi-data/                  构建期输入与产物（dataset.* / community/ / history/ / aliases）
├─ scripts/                  构建与快照脚本（dataset / history / beta / pages / single / snapshot-*）
├─ tests/                    Node 回归测试
├─ docs/DESIGN.md            数据与架构设计全记录
├─ pwa/                      PWA 壳源件（manifest / sw.js / 图标）
├─ assets/                   原始素材（七元素矢量 SVG）
└─ vendor/                   构建期依赖的快照（genshin-db-data / qrcode）
```

不入库的本地目录：`archive/`（旧版源码）、`vendor/genius-invokation/`（分享码编解码上游参考）、`dist/` `site/`（构建产物）、`gi-data/_cache/`（快照原始响应）。

## 数据来源与许可

- 卡牌与版本数据：piovium 静态数据服务 `https://static-data.piovium.org/api/v5`（仅构建期读取）。
- 规则、获取方式、魔物牌、卡背 / 牌盒 / 等级奖励：[TheBowja/genshin-db](https://github.com/TheBowja/genshin-db) 中文快照（MIT）。
- 官方观测枢（HoYoWiki）：获取方式校验 / 牌面变体 / 魔物头像，构建期快照，图片由官方托管、仅展示。
- 官方卡牌广场：玩家分享的牌组（UGC），只存分享码 / 结构化 ID / 标题 / 作者 / 指标；支持 `gi-data/community/exclude.json` 下架。
- [KQM genshin-tcg-deck-list](https://github.com/KQM-git/genshin-tcg-deck-list)（Apache-2.0）：14 套经典参考。
- 米游社：公告标题 / 时间 / 摘要 / 链接，构建期快照，正文外链原帖。
- 拼音：`pinyin-pro` 构建期写入记录别名，运行时零依赖。
- 代码许可 AGPL-3.0（全文见 `LICENSE`）；分享码编解码逻辑移植自 [genius-invokation](https://github.com/piovium/genius-invokation)（同许可，参考快照不入库）；回放页读取其 `serializeGameStateLog` 导出的日志。
- 原神及七圣召唤相关素材版权归米哈游 / HoYoverse 所有，本项目仅用于非商业的资料查阅与牌组整理。
