# 七圣召唤卡牌浏览器 · 全面增强实施文档

状态：**已实施**（2026-12-13 收尾）  
范围：除多语言外，全部增强方向；所有外部数据在构建期加工、归一化并内置进数据集，运行时只读。  
本文档记录「做了什么、口径是什么、哪些原计划被证伪」，与代码冲突时以代码与 `docs/DESIGN.md §18` 为准。

---

## 0. 一句话

把应用从「可用的查卡/组牌工具」升级为「**带时间维度、规则解释和社区样本的七圣召唤知识与构筑工作台**」，同时保持既有硬约束：

- 纯前端、无后端、无运行时框架；
- 数据只有一份，构建期判定、运行时只读；
- 单文件离线可用；外部数据不实时抓取、不运行时拉包；
- 多语言不做（仅保留中文卡名 + 英文名字段与英文名检索）。

---

## 1. 功能清单与实施结果

| # | 方向 | 状态 | 交付物 |
| --- | --- | --- | --- |
| 1 | 数据 v2：效果摘要 / 目标 / 状态 / 获取方式 / 称号 / 多元素 | ✅ | `fx{d,e[],h,s}`、`aims`、`buff.category`、`obtain/obtainKind`、`storyTitle`、`subElements` |
| 2 | 时间机器：36 版本调整史 | ✅ | `history`（261 KB 源文件，gzip ≈ 90 KB）；详情版本选择器 + `#card=ID@vX`；卡库「截至 vX」+「旧版」角标 |
| 3 | beta 前瞻 | ✅ | `beta`（19 新增 / 23 改动）；资料库分区；默认关闭、不参与构筑与导出 |
| 4 | 获取方式 / 称号 | ✅ | genshin-db + 观测枢回填 581 条获取方式；称号 637 条 |
| 5 | 资产：技能图标、官方牌面变体、魔物头像、卡背/牌盒 | ✅ | 技能图标走 `image/raw`；变体 451 条折叠按需加载；魔物头像 97 条 |
| 6 | 检索 v3：别名、结构化筛选、相似效果 | ✅ | 647 别名 / 俗称命中；伤害档位、伤害类型、目标、状态类型四维；相似卡用 `fx` 参与打分 |
| 7 | 规则知识库 | ✅ | 11 章规则手册（资料库）+ 术语概念页；牌组医生可跳规则名 |
| 8 | 牌组医生 v2 | ✅ | 元素幻变、武器无人可装、打出前提、支援区/武器位容量、元素骰来源、均费、缺卡清单、版本合法性 |
| 9 | 环境与社区：广场样本、KQM、个人对局 | ✅ | 937 套广场样本（出现率/三人组/筛选/载入/分享码）；KQM 14 套；本地对局记录与战绩矩阵 |
| 10 | PvE / 热斗 / 收藏 | ✅ | 136 张魔物牌、等级奖励、卡背牌盒、拥有标记、缺卡清单；热斗档期与规则（模式内组牌校验不适用，见 §5） |
| 11 | 分享 / SEO / 双分享码 | ✅ | 分享图 v3（版本徽标 / 分享码二维码 / 获取方式 / 技能图标）；637 张卡牌页 + 533 个概念页 + sitemap/robots；双分享码**原本就已支持** |
| 12 | 回放 / 沙盘 / AI | ✅（回放只读） | 独立页导入 gi-tcg `gameLog.json`，逐步还原生命/骰子/手牌/事件；沙盘与对战平台外链；截图识牌（CBIR）不做 |

---

## 2. 数据源（实测，与实施一致）

### 2.1 主源

- **piovium static-data** `https://static-data.piovium.org/api/v5`：正式版本 36 个（v3.3.0 → v7.2.0），beta `v7.2.54-beta`；卡面 420×720 / 69.5 KB。
- **genshin-db**（本地 vendor，MIT）：`tcgcharactercards` 156、`tcgactioncards` 969、`tcgenemycards` 136、`tcgcardbacks` 40、`tcgcardboxes` 7、`tcglevelrewards` 10、`tcgdetailedrules` 11。`tcgkeywords` 146 条与术语表完全重复，**不单列集合**。
- **nonebot_plugin_7s_card_img** 别名表（AGPL）：647 条 / 149 角色。

### 2.2 构建期快照（`scripts/snapshot-*.mjs`）

| 源 | 端点 | 产物 | 只存什么 |
| --- | --- | --- | --- |
| 官方观测枢 | `get_entry_page_list` / `entry_page`（菜单 17/18/19/46） | `hoyowiki.json`（495 条） | 获取方式、牌面变体、魔物头像、同族关联 |
| 官方卡牌广场 | `roles` / `common_conf` / `index`（游标分页） | `cardsquare.json`（937 套） | 分享码、角色/卡、标题、作者、互动数、时间 |
| KQM | GitHub raw（Apache-2.0，commit 648628cf） | `kqm.json`（14 套） | 名称、版本、标签、卡表、备注、好坏对阵 |
| 米游社 | `searchPosts` / `getPostFull`（匿名可读） | `news.json`（78 条） | 标题、时间、版块、摘要、链接、互动数；热斗档期与规则 |

约束：快照失败不覆盖旧产物；原始响应只进 `gi-data/_cache/`（gitignore）；不绕过任何风控（403/429 即停）。

### 2.3 不接入

Liquipedia（无分区）、ambr.top / hakush.in（TLS 不通）、Honey Impact（无公开 API + Cloudflare）、Dimbreath / Yatta（无明确许可，只作内部核对）。

---

## 3. 数据模型要点（详见 DESIGN §18）

- `Dataset`：`records / terms / history / beta / rules / square / kqm / news / cardBacks / cardBoxes / levelRewards / sources`；**没有 `keywords`**。
- 记录删除的冗余：`desc.raw`、`keyMap`、`baseDamage`、`art.iconHash`、`buff.token`、`flags.entity`、`flags.sameIdentity`、`aliases.norm/cosmetic`。
- 记录新增：`fx`、`aims`、`art.official`、`art.variants`、`rel.links`。
- 魔物牌：`kind:"char"` + `GCG_CARD_MONSTER` + `domain:"enemy"` + `flags.enemy`，不可构筑、无版本史。
- 历史：`removed` 只存 key；`fields` 不含 `rawDescription`。

---

## 4. 功能规格（最终口径）

### 4.1 详情页

- 角色：称号、元素/多元素、生命/充能、获取方式、技能与图标、调整历史、官方牌面变体、样本热度、相似卡牌。
- 卡牌：类型/费用/标签、目标、打出/在场/动态文本、状态、获取方式、调整历史、变体、热度、相似卡牌。
- 时间机器：版本下拉重建文本与费用；地址栏 `#card=ID@vX` 可分享；翻页回到最新。
- 魔物牌：本页注明 PvE 用途、同族关联，不给「加入牌组」。

### 4.2 检索与筛选

- 别名：官方名 → 俗称 → 拼音/首字母 → 英文名 → 描述；俗称命中标记「俗称」，缩写本身就是首字母时标「首字母」。
- 筛选维度共 12 个：类别、元素、骰子费用、充能、标签、机制、获取、版本、伤害档位、伤害类型、目标、状态类型。
- 模式（不是维度）：收藏 / 拥有 / 截至版本。三者同时作用于列表、分面计数与关键词检索（`browseExtraPass`）。
- 分面计数按「其余维度全部生效」统计；类型/标签/机制/获取/伤害类型/目标/状态类型双计数（可构筑 / 不可构筑）。

### 4.3 版本模式

- 详情：单条重建（`recordAt`），技能分节仍取最新。
- 卡库：`#b=a=vX` 只列该版本已存在的条目；之后调整过的标「旧版」，点进详情落在同一版本。
- 牌组医生：按指定版本校验，不存在的牌报「错误」并列出。

### 4.4 牌组医生

- 硬校验（3 角色 / 30 张 / 秘传 1 / 同名 2 / 构筑门槛）保留在 `80-deck` 的 `deckProblems`。
- 医生只做「规则上合法但会落空」的检查：元素幻变队伍不符、武器无人可装、打出前提缺失、支援区 >4、武器位 >3、圣遗物位 >3、队伍缺对应元素骰、均费过高/过低、缺卡清单、版本合法性。
- 三条铁律：不评分、不预测胜率、每条必须能指向一条确定规则或数据事实。

### 4.5 资料库

- 八个分区：版本动态 / 规则手册 / 社区牌组 / 环境情报 / 收藏进度 / 魔物牌 / 对局记录 / beta 前瞻。
- 社区牌组：出现率、三人组、按单卡/三人组筛选、按标题作者筛选、推荐序/点赞/时间排序、展开 30 张牌表、载入为新牌组、复制分享码。
- 对局记录：牌组 + 对手角色 + 先后手 + 胜负 + 备注；总/先手/后手胜率、对手与我方角色矩阵；上限 500 条，随备份导出。
- 回放与陪练：链接独立回放页（`replay.html`）与第三方沙盘 / 对战平台。

### 4.6 分享与 SEO

- 分享图 v3：数据版本徽标、分享码二维码（本页地址 + `#分享码`）、核心牌描金、获取方式、称号、效果摘要、技能图标与基础伤害。
- 单卡图：卡面 + 右栏信息流（费用/属性/称号/获取方式/效果摘要/英文名/story/限制/技能/被引用）+ 深链二维码。
- 静态页：每张可构筑卡牌与独立概念各一页；title/description/canonical/OG/JSON-LD；`sitemap.xml` + `robots.txt`；页内 CTA 用相对深链，canonical 用 `--base` 绝对地址。

### 4.7 回放

- 输入：gi-tcg `serializeGameStateLog` 导出（`{ v, store, log:[{s,e,r}] }`）。
- 还原：`{ $: n }` 引用、`$$` 定义占位、Map/Set；每个暂停点取回合/阶段/胜负/双方出战角色/生命/充能/骰子/手牌/支援/召唤/出战状态；与上一步做差得到受伤/回复/倒下/切换/宣布结束/抽牌/获胜事件。
- 不重放内部事件与动画；不校验规则；独立产物 `dist/replay.js`，不进单文件。

---

## 5. 与原计划的偏差（已证伪 / 不适用）

| 原计划 | 实际 |
| --- | --- |
| 「双分享码待实现」 | 官方卡牌广场的 `card_code` 与现有分享码**同一编码**（33 槽：3 角色 + 30 卡）；现有编解码直接可用，无需第二套。 |
| 「155 个技能获得基础伤害（genshin-db basedamage）」 | piovium 技能按 id 对不上 genshin-db 技能，`basedamage` 命中 0；基础伤害来自 piovium `keyMap`（477 条，构建期写入 `damage`），`fx` 再从文本抽 1458 条伤害 / 169 条治疗 / 89 条护盾。 |
| `dataset.keywords`（146 条） | 与术语表完全重复，删除。 |
| 「热斗模式内组牌校验」 | 热斗（自行巧局 / 列阵斗巧 / 奇策竞驰）用随机或自动牌组，玩家不组牌；交付档期 + 规则 + 链接即可。 |
| 「单文件不超过 1.3 MB」 | 产品约束改为 **3 MB**；当前 1.40 MB（gzip 787 KB）。 |
| beta 卡进入卡池 | beta 只做摘要展示，不参与构筑 / 分享码 / 导出（原始 beta 记录未跑完整归一化）。 |
| 回放与沙盘进单页 | 回放拆成独立页；沙盘 / 对战平台只外链（不把完整引擎塞进单文件）。 |

---

## 6. 数据预算

| 项 | 实际 |
| --- | ---: |
| 数据集 JSON | 5.2 MB |
| gzip（运行时主路径） | 606.8 KB |
| brotli（归档） | 374.2 KB |
| 单文件（内联 gzip base64 + 应用包 + 样式） | 1.40 MB / gzip 787 KB |
| 历史 changelog 源文件 | 261 KB（原 496 KB，删 rawDescription 与 removed 全文） |
| 社区快照（构建期输入，不入包） | cardsquare 436 KB / hoyowiki 418 KB / kqm 12 KB / news 49 KB |

---

## 7. 验收

- [x] `npm run check` 0 错误；`npm test` 20 个文件全绿。
- [x] 数据集 v2：`fx` / `aims` / `buff.category` / `obtain` / `storyTitle` / `art.variants` / 魔物牌有值。
- [x] 36 版本 changelog 内置；详情可看调整历史；卡库可按版本截断；`#card=ID@vX` 可分享。
- [x] beta 内置且默认关闭。
- [x] 技能图鉴显示图标 / 基础伤害；牌组面板角色用头像。
- [x] 牌组医生三级提示 + 规则跳转 + 缺卡清单 + 版本校验。
- [x] 广场样本 + KQM + 对局记录；所有数字带样本量与快照日期。
- [x] 拥有标记 / 缺卡清单 / 拥有过滤；获取方式筛选。
- [x] 静态卡页 / 概念页 / sitemap / robots / OG / JSON-LD；部署工作流产出。
- [x] 分享图 v3；回放页；沙盘外链。
- [x] 单文件 ≤ 3 MB；离线可用（卡面图仍需联网）。

---

## 8. 风险与约束（收尾版）

| 风险 | 处理 |
| --- | --- |
| 许可证 | genshin-db MIT；piovium 数据版权归 HoYoverse；观测枢 / 米游社 / 广场只做构建期快照 + 外链；KQM Apache-2.0；回放格式来自 AGPL 项目，只读其导出文件 |
| UGC | 只存分享码 / 结构化字段 / 链接；`gi-data/community/exclude.json` 支持下架 |
| 运行时抓取 | 禁止；所有外部数据构建期加工 |
| beta 剧透 | 默认关闭；显著标注；不参与构筑 / 分享 |
| 官方图片 CORS / 体积 | 只展示；导出继续用 piovium WebP |
| 无胜率数据 | 样本热度 + 个人对局，标注 n / 日期 / 来源；不做强度榜 |
| 数据漂移 | 构建期校验 + 快照缓存 + 失败保留旧派生文件 |
| 单文件体积 | 3 MB 上限；回放独立打包；冗余字段按读取点删除 |

---

## 9. 文件映射（实施后）

| 文件 | 改动 |
| --- | --- |
| `src/types.ts` | 契约 v2：FxInfo / ArtVariant / Square / Kqm / News / MatchRecord / DeckAnalysis / MissingCard |
| `scripts/build-dataset.mjs` | 观测枢 / 广场 / KQM / 情报并入；fx / aims / 魔物牌 / 变体；瘦身 |
| `scripts/build-history.mjs` | 36 版本 diff；无 rawDescription；removed 只留 key |
| `scripts/snapshot-*.mjs` | 四个构建期快照脚本 |
| `scripts/build-pages.mjs` | 静态卡页 / 概念页 / sitemap / robots / 回放页 / 名字表 |
| `scripts/build-app.mjs` | 双入口：`dist/app.js` + `dist/replay.js` |
| `src/07-dataset.ts` | 暴露 square / kqm / news 等集合 |
| `src/data/{history,community,ownership,matches,assets,beta}.ts` | 运行时视图 |
| `src/82-doctor.ts` | 牌组医生 v2 |
| `src/54-kb.ts` | 资料库八个分区 + `#kb=…` |
| `src/replay.ts` + `replay.html` | 对局回放独立页 |
| `src/85-views.ts` / `src/90-detail.ts` | 新筛选维度 / 截至版本 / 拥有 / 热度 / 相似 / 变体 / @v 深链 / 拥有标记 |
| `src/80-deck.ts` | 医生接入面板；备份 v2；社区牌组导入 |
| `src/96-share.ts` | 分享图 v3 |
| `tests/` | 20 个文件；修掉两个空转测试；新增 `test-replay` |
| `README.md` / `docs/DESIGN.md` | 回写 |

---

## 9b. 第二轮深审修复（摘要）

分页补页不再只依赖 IntersectionObserver（新增滚动兜底）；rAF 被节流时由 `nextFrame()` 定时器补位；视图 hash → 弹层 hash 的 popstate 会真正打开弹层；首次深链先渲染背景视图；详情「看牌组」先关弹层；重置按钮与「旧版」角标口径统一（模式计入、纯元数据不标）；首装 PWA 不误报更新；窄屏页签自动滚入视野；未知 `@v` 回退最新并纠正地址栏；路由切换清空旧错误；KB 热斗档期可逐批展开；概念页文件名与 sitemap 编码修复（详见 DESIGN §18.5–18.7）。

## 10. 非目标

- 不做多语言 UI/卡文（仅保留现有英文名）。
- 不做后端、账号、云同步。
- 不运行时抓取米游社 / HoYoLAB / 卡牌广场。
- 不镜像 / 再分发官方大图或无许可素材。
- 不把完整模拟器塞进单文件。
- 不发布「官方胜率 / T0 榜」或没有样本量说明的强度结论。
- 不做截图识牌（CBIR）。
