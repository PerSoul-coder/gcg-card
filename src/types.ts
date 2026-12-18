/* 统一数据集的类型契约。
 *
 * 这份文件是四份异构来源归一后的唯一形状定义：scripts/build-dataset.mjs 按它产出，
 * src/data/*.ts 按它消费，tests/ 按它断言。任何字段增删都必须先改这里，
 * 否则构建产物与运行时会出现"字段写了但没人读"或"读了但不存在"的静默漂移
 * ——装备牌特技被整类忽略，就是这种漂移的后果。
 *
 * 与 12-model.js 的分工：这里只描述"数据长什么样"，不描述"数据意味着什么"。
 * 语义判定（可构筑 / 影子 / 镜像 / 可链接）在构建期完成并写入 flags，
 * 运行时不做二次推断。 */

/** 记录种类。与 domain 不同：skill 是独立种类但域仍是 skill，term 同理。 */
export type RecordKind = "char" | "card" | "skill" | "term";

/** 语义域，决定一条记录在界面上属于哪一类入口。enemy = PvE 魔物牌（角色牌形状，不可构筑）。 */
export type Domain = "char" | "card" | "field" | "term" | "skill" | "enemy";

/** 一条骰子/充能费用。type 是原始枚举（GCG_COST_DICE_*），count 是数量。 */
export interface CostEntry {
  type: string;
  count: number;
}

/** 技能/卡牌的“可选目标”提示（构建期从 targetList 归一）。 */
export interface TargetHint {
  type: string;
  camp: string;
  tags: string[];
  hint: string;
}

/** 对局状态/增益的元数据：正负类型、附着提示、计数 token 与图标。
 *  persistEffectType（piovium 内部效果码）没有官方中文名、运行时无读取点，不入包。 */
export interface BuffMeta {
  type: string | null;
  hint: string | null;
  tokenName: string | null;
  icon: string | null;
  /** genshin-db 的状态类别（状态 / 战斗状态 / 队伍状态…）。 */
  category?: string | null;
  /** genshin-db 的计数类型（如可用次数 / 持续回合）。 */
  counting?: string | null;
}

/** 基础伤害：元素码 + 所有 keyMap 里的伤害数值（如 2 / 5 两种条件分支）。 */
export interface DamageInfo {
  element: string;
  values: number[];
}

/** 官方观测枢卡面变体：只存 URL 与标签，图片仍由官方托管（仅展示，不进 canvas 导出）。 */
export interface ArtVariant {
  /** 影幻 / 璀璨 / 地区别名——构建期已归一（去掉「牌面」后缀与错别字写法）。 */
  label: string;
  url: string;
}

/** 效果摘要：构建期从效果文本里抽出的确定数值，供筛选、相似卡与牌组医生直接读取。
 *  d = 单次最大伤害；e = 伤害类型数组（物 / 冰 / 水 / 火 / 雷 / 风 / 岩 / 草 / 穿透，
 *  角色牌为全部技能的并集）；h = 单次最大治疗；s = 单次最大护盾（具名护盾记 1）。
 *  没有的项不写。 */
export interface FxInfo {
  d?: number;
  e?: string[];
  h?: number;
  s?: number;
}

/** 别名索引：pinyin 是「空格分隔音节」的无声调全拼（如 "cheng ming zhi ke"）——
 *  全拼与首字母都能从它派生，只存这一份；检索的拼音匹配全部读这里，不再有独立的拼音索引文件。
 *  nick 是社区俗称/缩写（构建期合并，运行期只读）。
 *  norm / cosmetic 是构建期的归一化键，运行时没有任何读取点，v2.1 起不再入包
 *  （保留为可选字段只为读得懂旧缓存）。 */
export interface Aliases {
  norm?: string;
  cosmetic?: string;
  pinyin: string;
  nick?: string[];
}

/** 文本按用途分流。三者不可混用：story 是叙事，永远不参与链接与反链。 */
export interface Desc {
  /** 规则效果文本：参与概念链接、反链、检索。 */
  effect: string;
  /** 角色背景故事：仅展示，不链接、不计入反链。 */
  story: string;
  /** 规则术语释义：参与链接与检索，但不与 effect 重复计入。 */
  rules: string;
  /** 打出时文本（piovium playingDescription；与 effect 不同才写入）。 */
  play?: string;
  /** 动态描述（piovium dynamicDescription；极少卡牌有）。 */
  dynamic?: string;
}

/** 牌面资源引用。只存引用，不存 URL——URL 拼接属于资源层职责。 */
export interface Art {
  hasFace: boolean;
  /** 卡面接口用的 id（角色/卡牌/技能所属角色）；null 表示无牌面。 */
  ref: number | null;
  /** char/card = 有真牌面；none = 非实体无牌面（历史变体等）；
      state/summon/team/attach = 对局实体卡壳配色类（与 .noart[data-kind] 同名）。 */
  kind: "char" | "card" | "none" | "state" | "summon" | "team" | "attach";
  /** 数据源资源名（角色头像/技能图标），由资源层拼 image/raw URL。 */
  icon?: string;
  /** 状态/召唤物的 buff 图标资源名。 */
  buffIcon?: string;
  /** 官方托管的牌面图地址：数据源没有牌面图的 PvE 魔物牌用它（仅展示，不进 canvas 导出）。 */
  official?: string;
  /** 官方观测枢卡面变体（影幻 / 璀璨等；仅展示，不进 canvas 导出）。 */
  variants?: ArtVariant[];
}

export interface Stats {
  cost: CostEntry[];
  /** 骰子费用合计；-1 表示不适用（角色、术语）。 */
  dice: number;
  energy: number;
  hp: number | null;
  maxEnergy: number | null;
  /** 中文标签（元素/武器/地区/牌类）。 */
  tags: string[];
  /** 原始标签码，用于反查与筛选。 */
  tagsRaw: string[];
  element: string;
}

/** 归属关系。owner 指"这条技能/实体挂在哪张牌或哪个角色上"。 */
export interface Rel {
  ownerKey: string | null;
  ownerName: string | null;
  ownerKind: "char" | "card" | null;
  relatedCharacterId: number | null;
  relatedCharacterKey: string | null;
  /** PvE 魔物牌的关联魔物 id（观测枢「相关敌人与魔物」：芒 / 荒、本体 / 分身）。 */
  links?: number[];
}

/** 构建期算好的一次性判定。运行时只读，不再做启发式推断。 */
export interface Flags {
  /** 能否进入牌组。 */
  deckable: boolean;
  /** 能否出现在卡库。 */
  poolable: boolean;
  /** 准备状态影子：名字归技能所有，不独占概念。 */
  shadow: boolean;
  /** 牌面文本镜像：关键词表里原样复存的牌面文本，不是独立概念。 */
  mirror: boolean;
  /** 名字属于某个身份（角色 / 卡牌），释义却不同（如角色的形态说明）。
      概念页保留该条目，检索不再单列——否则同一张牌会在两个栏目各出现一次。 */
  dupIdentity?: boolean;
  /** 补充库条目与接回的身份同名同写法（构建期判定概念种类时用，不入包）。 */
  sameIdentity?: boolean;
  /** 测试牌（数据源标记 GCG_TAG_TEST）。 */
  test: boolean;
  /** beta 通道记录（默认不进卡池/检索，开启前瞻后可见）。 */
  beta?: boolean;
  /** PvE 魔物牌：角色牌形状，永不可加入牌组。 */
  enemy?: boolean;
}

/** 技能独有字段。 */
export interface SkillExtras {
  prepared: boolean;
  prepareTurns: number;
  stateId: number | null;
  altCount: number;
  hidden: boolean;
}

/** 牌间依赖：构筑门槛与打出限制。
 *  以前在运行时按 tags + 描述正则现算，同一张牌在卡库、详情、导出里可能算出不同结果；
 *  现在构建期算一次写进记录，运行期只读。 */
export interface Reqs {
  deck: DeckReq[];
  play: PlayRestriction[];
}

/** 一条归一化记录。 */
export interface GcgRecord {
  key: string;
  kind: RecordKind;
  domain: Domain;
  name: string;
  englishName: string;
  aliases: Aliases;
  typeRaw: string;
  typeZh: string;
  desc: Desc;
  /** 是否允许被检索命中与文本链接。false 的记录仍可通过直接 key 访问。 */
  linkable: boolean;
  art: Art;
  stats: Stats;
  rel: Rel;
  flags: Flags;
  /** 分享码 id：牌组分享码里出现的就是它。null 表示不可加入牌组。 */
  share: number | null;
  /** 牌间依赖（构筑门槛 + 打出限制），构建期算好。 */
  reqs: Reqs;
  /** 检索语料（名称 + 全文，小写）。空串表示不参与描述检索（技能 / 术语）。 */
  searchText: string;
  version: string;
  /** 出边：本记录文本中引用到的其他记录 key。 */
  refs: string[];
  source: "piovium" | "genshin-db";
  prepared?: boolean;
  prepareTurns?: number;
  stateId?: number | null;
  altCount?: number;
  hidden?: boolean;
  /* ---------- v2 增强字段（全部可选，旧数据/旧缓存可继续读） ---------- */
  /** 可选目标提示（技能/卡牌的 targetList）。 */
  targets?: TargetHint[];
  /** 状态/增益元数据（piovium buffType/hintType/shownTokenName…）。 */
  buff?: BuffMeta;
  /** 基础伤害（构建期从技能 keyMap 归一）。 */
  damage?: DamageInfo;
  /** 效果摘要（伤害 / 元素 / 治疗 / 护盾的最大单次值）。 */
  fx?: FxInfo;
  /** 目标类别（我方角色 / 敌方角色 / 召唤物 / 支援牌），构建期由 targets 归一。 */
  aims?: string[];
  /** 角色称号（“循循守月·甘雨”）。 */
  storyTitle?: string;
  /** 多元素角色可汲取的副元素（若陀龙王等）。 */
  subElements?: string[];
  /** 对局实体在角色倒下后仍保留（召唤物/状态少数条目）。 */
  remainAfterDie?: boolean;
  /** 获取方式（genshin-db source / HoYoWiki 获取方式）。 */
  obtain?: string[];
  /** 获取方式的归一类别（初始获得 / 卡牌商店 / 角色邀约 / 酒馆挑战 / 活动 / 等级奖励 / 其他）。 */
  obtainKind?: string;
}

export interface DatasetStats {
  total: number;
  chars: number;
  cards: number;
  skills: number;
  skillChar: number;
  skillCard: number;
  terms: number;
  linkable: number;
  withFace: number;
  shadow: number;
  mirror: number;
  test: number;
  refs: number;
  /** 概念索引的名字数与条目数（一个名字可对应多条：既是卡牌又是关键词）。 */
  conceptNames: number;
  conceptEntries: number;
  /** v2 增强计数（可选，旧数据缺失时按 0/undefined 处理）。 */
  historyVersions?: number;
  rules?: number;
  cardBacks?: number;
  cardBoxes?: number;
  levelRewards?: number;
  obtain?: number;
  targets?: number;
  variants?: number;
  enemies?: number;
  squareDecks?: number;
  news?: number;
}

/** 概念索引的一组条目：同一个名字可能属于多种概念，按展示顺序排列。 */
export interface TermGroup {
  name: string;
  entries: Array<{ key: string; kind: string }>;
}

/* ---------- 历史版本（构建期 diff，运行时只读） ---------- */
export interface HistoryChange {
  v: string;
  /** balance：数值/费用/文本等玩法改动；text：纯文案/格式；metadata：版本号/卡面等修正。 */
  kind: "balance" | "text" | "metadata";
  /** 字段名 → [旧值, 新值]。 */
  fields: Record<string, [unknown, unknown]>;
  skills?: HistorySkillChange[];
}
export type HistorySkillChange =
  | { id: number; changed: Record<string, [unknown, unknown]> }
  | { id: number; added: unknown }
  | { id: number; removed: unknown };

export interface HistoryData {
  versions: string[];
  latestVersion: string;
  generatedAt: string;
  /** 记录 id（数字段）→ 变化列表，按版本升序。 */
  changes: Record<string, HistoryChange[]>;
  /** 版本 → 新增记录 key。 */
  added: Record<string, string[]>;
  /** 版本 → 被移除记录的 key。只用于“这张牌在该版本里还不存在”的存在性判断——
   *  被移除的牌不在最新数据里，没有可供重建的起点，所以不保留原记录。 */
  removed: Record<string, string[]>;
}

/* ---------- beta 前瞻 ---------- */
export interface BetaRecord {
  key: string;
  id: number;
  kind: "char" | "card";
  name: string;
  typeRaw?: string;
  typeZh?: string;
  element?: string;
  hp?: number | null;
  energy?: number | null;
  share?: number | null;
  effect?: string;
  story?: string;
  art?: boolean;
  tags?: string[];
  playCost?: CostEntry[];
  sinceVersion?: string;
}
export interface BetaChange {
  id: string;
  name: string;
  fields: Record<string, [unknown, unknown]>;
}
export interface BetaData {
  version: string;
  generatedAt: string;
  added: BetaRecord[];
  changed: BetaChange[];
}

/* ---------- 规则 / 收藏 / 来源 ---------- */
export interface RuleSection {
  id: number;
  name: string;
  rules: Array<{ title: string; content: string; image?: string }>;
}
/* genshin-db 的 tcgkeywords 不单设集合：实测 146 条全部已作为术语记录存在于 records（概念补充库
   的来源相同），再存一份只是重复——关键词释义一律走概念索引。 */
export interface CardBack {
  id: number;
  name: string;
  description?: string;
  source?: string;
  rarity?: number;
}
export interface CardBox {
  id: number;
  name: string;
  description?: string;
  source?: string;
  rarity?: number;
}
export interface LevelReward {
  id: number;
  name: string;
  exp?: number;
  unlock?: string;
  /** 该等级发放的奖励（名称 / 数量；id 为游戏内道具 id）。 */
  rewards?: Array<{ id: number; name: string; count: number }>;
}
export interface SourceMeta {
  id: string;
  name: string;
  url?: string;
  license?: string;
  note?: string;
}

/* ---------- 官方卡牌广场样本（构建期快照；只反映出现频率，不含胜率） ---------- */
/** 一套社区牌组样本。a 是 [卡牌 id, 份数, 卡牌 id, 份数 …] 的扁平数组；
 *  d 是创建日（北京时间所在日距 1970-01-01 的天数，× 86400000 得当日 UTC 零点）；
 *  l / v 是快照时的点赞数 / 浏览数。分享码不入包：需要时由 id 运行时重新编码。 */
export interface SquareDeck {
  c: number[];
  a: number[];
  t: string;
  u: string;
  d: number;
  l: number;
  v: number;
}
export interface SquareData {
  /** 快照日期（YYYY-MM-DD）。 */
  at: string;
  n: number;
  decks: SquareDeck[];
}

/* ---------- KQM 经典参考牌组（2024-03 快照，版本停留在 3.x / 4.0） ---------- */
export interface KqmDeck {
  name: string;
  /** 最后更新的游戏版本（如 "4.0"）。 */
  ver: string;
  tags: string[];
  c: number[];
  a: number[];
  note: string;
  video: string;
  good: number[];
  bad: number[];
}
export interface KqmData {
  at: string;
  commit: string;
  decks: KqmDeck[];
}

/* ---------- 环境情报（米游社公告 / 热斗档期；只存标题与摘要） ---------- */
export interface NewsItem {
  id: string;
  title: string;
  /** 发布时间（epoch 秒）。 */
  at: number;
  forum: string;
  official: boolean;
  summary: string;
  url: string;
  views: number;
  likes: number;
  /** patch 版本调整说明 / hotmode 热斗模式 / event 活动赛事 / guide 攻略与牌组。 */
  kind: "patch" | "hotmode" | "event" | "guide";
  /** 热斗档期（官方公告的「活动时间」，北京时间 YYYY-MM-DD HH:mm）。 */
  start?: string;
  end?: string;
  /** 热斗特殊规则条目。 */
  rules?: string[];
}
export interface NewsData {
  at: string;
  items: NewsItem[];
}

export interface Dataset {
  /** 数据格式版本，用于运行时判断是否需要丢弃旧缓存。v2 起含增强字段与历史/beta。 */
  v: number;
  builtAt: string;
  stats: DatasetStats;
  records: GcgRecord[];
  /** 概念索引：名字 → 条目。收录、去重、排序全部在构建期算好。 */
  terms: TermGroup[];
  /** 最新正式版本（如 v7.2.0）。 */
  latestVersion?: string;
  /** beta 通道版本（如 v7.2.54-beta）；无 beta 时 null。 */
  betaVersion?: string | null;
  /** 36 版本调整史；构建期生成、运行时只读。 */
  history?: HistoryData;
  /** beta 差异；默认不进卡池/检索。 */
  beta?: BetaData | null;
  /** genshin-db 结构化规则章节。 */
  rules?: RuleSection[];
  /** 官方卡牌广场牌组样本（构建期快照；只反映出现频率，不含胜率）。 */
  square?: SquareData | null;
  /** KQM 经典参考牌组（2024-03 快照，不代表当前环境）。 */
  kqm?: KqmData | null;
  /** 环境情报：版本说明 / 热斗档期 / 活动赛事 / 攻略（米游社快照）。 */
  news?: NewsData | null;
  /** 卡背 / 牌盒 / 等级奖励（收藏与 PvE 用）。 */
  cardBacks?: CardBack[];
  cardBoxes?: CardBox[];
  levelRewards?: LevelReward[];
  /** 数据来源与许可清单。 */
  sources?: SourceMeta[];
}

/** 构建期与运行时共同接受的最小记录形状校验。 */
export function isDataset(x: unknown): x is Dataset {
  if (!x || typeof x !== "object") return false;
  const d = x as Partial<Dataset>;
  return Array.isArray(d.records) && d.records.length > 0;
}

/* ---------- 牌组解析产物 ----------
   分享码解码后的内存视图：chars 是角色明细，groups 按牌类型分组，order 是分组顺序。
   以前这几个字段散在 state.current 的隐式结构里，读写双方都靠"记得有哪些字段"。 */
export interface ParsedChar {
  id: number;
  name: string;
  hp?: number;
  energy?: number;
  since?: string;
  element: string;
}

export interface ParsedCard {
  id: number;
  count: number;
  name: string;
  type: string;
  typeRaw: string;
  element: string;
  tags: string[];
  tagsRaw: string[];
  playCost: CostEntry[];
  dice: number;
  energy: number;
  related?: string | null;
  relatedId: number | null;
  /** 打出限制与牌组构筑限制：解析阶段就按领域类型收好，视图只负责渲染。 */
  restrictions: ReqBadge[];
  deckReqs: ReqBadge[];
  /** 可链接效果正文（命名即语义：effect 不会被误当叙事文本兜底成 story）。 */
  effect: string;
  since?: string;
}

export interface ParsedDeck {
  code: string;
  charIds: number[];
  cardIds: number[];
  chars: ParsedChar[];
  groups: Record<string, ParsedCard[]>;
  order: string[];
}

/** 弹层栈的一层。detail / term 可继续下钻，deckdiff 是互斥的整屏弹层。 */
/** 牌组差异视图：两段分享码 + 解析结果 + 两个显示开关。 */
export interface DeckDiffEntry {
  kind: "deckdiff";
  a: string;
  b: string;
  res: unknown;
  err: string;
  showSame: boolean;
  dirty: boolean;
}

interface OverlayBase {
  /** 弹层滚动位置：视图切换时保存/恢复，避免 innerHTML 重建后回到顶部。 */
  scrollTop?: number;
  /** 对比视图的横向滚动位置。 */
  cmpLeft?: number;
  /** 这层有没有自己的历史条目（#card= / #t= / #s=）。深链/前进重开的层没有——
      后退同步时按「有条目的层数」对齐目标深度，而不是数全部可回退层。 */
  hpushed?: boolean;
}

/* 弹层视图栈的一层。
   做成判别联合而不是「一堆可选字段」：栈是异质的，上一层的 id 与下一层无关。
   可选项堆在一起时，读 top.ids 只能靠非空断言「此刻一定是 detail」——
   而这件事本该由 kind 收窄来保证。 */
export type OverlayEntry =
  | (OverlayBase & { kind: "detail"; id: number; ids: number[]; idx: number })
  | (OverlayBase & { kind: "term"; name: string })
  | (OverlayBase & { kind: "skill"; key: string })
  | (OverlayBase & { kind: "compare"; ids: number[]; onlyDiff: boolean; showSim: boolean })
  | (OverlayBase & DeckDiffEntry)
  | (OverlayBase & { kind: "qr" })
  | (OverlayBase & { kind: "textimport" })
  | (OverlayBase & { kind: "cache" })
  | (OverlayBase & { kind: "views" });

/* ---------- 卡池条目 ----------
   把角色与实体卡摊平成同一种形状，供卡库、检索、对比、导出共用。
   与统一数据集（GcgRecord）不同：这里带的是"界面要展示的字段"（元素、费用、限制），
   已经算好，视图不再自己推导。 */
export interface PoolEntry {
  kind: "char" | "card";
  id: number;
  name: string;
  englishName?: string;
  element: string;
  type: string;
  typeRaw: string;
  domain: Domain;
  deckable: boolean;
  art: boolean;
  tags: Array<string | null>;
  tagsRaw: string[];
  hp?: number | null;
  energy?: number | null;
  ver?: string;
  share?: number | null;
  restrictions: PlayRestriction[];
  deckReqs: DeckReq[];
  related?: string | null;
  relatedId: number | null;
  playCost: CostEntry[];
  dice: number;
  energyCost: number;
  /* 注意：PoolEntry 不设 desc 字段——角色/卡牌的文本语义不同（叙事 vs 可链接），
     压平成一个 string 就重新打开「误链简介」的事故面；检索走 descAll。 */
  /** 名称 + 描述的小写全文，供描述检索直接 includes，避免每次重新拼接。 */
  descAll: string;
  /** 社区俗称/缩写（检索用）。 */
  nick?: string[];
  /** 可选目标提示。 */
  targets?: TargetHint[];
  /** 基础伤害（技能/卡牌）。 */
  damage?: DamageInfo;
  /** 状态/增益元数据。 */
  buff?: BuffMeta;
  /** 获取方式与归一类别。 */
  obtain?: string[];
  obtainKind?: string;
  /** beta 通道记录。 */
  beta?: boolean;
  /** PvE 魔物牌（不可构筑）。 */
  enemy?: boolean;
  /** 效果摘要（伤害 / 元素 / 治疗 / 护盾）。 */
  fx?: FxInfo;
  /** 目标类别（我方角色 / 敌方角色 / 召唤物 / 支援牌），构建期归一，多值。 */
  aims?: string[];
}

/* ---------- 技能条目 ----------
   角色技能与装备牌特技共用一种形状：装备牌特技的 ownerKind 是 "card"。 */
export interface SkillEntry {
  kind: "skill";
  key: string;
  /** 数据源里的技能 id（键末段）。 */
  id: number;
  name: string;
  englishName: string;
  /** 原始技能类型码与中文名：普攻 / 战技 / 爆发 / 被动 / 特殊。 */
  tag: string;
  tagZh: string;
  cost: CostEntry[];
  /** 效果正文（唯一字段；旧实现与 desc 同值双字段，鼓励「只改一个」的漂移）。 */
  effect: string;
  hidden: boolean;
  prepared: boolean;
  prepareTurns: number;
  stateId: number | null;
  altCount: number;
  /* 归属：角色技能 ownerKind="char"；装备牌特技 ownerKind="card"。
     两条构建路径的字段略有差异——数据集路径额外给 ownerKey / ownerCardId / art / linkable，
     旧数据源路径只给 ownerId。因此后四个都是可选的。 */
  ownerId: number | null;
  ownerName: string;
  ownerKind: "char" | "card";
  ownerKey?: string;
  ownerCardId?: number | null;
  art?: Art | null;
  linkable?: boolean;
  /** v2：技能图标、基础伤害、目标提示、效果摘要。 */
  icon?: string;
  damage?: DamageInfo;
  targets?: TargetHint[];
  fx?: FxInfo;
}

/* ---------- 牌组存储 ----------
   两套形状是刻意分开的：持久化用元组数组（JSON 直存），内存操作用 Map（按 id 定位）。
   以前两者都是裸的 `[]` / `new Map()`，推断成 never，下游几十处属性访问全靠运气。 */
export interface DeckRevision {
  at: number;
  chars: number[];
  cards: Array<[number, number]>;
}
export interface Deck {
  /** 存储结构版本（normalizeDeck 落盘时写；旧数据缺失按 v1 处理后升级）。 */
  v?: 2;
  id: number;
  name: string;
  /** 角色 id，最多 3 个。 */
  chars: number[];
  /** [卡牌 id, 份数]，顺序即牌组内展示顺序。 */
  cards: Array<[number, number]>;
  /** 牌组备注（对局思路 / 起手要素），管理面板可编辑；可缺省（旧数据无此字段）。 */
  note?: string;
  /** 核心牌 id 清单（构筑依赖的少张数卡），概览条列出「仅 1 张」提醒；可缺省。 */
  core?: number[];
  /** 最近几次保存前的快照（最多 8 个；只在内容真正变化时留点）。 */
  revisions?: DeckRevision[];
  updatedAt: number;
}

export interface Draft {
  chars: number[];
  cards: Map<number, number>;
}

/** 牌组医生的一条提示：错误阻断分享码；警告/建议只展示。
 *  rule 是规则手册里可跳转的章节标题（没有对应章节就不写）；ver 标明这条只在指定版本下成立。 */
export interface DeckIssue {
  level: "err" | "warn" | "info";
  text: string;
  ids: number[];
  rule?: string;
  ver?: string;
}
export interface DeckAnalysis {
  issues: DeckIssue[];
  /** 缺卡清单：按「我的拥有」标记，牌组里还没拿到的牌（用户从未标记过拥有时为空数组）。 */
  missing: MissingCard[];
  stats: {
    avgDice: number;
    zeroCost: number;
    cardCount: number;
    combatActions: number;
    fastActions: number;
    support: number;
    weapons: number;
    artifacts: number;
    evolution: string[];
    maxHit: number;
    heals: number;
    shields: number;
  };
}
export interface MissingCard {
  id: number;
  name: string;
  count: number;
  /** 获取方式类别（角色邀约 / 卡牌商店 / …）。 */
  kind: string;
  /** 获取方式原文。 */
  text: string;
}

/* ---------- 对局记录（本地存储，随备份导出） ---------- */
export interface MatchRecord {
  /** 毫秒时间戳，兼作 id。 */
  at: number;
  /** 我方牌组 id（80-deck 的 Deck.id）；临时导入的牌组没有对应项时为 null。 */
  deckId: number | null;
  /** 我方三名角色。 */
  chars: number[];
  /** 对手三名角色（可只填已知的）。 */
  opp: number[];
  first: boolean;
  win: boolean;
  note: string;
}

/* ---------- 牌组限制与打出限制 ----------
   两者在界面上并列成徽标（allReqs），但来源不同：
     · DeckReq —— 构筑门槛，加入牌组前就要满足（角色 / 元素 / 地区阵营）
     · PlayRestriction —— 对局中生效（秘传限 1 / 天赋须在场 / 武器限定 / 限打张数）
   以前都是裸 `[]`，推断成 never，导致 allReqs 的下游全部失类型。 */
export interface DeckReq {
  code: "deckChar" | "deckEl" | "deckTag";
  short: string;
  label: string;
  name?: string;
  charId?: number | null;
  tag?: string;
  n?: number;
}

export interface PlayRestriction {
  code: "legend" | "talent" | "weapon" | "once";
  short: string;
  label: string;
}

export type ReqBadge = DeckReq | PlayRestriction;

/* ---------- 检索命中 ----------
   kind 除了角色/卡牌，还可能是概念（术语没有独立 id，靠 name 定位）。 */
export interface SearchHit {
  kind: "char" | "card" | "concept";
  id: number | null;
  name: string;
  score: number;
  match: string;
  note?: string;
  buildable?: boolean;
  ver?: string;
  noShare?: boolean;
  /** 概念命中时记录它实际对应的类别（术语 / 技能 / 卡牌…），用于结果分组。 */
  ckind?: string;
  /** 描述命中的原文（descSnippet 在渲染时切片高亮）——瓦片要解释「为什么命中」。 */
  descText?: string;
  /** 命中的社区俗称（match=alias 时用于结果行说明）。 */
  alias?: string;
}

/** 检索建议（输入框下拉）的一条：gap 越小越靠前。 */
export interface SuggestHit {
  name: string;
  kind: string;
  gap: number;
}

/** 卡池统计：筛选 chips 的计数、版本列表等界面读数都从这里走。 */
export interface PoolStats {
  total: number;
  buildable: number;
  testFiltered: number;
  shadowFiltered: number;
  byType: Record<string, number>;
  byEl: Record<string, number>;
  byTag: Record<string, number>;
  versions: string[];
}

/* ---------- 导出格式 ----------
   导出物是给外部消费的契约（复制的 JSON / 下载的 CSV），字段一旦发出就不该随意改名。 */
export interface ExportSkill {
  name: string;
  type: string | null;
  typeZh: string;
  cost: Array<{ type: string; count: number }>;
  prepared: boolean;
  prepareTurns: number;
  description: string;
}

export interface ExportCard {
  id: number;
  shareId: number | null;
  name: string;
  typeRaw: string;
  type: string;
  tagsRaw: string[];
  tags: Array<string | null>;
  playCostRaw: unknown;
  diceCost: number;
  energyCost: number;
  relatedCharacterId: number | null;
  relatedCharacter: string | null;
  restrictions: ReqBadge[];
  deckRequirements: Array<{ code: string; short: string; label: string; tag: string | null; characterId: number | null; minCount: number | null }>;
  count: number;
  sinceVersion?: string;
  description: string;
  image: string;
  category: string;
}

export interface ExportChar {
  id: number;
  shareId: number | null;
  name: string;
  englishName: string | null;
  element: string;
  tagsRaw: string[];
  tags: Array<string | null>;
  hp?: number | null;
  maxEnergy?: number | null;
  sinceVersion?: string;
  skills: ExportSkill[];
  image: string;
}

/* ---------- 概念索引条目 ----------
   概念来自六类来源（角色 / 卡牌 / 技能 / 关键词 / 补充概念 / 术语），
   形状是并集而非统一：术语页只展示命中的那几个字段，因此都可选。
   mirrorCard 表示「名字与某张卡同名、但本身是叙事词」，检索时不再单列。 */
export interface TermEntry {
  src: number;
  kind: string;
  name: string;
  /** 可链接释义（效果 / 规则）。角色简介永远不进这里——它在 story 字段，
      数据形状保证「把简介 linkify」这类事故无法发生。 */
  desc: string;
  /** 角色简介（叙事文本）：展示只转义、检索可命中、永不参与链接。 */
  story?: string;
  mirrorCard?: boolean;
  type?: string;
  cost?: unknown;
  owner?: string;
  ownerId?: number | null;
  prepared?: boolean;
  prepareTurns?: number;
  artId?: number | null;
  shareId?: number | null;
  hp?: number | null;
  energy?: number | null;
  id?: number | null;
  key?: string;
  playCost?: unknown;
  /** 卡面地址（概念页缩略图）；空串表示无牌面。 */
  image?: string;
  ownerKind?: string;
  ckind?: string;
}

/* ---------- 上下文菜单（core/menu 渲染，93-contextmenu 定策略） ----------
   长按 / 右键 / 键盘共用的纯数据描述：注册表给什么，菜单画什么。
   children 为子级（根层保持 ≤7 项，同族操作收进子级）；checked 画 ✓；
   hint 是右侧弱化说明；danger 危险色；sep 分隔线占位。 */
export interface CtxItem {
  label: string;
  run?: () => void;
  children?: CtxItem[];
  checked?: boolean;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  sep?: boolean;
}
export interface CtxMenu {
  title?: string;
  items: CtxItem[];
}
