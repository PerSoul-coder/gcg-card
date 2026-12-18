/* 54-kb.ts —— 资料库：版本动态 / 规则手册 / 社区牌组 / 环境情报 / 收藏进度 / 魔物牌 / 对局记录 / beta 前瞻。
 *
 * ========== 定位 ==========
 * 卡库回答「有哪些牌、它们是什么」，牌组页回答「这套牌合不合法」，资料库回答其余的
 * 「周边但会影响构筑决策」的问题：这个版本改了什么、规则原文怎么写、大家在用什么、
 * 现在是什么模式、我还缺哪些牌、对面魔物什么技能、我自己的战绩如何。
 *
 * ========== 约束 ==========
 * · 数据全部来自构建期快照（dataset 的 history / rules / square / kqm / news / beta），
 *   运行时只读、不联网；唯一的本地数据是「拥有」标记与对局记录。
 * · 社区样本只能回答「出现得多不多」：每个数字都带样本量与快照日期，文案固定写「非胜率」。
 * · 列表一律分块渲染（广场 936 套 × 3 张头像不能一次进 DOM）；输入类控件只重绘结果区，
 *   不整页重建（否则输入框每敲一键就失焦）。
 * · 地址栏可分享：#kb=分区&参数；分区切换用 replaceState，不给浏览器历史塞垃圾。 */
import { $, esc, toast, copyText } from "./core/dom";
import { safeReplaceState } from "./core/history";
import { state } from "./data/state";
import { recordOfId, keyIdOf, nameOfId, charRecords } from "./data/records";
import { pool } from "./45-pool";
import { toggleFav } from "./45-pool";
import { browseTile } from "./85-views";
import { overlayClose, showDetail, showDetailAt } from "./90-detail";
import { activeDeckId, decks, draftAdd, importDeckAs, openDraftPanel, setActiveDeckById } from "./80-deck";
import { addOwned, clearOwned, isOwned, owned, removeOwned } from "./data/ownership";
import { deckAnalysis } from "./82-doctor";
import { versionImpact } from "./83-version-impact";
import { addMatch, addMatches, clearMatches, fmtMatchTime, matchStats, matches, removeMatch, restoreMatch } from "./data/matches";
import { recordUndo } from "./core/undo";
import { memoPersonal } from "./core/store";
import type { WinSplit } from "./data/matches";
import {
  HOT_STATUS_ZH, NEWS_KIND_ZH, deckCodeOf, deckDay, decksUsing, fmtNewsDate, hotModes, hotStatus,
  kqmDecks, kqmMeta, nearestDecks, newsItems, pairsOf, popularityOf, squareDecks, squareMeta, triosTop,
} from "./data/community";
import { dsCardBacks, dsCardBoxes, dsLatestVersion, dsLevelRewards, dsRules } from "./07-dataset";
import { FIELD_ZH, historyOf, historyVersions, versionDigest } from "./data/history";
import { betaAdded, betaChanged, betaEnabled, betaVersion, setBetaEnabled } from "./data/beta";
import { costText } from "./30-deps";
import { linkify } from "./40-concepts";
import { MECHS, mechMaskOf } from "./44-mechs";
import { ELE_ZH, ICON_X, imgIcon } from "./core/resources";
import type { CostEntry, Draft, GcgRecord, KqmDeck, NewsItem, PoolEntry, SquareDeck } from "./types";

/* ---------- 分区与状态 ---------- */
const KB_SECTIONS: Array<{ id: string; label: string; hint: string }> = [
  { id: "ver", label: "版本动态", hint: "每个版本新增 / 调整了哪些牌" },
  { id: "mech", label: "机制图谱", hint: "按效果文本归类的机制与相关卡牌" },
  { id: "rules", label: "规则手册", hint: "官方规则原文，按章节" },
  { id: "decks", label: "社区牌组", hint: "官方卡牌广场样本与经典参考牌组" },
  { id: "meta", label: "环境情报", hint: "热斗模式档期与规则、版本与赛事公告" },
  { id: "coll", label: "收藏进度", hint: "我的拥有进度、卡背 / 牌盒 / 等级奖励" },
  { id: "enemy", label: "魔物牌", hint: "酒馆挑战 / 邀约对局的对手" },
  { id: "match", label: "对局记录", hint: "自己的战绩：先后手、对手角色" },
  { id: "mine", label: "牌组总览", hint: "我的全部牌组：医生、缺卡、战绩、最近参照" },
  { id: "beta", label: "beta 前瞻", hint: "测试服数据（默认关闭）" },
];
const kbState: {
  sec: string; ver: string; card: number | null; trio: number[] | null; src: "square" | "kqm";
  deckSort: "rec" | "like" | "new"; deckQ: string; openDeck: number;
  metaKind: "" | NewsItem["kind"]; rulesQ: string; rulesCh: number;
  enemyEl: string; enemyQ: string; matchDeckId: number | null; matchOpp: number[]; more: number;
  matchFilterDeck: number | null; matchFilterWin: "" | "win" | "lose"; matchFilterFirst: "" | "first" | "second";
} = {
  sec: "ver", ver: "", card: null, trio: null, src: "square",
  deckSort: "rec", deckQ: "", openDeck: -1,
  metaKind: "", rulesQ: "", rulesCh: 0,
  enemyEl: "", enemyQ: "", matchDeckId: null, matchOpp: [], more: 0,
  matchFilterDeck: null, matchFilterWin: "", matchFilterFirst: "",
};
const CHUNK = 24;   /* 列表分块：每次多显示这么多行 */
const secOf = (id: string) => KB_SECTIONS.find(s => s.id === id) || KB_SECTIONS[0];

/* ---------- 地址栏：#kb=分区&v=…&card=… ---------- */
function kbHash(): string {
  const p: string[] = [];
  if (kbState.sec === "ver" && kbState.ver) p.push("v=" + kbState.ver);
  if (kbState.card != null) p.push("card=" + kbState.card);
  if (kbState.src !== "square") p.push("src=" + kbState.src);
  if (kbState.metaKind) p.push("k=" + kbState.metaKind);
  return "#kb=" + kbState.sec + (p.length ? "&" + p.join("&") : "");
}
function syncKbHash(): void { safeReplaceState(null, kbHash()); }
/** 从详情页「看牌组」/ 全局检索等入口打开资料库（切换页签并带上筛选）。
 *  额外参数只用于「把用户送到正确的一屏」：deckQ 搜某套社区牌组、rulesCh/Q 定位规则章、
 *  src 选择广场/ KQM；它们不写进 #kb= 深链，属于一次性的上下文。 */
export function openKb(sec: string, extra: {
  ver?: string; card?: number | null; kind?: string;
  deckQ?: string; src?: "square" | "kqm"; rulesCh?: number; rulesQ?: string;
  matchDeckId?: number | null;
} = {}): void {
  /* 单一入口：从详情 / 帮助里跳过来时先收起弹层，否则资料库被盖在弹层下面 */
  overlayClose();
  kbState.sec = secOf(sec).id;
  kbState.card = extra.card != null ? Number(extra.card) : null;
  kbState.trio = null;
  if (extra.ver != null) kbState.ver = extra.ver;
  if (extra.kind != null) kbState.metaKind = extra.kind as NewsItem["kind"];
  /* 这些是「一次性的定位参数」：打开时不传就清空，避免上次搜索词的幽灵筛选。 */
  kbState.deckQ = extra.deckQ != null ? extra.deckQ : "";
  if (extra.src != null) kbState.src = extra.src;
  kbState.rulesCh = extra.rulesCh != null ? (Number(extra.rulesCh) || 0) : 0;
  kbState.rulesQ = extra.rulesQ != null ? extra.rulesQ : "";
  if (extra.matchDeckId !== undefined) {
    kbState.matchDeckId = extra.matchDeckId == null ? null : Number(extra.matchDeckId);
    kbState.matchOpp = [];
    kbState.matchFilterDeck = null; kbState.matchFilterWin = ""; kbState.matchFilterFirst = "";
  }
  kbState.more = 0; kbState.openDeck = -1;
  syncKbHash();
  switchView("kb");
}
/** 解析 #kb=…（99-main 的路由调用）；不是资料库 hash 返回 false。 */
export function applyKbHash(h: string): boolean {
  const m = /^kb=([\w-]*)(?:&(.*))?$/.exec(String(h || ""));
  if (!m) return false;
  kbState.sec = secOf(m[1]).id;
  kbState.card = null; kbState.trio = null; kbState.metaKind = ""; kbState.more = 0; kbState.openDeck = -1;
  kbState.deckQ = ""; kbState.rulesQ = ""; kbState.rulesCh = 0;
  /* 深链是完整状态：未出现的参数必须回到默认，不能沿用上一次会话遗留的筛选 */
  kbState.ver = ""; kbState.src = "square";
  kbState.enemyEl = ""; kbState.enemyQ = "";
  kbState.matchDeckId = null; kbState.matchOpp = [];
  kbState.matchFilterDeck = null; kbState.matchFilterWin = ""; kbState.matchFilterFirst = "";
  for (const kv of (m[2] || "").split("&")) {
    const i = kv.indexOf("=");
    if (i < 0) continue;
    const k = kv.slice(0, i), v = kv.slice(i + 1);
    /* 深链可能在数据就绪前解析：先记下 id，渲染时再校验是否存在（否则首屏会丢掉 card 过滤） */
    if (k === "card" && Number.isFinite(Number(v)) && Number(v) > 0) kbState.card = Number(v);
    /* 数据未就绪时 historyVersions() 还是空数组，不能在这一步丢掉合法版本；
       先按格式记下，渲染时再由 verResultsHtml / verCtlHtml 按真实版本表校验。 */
    else if (k === "v" && /^v\d+(?:\.\d+)*$/.test(v)) kbState.ver = v;
    else if (k === "src" && v === "kqm") kbState.src = "kqm";
    else if (k === "k" && v in NEWS_KIND_ZH) kbState.metaKind = v as NewsItem["kind"];
  }
  return true;
}

/* ---------- 通用小件 ---------- */
const avatars = (ids: number[], cls = "kb-av"): string =>
  ids.map(id => `<img class="${cls}" src="${imgIcon(id)}" alt="" title="${esc(nameOfId(id))}" loading="lazy" decoding="async" width="40" height="40">`).join("");
const chip = (on: boolean, label: string, attrs: string, title = ""): string =>
  `<button class="fchip${on ? " on" : ""}" ${attrs}${title ? ` title="${esc(title)}"` : ""}>${label}</button>`;
const count = (n: number) => ` <b>${n}</b>`;
const outLink = (url: string, text: string, title = ""): string =>
  `<a class="kb-linkout" href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow"${title ? ` title="${esc(title)}"` : ""}>${esc(text)} ↗</a>`;
/* 一条横贯数字 + 进度条：收藏进度 / 样本热度共用 */
const bar = (pct: number): string =>
  `<span class="kb-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></span>`;

/* ============================================================
   版本动态
   ============================================================ */
/* 一项字段变化的可读写法：数值写「旧 → 新」，文本类只报字段名（全文在详情的调整历史里） */
function fieldChangeText(f: string, pair: unknown[] | undefined): string {
  const [a, b] = (pair || [null, null]) as [unknown, unknown];
  const label = FIELD_ZH[f] || f;
  if (f === "hp" || f === "maxEnergy") return `${label} ${a ?? "—"} → ${b ?? "—"}`;
  if (f === "playCost") return `费用 ${costText(Array.isArray(a) ? a as CostEntry[] : []) || "—"} → ${costText(Array.isArray(b) ? b as CostEntry[] : []) || "—"}`;
  if (f === "name") return `改名：${String(a ?? "")} → ${String(b ?? "")}`;
  return label;
}
function verResultsHtml(): string {
  const vers = historyVersions();
  if (!vers.length) return `<div class="empty-hint slim">没有版本调整史数据</div>`;
  const v = vers.includes(kbState.ver) ? kbState.ver : vers[vers.length - 1];
  const i = vers.indexOf(v);
  const prev = i > 0 ? vers[i - 1] : "";
  const dg = versionDigest(v);
  /* 新增：只列可构筑的牌（对局实体是随技能一起加的，列出来只是噪音） */
  const byId = new Map(pool.map(x => [x.id, x] as [number, PoolEntry]));
  const added: PoolEntry[] = [];
  for (const k of dg.added) {
    const id = keyIdOf(k);
    const r = recordOfId(id);
    if (!r || r.share == null || r.flags.enemy) continue;
    const x = byId.get(id);
    if (x) added.push(x);
  }
  /* 调整：玩法相关（balance / text）才列；数据修正不列 */
  const rows: string[] = [];
  let textOnly = 0;
  for (const c of dg.changed) {
    const r = recordOfId(Number(c.id));
    if (!r || r.share == null || r.flags.enemy) continue;
    for (const ch of historyOf(r.key)) {
      if (ch.v !== v) continue;
      const fields = Object.entries(ch.fields || {}).filter(([f]) => !["sinceVersion", "shareId", "cardFace", "relatedCharacterId"].includes(f));
      const skills = ch.skills || [];
      if (!fields.length && !skills.length) continue;
      if (ch.kind === "metadata") continue;
      const pills = fields.map(([f, pair]) => `<span class="tagpill${["description", "playingDescription"].includes(f) ? " txt" : ""}">${esc(fieldChangeText(f, pair))}</span>`).join("")
        + (skills.length ? `<span class="tagpill">技能 ${skills.map(s => ("changed" in s ? Object.keys(s.changed || {}).map(k => FIELD_ZH[k] || k).join("/") : "added" in s ? "新增" : "移除")).join("、")}</span>` : "");
      if (fields.every(([f]) => ["description", "playingDescription"].includes(f))) textOnly++;
      rows.push(`<div class="kb-chrow">
        <button class="kb-chname" data-id="${Number(c.id)}" title="查看当前版本">${esc(r.name)}</button>
        <span class="kb-chpills">${pills}</span>
        ${prev ? `<button class="lbtn" data-kbold="${Number(c.id)}" data-kbv="${esc(prev)}" title="用时间机器看调整前（${esc(prev)}）的这张牌">调整前</button>` : ""}
      </div>`);
    }
  }
  const shown = rows.slice(0, Math.min(rows.length, 40 + kbState.more));
  const impacts = versionImpact(v, decks);
  const impactBlock = decks.length
    ? `<div class="sk-sec">我的牌组影响 <small>${impacts.length} 套受影响</small></div>
       ${impacts.length ? `<div class="kb-impact">${impacts.map(im => `<details class="kb-impact-item">
          <summary><b>${esc(im.deckName)}</b><small>${im.changed.length ? `调整 ${im.changed.length} 张` : ""}${im.changed.length && im.unavailable.length ? " · " : ""}${im.unavailable.length ? `当时缺失 ${im.unavailable.length} 张` : ""}</small></summary>
          <div class="kb-impact-chips">
            ${im.changed.map(c => `<button class="blchip" data-vgoto="${c.id}" title="${esc(c.fields.map(f => FIELD_ZH[f] || f).join(" / ") || "技能调整")}">${esc(c.name)}</button>`).join("")}
            ${im.unavailable.map(c => `<button class="blchip miss" data-vgoto="${c.id}" title="这张牌在 ${esc(v)} 时尚未加入（${esc(c.since || "未知版本")}）">${esc(c.name)} · ${esc(c.since || "未加入")}</button>`).join("")}
          </div>
        </details>`).join("")}</div>`
          : `<div class="dnote">按 ${esc(v)} 检查：当前 ${decks.length} 套牌组没有版本调整或当时缺失的牌。</div>`}`
    : "";
  return `
    <div class="kb-statline"><span>新增 <b>${added.length}</b> 张可构筑的牌</span><span>调整 <b>${rows.length}</b> 张（其中纯文案 ${textOnly}）</span>${v === dsLatestVersion() ? `<span class="kb-now">当前版本</span>` : ""}</div>
    ${impactBlock}
    ${added.length ? `<div class="sk-sec">本版本新增 <small>${added.length}</small></div><div class="card-grid">${added.slice(0, 40).map(x => browseTile(x, false)).join("")}</div>` : `<div class="dnote">这个版本没有新增可构筑的牌。</div>`}
    ${shown.length ? `<div class="sk-sec">本版本调整 <small>${rows.length}</small></div><div class="kb-chlist">${shown.join("")}</div>` : ""}
    ${rows.length > shown.length ? `<button class="kb-more" data-kbmore="1">再显示 ${Math.min(CHUNK, rows.length - shown.length)} 条（还有 ${rows.length - shown.length} 条）</button>` : ""}`;
}
/* ============================================================
   机制图谱
   ============================================================ */
function mechResultsHtml(): string {
  const groups = MECHS.map((m, i) => {
    const list = pool.filter(x => (mechMaskOf(x.id) & (1 << i)) !== 0);
    return { m, list };
  }).filter(g => g.list.length).sort((a, b) => b.list.length - a.list.length);
  if (!groups.length) return `<div class="empty-hint slim">当前数据没有可归类的机制</div>`;
  const rows = groups.map(({ m, list }) => {
    const top = list.slice(0, 12);
    return `<details class="kb-mech"${list.length <= 12 ? " open" : ""}>
      <summary><b>${esc(m.label)}</b><small>${list.length} 张</small></summary>
      <div class="blchips">${top.map(x => `<button class="blchip" data-goto="${x.id}">${esc(x.name)}</button>`).join("")}
        ${list.length > top.length ? `<span class="blmore">…等 ${list.length} 张，可在卡库用「机制 → ${esc(m.label)}」筛选</span>` : ""}</div>
    </details>`;
  }).join("");
  return `<div class="kb-statline"><span><b>${groups.length}</b> 类机制</span><span>按效果文本的 curated 正则归类；角色牌不参与机制维度</span></div><div class="kb-mechs">${rows}</div>`;
}
function verCtlHtml(): string {
  const vers = historyVersions();
  const v = vers.includes(kbState.ver) ? kbState.ver : (vers[vers.length - 1] || "");
  const i = vers.indexOf(v);
  return `<div class="kb-ctl">
    <button class="lbtn" data-kbver="${esc(vers[Math.max(0, i - 1)] || v)}"${i <= 0 ? " disabled" : ""} title="上一个版本">‹ ${i > 0 ? esc(vers[i - 1]) : "最早"}</button>
    <select class="bg-sel" data-kbver="" title="选择版本">${vers.slice().reverse().map(x => `<option value="${esc(x)}"${x === v ? " selected" : ""}>${esc(x)}${x === dsLatestVersion() ? "（最新）" : ""}</option>`).join("")}</select>
    <button class="lbtn" data-kbver="${esc(vers[Math.min(vers.length - 1, i + 1)] || v)}"${i >= vers.length - 1 ? " disabled" : ""} title="下一个版本">${i < vers.length - 1 ? esc(vers[i + 1]) : "最新"} ›</button>
  </div>`;
}

/* ============================================================
   规则手册
   ============================================================ */
function rulesResultsHtml(): string {
  const all = dsRules();
  const q = kbState.rulesQ.trim().toLowerCase();
  const chs = all.filter(r => !kbState.rulesCh || r.id === kbState.rulesCh);
  let shown = 0;
  const html = chs.map(r => {
    const rules = (r.rules || []).filter(x => !q || (x.title + " " + x.content).toLowerCase().includes(q));
    shown += rules.length;
    if (!rules.length) return "";
    return `<details class="rule-sec"${chs.length === 1 ? " open" : ""}><summary>${esc(r.name)} <small>${rules.length}</small></summary>
      ${rules.map(x => `<div class="rule-item"><b>${esc(x.title)}</b><div class="dtext">${linkify(esc(x.content))}</div></div>`).join("")}</details>`;
  }).join("");
  if (!shown) return `<div class="empty-hint slim">没有匹配「${esc(kbState.rulesQ)}」的规则条目</div>`;
  return html;
}

/* ============================================================
   社区牌组
   ============================================================ */
function deckCardsHtml(_c: number[], a: number[]): string {
  const pairs = pairsOf(a);
  /* 按类型分组的一行行文字 chip：30 张牌不铺图（图片量太大），点名字进详情 */
  const byType = new Map<string, string[]>();
  for (const [id, n] of pairs) {
    const r = recordOfId(id);
    if (!r) continue;
    const t = r.typeZh || "其他";
    (byType.get(t) || byType.set(t, []).get(t)!).push(`<button class="blchip" data-goto="${id}">${esc(r.name)}${n > 1 ? ` ×${n}` : ""}</button>`);
  }
  return `<div class="kb-deckcards">${[...byType.entries()].map(([t, l]) => `<div><small>${esc(t)} ${l.length}</small>${l.join("")}</div>`).join("")}</div>`;
}
function deckActs(dataSdk: string, i: number): string {
  return `<span class="kb-deckacts">
    <button class="lbtn" data-kbcode="${dataSdk}:${i}" title="按牌组内容重新生成分享码并复制">分享码</button>
    <button class="lbtn primary" data-kbload="${dataSdk}:${i}" title="把这套牌组导入为一个新的牌组（之后可在牌组管理里修改）">载入牌组</button></span>`;
}
function deckRowHtml(d: SquareDeck, i: number): string {
  const open = kbState.openDeck === i;
  return `<div class="kb-deck${open ? " open" : ""}">
    <div class="kb-deckrow">
      <button class="kb-deckav" data-kbd="${i}" title="${open ? "收起牌表" : "展开牌表"}">${avatars(d.c)}</button>
      <button class="kb-deckmain" data-kbd="${i}"><b>${esc(d.t || "未命名牌组")}</b>
        <small>${esc(d.u || "匿名")} · ${deckDay(d.d)}${d.l ? ` · 赞 ${d.l}` : ""}${d.v ? ` · 浏览 ${d.v}` : ""}</small></button>
      ${deckActs("sq", i)}
    </div>${open ? deckCardsHtml(d.c, d.a) : ""}</div>`;
}
function kqmRowHtml(d: KqmDeck, i: number): string {
  const open = kbState.openDeck === i;
  const names = (ids: number[]) => ids.map(id => nameOfId(id)).join("、");
  return `<div class="kb-deck${open ? " open" : ""}">
    <div class="kb-deckrow">
      <button class="kb-deckav" data-kbd="${i}" title="${open ? "收起牌表" : "展开牌表"}">${avatars(d.c)}</button>
      <button class="kb-deckmain" data-kbd="${i}"><b>${esc(d.name)}</b>
        <small>版本 ${esc(d.ver)}${d.tags.length ? " · " + d.tags.map(esc).join(" / ") : ""}${names(d.c) ? " · " + esc(names(d.c)) : ""}</small></button>
      ${deckActs("kqm", i)}
    </div>
    ${open ? `${d.note ? `<div class="dtext kb-note">${esc(d.note.slice(0, 400))}${d.note.length > 400 ? "…" : ""}</div>` : ""}
      ${d.good.length || d.bad.length ? `<div class="kb-matchup">${d.good.length ? `<span><b>好打</b>${d.good.map(id => `<button class="blchip" data-goto="${id}">${esc(nameOfId(id))}</button>`).join("")}</span>` : ""}${d.bad.length ? `<span><b>难打</b>${d.bad.map(id => `<button class="blchip" data-goto="${id}">${esc(nameOfId(id))}</button>`).join("")}</span>` : ""}</div>` : ""}
      ${deckCardsHtml(d.c, d.a)}` : ""}</div>`;
}
function triosHtml(): string {
  const m = squareMeta();
  const top = triosTop(12);
  if (!m || !top.length) return "";
  const max = top[0].n;
  return `<div class="sk-sec">常见三人组 <small>出现套数 · 样本 ${m.n}</small></div><div class="kb-trios">${top.map(t => {
    const key = t.c.join(",");
    const on = !!kbState.trio && kbState.trio.join(",") === key;
    return `<button class="kb-trio${on ? " on" : ""}" data-kbtrio="${key}" title="只看用这套三人组的牌组（${t.n} 套，${(t.n / m.n * 100).toFixed(1)}%）">
      ${t.c.map(id => `<img src="${imgIcon(id)}" alt="" loading="lazy" decoding="async" width="40" height="40">`).join("")}
      ${bar(t.n / max * 100)}<b>${t.n}</b></button>`;
  }).join("")}</div>`;
}
function decksResultsHtml(): string {
  /* 不存在的 id 不参与筛选（深链过期 / 数据更新后牌被移除） */
  const card = kbState.card != null && recordOfId(kbState.card) ? kbState.card : null;
  const trio = kbState.trio;
  const q = kbState.deckQ.trim().toLowerCase();
  const filtChip = card != null || trio
    ? `<div class="kb-filterline"><span>筛选：</span>${card != null ? chip(true, `含「${esc(nameOfId(card))}」`, 'data-kbclear="card"', "点击取消") : ""}${trio ? chip(true, `三人组：${trio.map(id => esc(nameOfId(id))).join(" / ")}`, 'data-kbclear="trio"', "点击取消") : ""}</div>`
    : "";
  if (kbState.src === "kqm") {
    let list = kqmDecks();
    if (card != null) list = list.filter(d => d.c.includes(card) || pairsOf(d.a).some(p => p[0] === card));
    const km = kqmMeta();
    const shown = list.slice(0, CHUNK + kbState.more);
    return `${filtChip}
      <div class="kb-note-line">KQM 策展牌组：${km ? `快照 ${esc(km.at)}` : ""}，最后更新停留在 4.0（2024-03）。只作「经典参考」看思路，不代表当前环境；牌组文字为英文原文。</div>
      ${shown.length ? `<div class="kb-decklist">${shown.map((d, i) => kqmRowHtml(d, i)).join("")}</div>` : `<div class="empty-hint slim">没有匹配的牌组</div>`}
      ${list.length > shown.length ? `<button class="kb-more" data-kbmore="1">再显示 ${Math.min(CHUNK, list.length - shown.length)} 套</button>` : ""}`;
  }
  let list = squareDecks();
  if (card != null && !trio) list = decksUsing([card]);
  if (trio) list = decksUsing(trio, true).filter(d => card == null || d.c.includes(card) || pairsOf(d.a).some(p => p[0] === card));
  if (q) list = list.filter(d => (d.t || "").toLowerCase().includes(q) || (d.u || "").toLowerCase().includes(q));
  if (kbState.deckSort === "like") list = list.slice().sort((a, b) => b.l - a.l);
  else if (kbState.deckSort === "new") list = list.slice().sort((a, b) => b.d - a.d);
  const m = squareMeta();
  const shown = list.slice(0, CHUNK + kbState.more);
  const pop = card != null && !trio && !q ? popularityOf(card) : null;
  return `${filtChip}
    <div class="kb-note-line">${m ? `官方卡牌广场快照 ${esc(m.at)} · ${m.n} 套` : "没有卡牌广场样本"}。样本热度，非胜率——只反映出现频率，不含对局结果；牌组版权归原作者。</div>
    ${pop ? `<div class="kb-statline"><span>${esc(nameOfId(card))}：<b>${pop.decks}</b> 套带它（${pop.pct}%）</span></div>` : ""}
    ${card == null && !q ? triosHtml() : ""}
    <div class="kb-statline"><span>符合条件 <b>${list.length}</b> 套</span></div>
    ${shown.length ? `<div class="kb-decklist">${shown.map((d, i) => deckRowHtml(d, i)).join("")}</div>` : `<div class="empty-hint slim">没有匹配的牌组</div>`}
    ${list.length > shown.length ? `<button class="kb-more" data-kbmore="1">再显示 ${Math.min(CHUNK, list.length - shown.length)} 套（还有 ${list.length - shown.length} 套）</button>` : ""}`;
}
function decksCtlHtml(): string {
  const m = squareMeta();
  return `<div class="kb-ctl">
    ${chip(kbState.src === "square", `卡牌广场${m ? count(m.n) : ""}`, `data-kbsrc="square"`, "官方卡牌广场的推荐序快照")}
    ${chip(kbState.src === "kqm", `经典参考${count(kqmDecks().length)}`, `data-kbsrc="kqm"`, "KQM 策展牌组（2024-03，版本 4.0）")}
    <input class="kb-input" id="kbDeckQ" placeholder="按标题 / 作者筛选…" value="${esc(kbState.deckQ)}" spellcheck="false" autocomplete="off">
    ${kbState.src === "square" ? `<select class="bg-sel" data-kbdecksSort="1" title="排序方式">
      <option value="rec"${kbState.deckSort === "rec" ? " selected" : ""}>推荐序（快照）</option>
      <option value="like"${kbState.deckSort === "like" ? " selected" : ""}>按点赞</option>
      <option value="new"${kbState.deckSort === "new" ? " selected" : ""}>按发布时间</option></select>` : ""}
  </div>`;
}

/* ============================================================
   环境情报
   ============================================================ */
const KIND_ORDER: NewsItem["kind"][] = ["hotmode", "patch", "event", "guide"];
function newsRowHtml(n: NewsItem): string {
  return `<div class="kb-news${n.official ? " official" : ""}">
    <div class="kb-newsmain"><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(n.title)}</a>
      <small>${esc(n.forum)}${n.official ? " · 官方" : ""} · ${fmtNewsDate(n.at)}${n.views ? ` · 浏览 ${n.views}` : ""}${n.likes ? ` · 赞 ${n.likes}` : ""}</small>
      ${n.summary ? `<p>${esc(n.summary.slice(0, 160))}${n.summary.length > 160 ? "…" : ""}</p>` : ""}</div>
    ${outLink(n.url, "原帖")}</div>`;
}
function hotCardHtml(n: NewsItem): string {
  const st = hotStatus(n);
  return `<div class="kb-hot ${st}">
    <div class="kb-hothead"><span class="kb-hotst">${HOT_STATUS_ZH[st]}</span><b>${esc(n.title.replace(/^「七圣召唤」/, ""))}</b></div>
    <div class="kb-hotsched">◷ ${esc((n.start || "").slice(0, 16))} ~ ${esc((n.end || "").slice(0, 16))}</div>
    ${n.rules?.length ? `<ul class="kb-hotrules">${n.rules.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
    <div class="kb-hotfoot">${n.summary ? `<span>${esc(n.summary.replace(/〓[^〓]*〓/g, " ").trim().slice(0, 90))}…</span>` : ""}${outLink(n.url, "规则全文")}</div>
  </div>`;
}
function metaResultsHtml(): string {
  const k = kbState.metaKind;
  const hot = hotModes();
  /* 进行中的排最前，其次未开始，再是已结束（新的在前） */
  const rank = { live: 0, upcoming: 1, ended: 2 } as Record<string, number>;
  const hotSorted = hot.slice().sort((a, b) => rank[hotStatus(a)] - rank[hotStatus(b)] || b.at - a.at);
  const live = hot.filter(n => hotStatus(n) === "live").length;
  const list = newsItems(k || undefined).slice().sort((a, b) => b.at - a.at);
  const shown = list.slice(0, 30 + kbState.more);
  const hotBlock = (!k || k === "hotmode") && hotSorted.length
    ? `<div class="sk-sec">热斗模式档期 <small>${hotSorted.length} 期${live ? ` · ${live} 期进行中` : ""}</small></div><div class="kb-hotlist">${hotSorted.slice(0, 3 + kbState.more).map(hotCardHtml).join("")}</div>
       ${hotSorted.length > 3 + kbState.more ? `<button class="kb-more" data-kbmore="1">更早的档期（还有 ${hotSorted.length - 3 - kbState.more} 期）</button>` : ""}`
    : "";
  return `${hotBlock}
    ${k !== "hotmode" || !hotSorted.length ? `<div class="sk-sec">公告与攻略 <small>${list.length} 条</small></div>
      <div class="kb-newslist">${shown.map(newsRowHtml).join("")}</div>
      ${list.length > shown.length ? `<button class="kb-more" data-kbmore="1">再显示 ${Math.min(30, list.length - shown.length)} 条</button>` : ""}` : ""}
    <div class="kb-note-line">米游社站内快照：只存标题 / 摘要 / 链接，正文请看原帖；档期时间为北京时间。</div>`;
}

/* ============================================================
   收藏进度
   ============================================================ */
interface LedgerRow { id: number; name: string; kind: string; text: string; total: number; deckNames: string[] }

/** 缺卡总账：跨全部牌组汇总「我的拥有」缺口，而不是只看当前牌组医生。
 *  同一张卡在 N 套牌里缺，只出现一行；数量是各套缺口之和。
 *  按 decks / owned 版本记忆：切到收藏页或刷新拥有后不重复分析全部牌组。 */
function missingLedger(): LedgerRow[] {
  if (!owned.size) return [];
  return memoPersonal("kb.missingLedger", ["decks", "owned"], () => {
    const map = new Map<number, LedgerRow>();
    for (const d of decks) {
      let ana;
      try {
        ana = deckAnalysis({ chars: [...d.chars], cards: new Map(d.cards) } as Draft, "");
      } catch (e) {
        /* 备份恢复等路径可能带来畸形牌组：跳过这一套，不让收藏页整块崩掉 */
        continue;
      }
      for (const m of ana.missing) {
        const cur: LedgerRow = map.get(m.id) || { id: m.id, name: m.name, kind: m.kind || "其他", text: m.text || "", total: 0, deckNames: [] };
        cur.total += m.count;
        if (!cur.deckNames.includes(d.name)) cur.deckNames.push(d.name);
        map.set(m.id, cur);
      }
    }
    return [...map.values()].sort((a, b) => b.deckNames.length - a.deckNames.length || b.total - a.total || a.name.localeCompare(b.name, "zh"));
  });
}

function ledgerHtml(): string {
  const rows = missingLedger();
  const deckCount = decks.filter(d => d.chars.length || d.cards.length).length;
  const head = `<div class="sk-sec">缺卡总账 <small>${deckCount} 套牌 · ${rows.length} 种缺卡</small></div>`;
  if (!owned.size) {
    return `${head}<div class="dnote">先在上方或卡牌详情里标记「拥有」，这里会跨全部牌组合并还缺哪些牌、各缺几套——不用逐套打开医生。</div>`;
  }
  if (!rows.length) return `${head}<div class="ana-ok">按「我的拥有」标记：全部牌组的牌都已拥有。</div>`;
  const rowHtml = (r: LedgerRow) => `<div class="kb-ledger-row">
      <button class="kb-ledger-name" data-vgoto="${r.id}" title="查看获取方式与详情">${esc(r.name)}</button>
      <span class="kb-ledger-kind">${esc(r.kind)}</span>
      <span class="kb-ledger-meta" title="${esc(r.deckNames.join(" / "))}">缺于 ${r.deckNames.length} 套 · ${r.total} 张</span>
      <button class="kb-ledger-own" data-kbown="${r.id}" title="标记为已拥有">标记拥有</button>
    </div>`;
  /* 多牌组时可能有几十种缺卡：首屏先给 12 种，其余折叠，避免总账本身变成一面墙。 */
  const shown = rows.slice(0, 12), rest = rows.slice(12);
  const restBlock = rest.length
    ? `<details class="kb-ledger-all"><summary>展开其余 ${rest.length} 种缺卡</summary><div class="kb-ledger">${rest.map(rowHtml).join("")}</div></details>`
    : "";
  return `${head}<div class="kb-ledger">${shown.map(rowHtml).join("")}</div>${restBlock}
    <div class="kb-ledger-actions"><button class="lbtn primary" data-kbownall="1">全部标记拥有（${rows.length} 种）</button><button class="lbtn" data-kbcopymiss="1">复制缺卡清单</button></div>`;
}

function collResultsHtml(): string {
  /* 拥有进度按获取方式拆：直接告诉玩家「还差哪一类没拿齐」 */
  const groups = new Map<string, { total: number; own: number }>();
  let total = 0, own = 0;
  for (const x of pool) {
    if (x.share == null || x.enemy) continue;
    total++;
    const k = x.obtainKind || "其他";
    const g = groups.get(k) || groups.set(k, { total: 0, own: 0 }).get(k)!;
    g.total++;
    if (isOwned(x.id)) { g.own++; own++; }
  }
  const pct = total ? own / total * 100 : 0;
  const rows = [...groups.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, g]) => `<div class="kb-progrow">
      <span class="kb-proname">${esc(k)}</span>${bar(g.total ? g.own / g.total * 100 : 0)}
      <span class="kb-pronum"><b>${g.own}</b> / ${g.total}${g.own < g.total ? `<i>缺 ${g.total - g.own}</i>` : `<i class="done">齐</i>`}</span>
    </div>`).join("");
  const ownedBlock = `<div class="sk-sec">我的拥有 <small>${owned.size ? `已标记 ${owned.size} 张` : "还没标记过"}</small></div>
    <div class="kb-proghead"><div><b>${own}</b> / ${total} <small>可构筑的牌</small></div>${bar(pct)}<span class="kb-progpct">${pct.toFixed(1)}%</span></div>
    ${owned.size ? `<div class="kb-proglist">${rows}</div>` : `<div class="dnote">在卡牌详情页点「拥有」标记游戏里已拿到的牌；卡库的「拥有」开关只看你有的牌，牌组医生会按获取方式列出缺卡。</div>`}
    ${owned.size ? `<button class="lbtn" data-kbownclear="1" title="清除全部「已拥有」标记">清空拥有标记</button>` : ""}`;
  const backs = dsCardBacks(), boxes = dsCardBoxes(), rewards = dsLevelRewards();
  const grp = (title: string, open: boolean, body: string, n: number) =>
    `<details class="kb-coll"${open ? " open" : ""}><summary>${title} <small>${n}</small></summary>${body}</details>`;
  return `${ownedBlock}
    ${ledgerHtml()}
    ${grp("卡背", false, `<div class="kb-collgrid">${backs.map(b => `<div class="kb-collcard"><b>${esc(b.name)}</b>${b.rarity ? `<span class="kb-rarity">${"★".repeat(Math.min(5, b.rarity))}</span>` : ""}<p>${esc(b.description || "")}</p><small>${esc(b.source || "")}</small></div>`).join("")}</div>`, backs.length)}
    ${grp("牌盒", false, `<div class="kb-collgrid">${boxes.map(b => `<div class="kb-collcard"><b>${esc(b.name)}</b><p>${esc(b.description || "")}</p><small>${esc(b.source || "")}</small></div>`).join("")}</div>`, boxes.length)}
    ${grp("牌手等级奖励", false, `<div class="kb-lvlist">${rewards.slice().sort((a, b) => a.id - b.id).map(r => `<div class="kb-lv"><b>Lv.${esc(String(r.id))}</b><small>经验 ${r.exp}</small><p>${esc((r.unlock || "").replace(/\n/g, " · "))}</p><div class="kb-lvrew">${(r.rewards || []).map(x => `<span class="tagpill">${esc(x.name)} ×${x.count}</span>`).join("")}</div></div>`).join("")}</div>`, rewards.length)}
    <div class="kb-note-line">卡背 / 牌盒 / 等级奖励来自 genshin-db（MIT）快照；「拥有」标记只存本机，随备份导出。</div>`;
}

/* ============================================================
   魔物牌
   ============================================================ */
function enemyResultsHtml(): string {
  const q = kbState.enemyQ.trim().toLowerCase();
  const list = pool.filter(x => x.enemy && (!kbState.enemyEl || x.element === kbState.enemyEl)
    && (!q || x.name.toLowerCase().includes(q) || (x.descAll || "").includes(q)));
  const shown = list.slice(0, 40 + kbState.more);
  return `<div class="kb-statline"><span><b>${list.length}</b> 张魔物牌</span></div>
    ${shown.length ? `<div class="card-grid">${shown.map(x => browseTile(x, false)).join("")}</div>` : `<div class="empty-hint slim">没有匹配的魔物</div>`}
    ${list.length > shown.length ? `<button class="kb-more" data-kbmore="1">再显示 ${Math.min(40, list.length - shown.length)} 张</button>` : ""}
    <div class="kb-note-line">魔物牌是酒馆挑战 / 邀约对局里的对手角色，不可加入牌组；数值与技能来自 genshin-db，头像来自官方观测枢（需联网）。</div>`;
}

/* ============================================================
   对局记录
   ============================================================ */
function charSelect(id: string, val: number): string {
  const byEl = new Map<string, GcgRecord[]>();
  for (const c of charRecords()) {
    if (c.share == null || c.flags.enemy) continue;
    const k = c.stats.element || "其他";
    (byEl.get(k) || byEl.set(k, []).get(k)!).push(c);
  }
  const opts = [...byEl.entries()].map(([el, list]) => `<optgroup label="${esc(ELE_ZH[el] || el)}">${list.map(c => `<option value="${keyIdOf(c.key)}"${keyIdOf(c.key) === val ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup>`).join("");
  return `<select class="bg-sel kb-sel" id="${id}"><option value="">（未选）</option>${opts}</select>`;
}
function matchFormHtml(): string {
  const deckId = kbState.matchDeckId ?? (activeDeckId as number | null);
  const cur = decks.find(d => d.id === deckId) || null;
  const oppDefault = state.current && state.current.charIds.length === 3 && !(cur && cur.chars.join() === state.current.charIds.join())
    ? state.current.charIds : kbState.matchOpp;
  return `<form class="kb-matchform" id="kbMatchForm" autocomplete="off">
    <div class="kb-mrow"><label>我方牌组</label>
      <select class="bg-sel kb-sel" id="kbmDeck">${decks.map(d => `<option value="${d.id}"${d.id === deckId ? " selected" : ""}>${esc(d.name)}（${d.chars.map(id => esc(nameOfId(id))).join(" / ")}）</option>`).join("")}</select></div>
    <div class="kb-mrow"><label>对手角色</label>${charSelect("kbmOpp0", oppDefault ? oppDefault[0] : 0)}${charSelect("kbmOpp1", oppDefault ? oppDefault[1] : 0)}${charSelect("kbmOpp2", oppDefault ? oppDefault[2] : 0)}</div>
    <div class="kb-mrow"><label>先后手</label>
      <span class="kb-seg" role="radiogroup" aria-label="先后手"><button type="button" class="on" data-kbseg="first:1" aria-pressed="true">先手</button><button type="button" data-kbseg="first:0" aria-pressed="false">后手</button></span>
      <label class="kb-mlab2">结果</label>
      <span class="kb-seg win" role="radiogroup" aria-label="结果"><button type="button" class="on" data-kbseg="win:1" aria-pressed="true">胜</button><button type="button" data-kbseg="win:0" aria-pressed="false">负</button></span></div>
    <div class="kb-mrow"><label>备注</label><input class="kb-input" id="kbmNote" maxlength="120" placeholder="可选：对局思路 / 关键回合…"><button class="primary" type="submit">记一局</button></div>
    <div class="dnote">${cur ? `记为：${avatars(cur.chars)} 对 ${oppDefault ? avatars(oppDefault) : "（请选择对手角色）"}` : "我方角色取自所选牌组；对手可只填已知的。"}</div>
  </form>`;
}
/** 读取表单并落库（submit 与测试共用入口）；返回是否成功。 */
export function submitMatchForm(): boolean {
  const val = (id: string): string => { const el = $<HTMLInputElement | HTMLSelectElement>(id); return el && el.value != null ? String(el.value) : ""; };
  const deck = decks.find(d => d.id === Number(val("kbmDeck"))) || null;
  const mine = deck ? deck.chars.slice(0, 3) : [];
  const opp = [val("kbmOpp0"), val("kbmOpp1"), val("kbmOpp2")].map(Number).filter(n => n > 0);
  const seg = (key: string): boolean => {
    const on = Array.from(document.querySelectorAll(`[data-kbseg^="${key}:"]`)).find(el => (el as HTMLElement).classList.contains("on")) as HTMLElement | undefined;
    return on ? on.dataset.kbseg === key + ":1" : key === "win";
  };
  const m = addMatch({ deckId: deck ? deck.id : null, chars: mine, opp, first: seg("first"), win: seg("win"), note: val("kbmNote") });
  if (!m) { toast("我方牌组里没有角色：先在牌组管理里凑齐角色", true); return false; }
  kbState.matchDeckId = deck ? deck.id : null;
  renderKbView();
  recordUndo("已记录一局", "记录对局", () => { removeMatch(m.at); renderKbResults(); });
  return true;
}
const winCell = (s: WinSplit): string => `<div class="kb-wincell"><b>${s.rate}%</b><small>${s.wins} 胜 ${s.n - s.wins} 负 · ${s.n} 局</small></div>`;
/* 回放 / 沙盘入口：对局记录为空时也要出现——正是没数据的人最需要先去看回放 */
function matchExtHtml(): string {
  return `<div class="kb-ext">
      <div class="sk-sec">回放与陪练 <small>外部工具</small></div>
      <div class="kb-note-line">记录只是数字；想复盘每一步，可以把模拟器导出的 <code>gameLog.json</code> 拖进回放页逐步查看生命 / 骰子 / 手牌变化。沙盘与对战平台是第三方服务，打开即离开本站。</div>
      <div class="kb-extlinks">
        <a class="lbtn" href="replay.html" target="_blank" rel="noopener">打开对局回放页 ↗</a>
        ${outLink("https://standalone.piovium.org/", "沙盘 / AI 陪练", "piovium 单机模拟器：本地对局与 AI 练习")}
        ${outLink("https://play.piovium.org/", "对战平台", "piovium 对战平台（公开测试）")}
      </div>
      <div class="dnote">回放页是独立的静态页（不在单文件版内）；它只读日志、不联网、不上传文件。</div>
    </div>`;
}
function matchResultsHtml(): string {
  if (!matches.length) return `<div class="empty-hint slim">还没有对局记录。<br><small>打完一局花十秒记下来，积累十几局之后这里的数字才有参考价值。</small></div>${matchExtHtml()}`;
  const filtered = matches.filter(m =>
    (kbState.matchFilterDeck == null || m.deckId === kbState.matchFilterDeck)
    && (!kbState.matchFilterWin || (kbState.matchFilterWin === "win" ? m.win : !m.win))
    && (!kbState.matchFilterFirst || (kbState.matchFilterFirst === "first" ? m.first : !m.first)));
  const st = matchStats(filtered);
  const filterBar = `<div class="kb-mfilter">
    <select class="kb-input" data-kbmfdeck title="按我的牌组筛选">
      <option value="">全部牌组</option>
      ${decks.map(d => `<option value="${d.id}"${kbState.matchFilterDeck === d.id ? " selected" : ""}>${esc(d.name)}</option>`).join("")}
    </select>
    <span class="kb-mfseg">${(["", "win", "lose"] as const).map(k => `<button class="${kbState.matchFilterWin === k ? "on" : ""}" data-kbmfwin="${k}">${k === "" ? "全部" : k === "win" ? "胜" : "负"}</button>`).join("")}</span>
    <span class="kb-mfseg">${(["", "first", "second"] as const).map(k => `<button class="${kbState.matchFilterFirst === k ? "on" : ""}" data-kbmffirst="${k}">${k === "" ? "先后手" : k === "first" ? "先手" : "后手"}</button>`).join("")}</span>
    <small>${filtered.length} / ${matches.length} 局</small>
  </div>`;
  if (!filtered.length) return `${filterBar}<div class="empty-hint slim">没有符合筛选的对局。</div>${matchExtHtml()}`;
  const table = (title: string, rows: Array<{ name: string; n: number; wins: number }>) => !rows.length ? "" :
    `<div class="kb-mtable"><div class="sk-sec">${title}</div>${rows.slice(0, 10).map(r => {
      const rate = Math.round(r.wins / r.n * 1000) / 10;
      return `<div class="kb-mtrow"><span class="kb-mtname">${esc(r.name)}</span>${bar(r.wins / r.n * 100)}<span class="kb-mtnum">${rate}% <small>(${r.wins}/${r.n})</small></span></div>`;
    }).join("")}</div>`;
  const deckRows = st.byDeck.map(x => ({
    name: decks.find(d => d.id === x.deckId)?.name || "临时导入 / 已删除牌组",
    n: x.n, wins: x.wins,
  }));
  return `${filterBar}<div class="kb-winrow">${winCell(st)}${winCell(st.first)}${winCell(st.second)}</div>
    <div class="kb-note-line">总战绩 / 先手 / 后手。样本量小于 10 局时胜率波动很大，别当结论用。</div>
    <div class="kb-mtwocol">${table("按我的牌组", deckRows)}${table("按对手角色", st.vsChar)}${table("按我方角色", st.withChar)}</div>
    <div class="sk-sec">对局列表 <small>${st.n}</small></div>
    <div class="kb-mlist">${filtered.slice(0, 50 + kbState.more).map(m => `<div class="kb-mrec${m.win ? " win" : " lose"}">
        <span class="kb-mrl">${m.win ? "胜" : "负"}</span>
        <span class="kb-mrav">${avatars(m.chars)}<i>vs</i>${m.opp.length ? avatars(m.opp) : "<em>对手未记</em>"}</span>
        <span class="kb-mrmeta"><small>${fmtMatchTime(m.at)} · ${m.first ? "先手" : "后手"}${m.deckId != null && decks.find(d => d.id === m.deckId) ? " · " + esc((decks.find(d => d.id === m.deckId) as { name: string }).name) : ""}</small>${m.note ? `<span>${esc(m.note)}</span>` : ""}</span>
        <button class="dp-rm" data-kbmdel="${m.at}" title="删除这条记录">${ICON_X}</button></div>`).join("")}</div>
    ${filtered.length > 50 + kbState.more ? `<button class="kb-more" data-kbmore="1">再显示更多</button>` : ""}
    <button class="lbtn kb-danger" data-kbmclear="1" title="删除全部对局记录（不可恢复）">清空对局记录</button>
    ${matchExtHtml()}`;
}

/* ============================================================
   牌组总览
   ============================================================ */
function mineResultsHtml(): string {
  if (!decks.length) return `<div class="empty-hint slim">还没有牌组。去「卡库浏览」加几张牌，或在牌组工具里新建。</div>`;
  const rows = decks.map(d => {
    let ana: ReturnType<typeof deckAnalysis> | null = null;
    try { ana = deckAnalysis({ chars: [...d.chars], cards: new Map(d.cards) } as Draft, ""); } catch (e) {}
    const total = d.cards.reduce((a, [, n]) => a + n, 0);
    const ms = matchStats(matches.filter(m => m.deckId === d.id));
    const near = nearestDecks(d.chars, d.cards.map(([id]) => id), 1)[0];
    const issues = ana ? ana.issues.filter(i => i.level !== "info").length : 0;
    const errs = ana ? ana.issues.filter(i => i.level === "err").length : 0;
    const missing = ana && owned.size ? ana.missing.length : 0;
    return `<div class="kb-minedeck${activeDeckId === d.id ? " active" : ""}">
      <div class="kb-mine-top"><b>${esc(d.name)}</b>${activeDeckId === d.id ? `<span class="kb-mine-now">当前</span>` : ""}
        <span class="kb-mine-chars">${avatars(d.chars)}<small>${d.chars.length} 角色 · ${total} 张</small></span></div>
      <div class="kb-mine-stats">
        <span class="${errs ? "warn" : ""}">医生：${ana ? (errs ? `错误 ${errs} · ` : "") + (issues ? `提示 ${issues}` : "无问题") : "无法分析"}</span>
        <span>${owned.size ? `缺卡 ${missing} 种` : "未标记拥有"}</span>
        <span>${ms.n ? `战绩 ${ms.wins}/${ms.n}` : "暂无对局"}</span>
        ${near ? `<span title="社区参照：角色 40% + 行动牌 60% 重合度">参照 ${esc(near.deck.t || "样本")} ${Math.round(near.score * 100)}%</span>` : ""}
      </div>
      <div class="kb-mine-acts">
        <button class="lbtn primary" data-mineopen="${d.id}">打开卡面</button>
        <button class="lbtn" data-minedit="${d.id}">编辑牌组</button>
      </div>
    </div>`;
  }).join("");
  return `<div class="kb-statline"><span><b>${decks.length}</b> 套牌组</span><span>医生问题 / 缺卡 / 战绩 / 社区参照集中在这里，打开后再进入具体牌组</span></div>
    <div class="kb-minelist">${rows}</div>`;
}

/* ============================================================
   beta 前瞻
   ============================================================ */
function betaResultsHtml(): string {
  const bv = betaVersion();
  if (!bv) return `<div class="empty-hint slim">没有 beta 数据</div>`;
  const on = betaEnabled();
  const add = betaAdded(), chg = betaChanged();
  if (!on) return `<div class="dnote">测试服新增 ${add.length} 条、已有卡改动 ${chg.length} 条。beta 内容可能变动或不上线，默认不展示；开启后也只显示摘要，不参与构筑、分享码与导出。</div>
    <button class="lbtn" data-kbbeta="1" aria-pressed="false">开启前瞻</button>`;
  return `<div class="dnote">测试服数据，可能变动或不上线；不参与构筑、分享码与导出。 <button class="lbtn" data-kbbeta="1" aria-pressed="true">关闭前瞻</button></div>
    <div class="sk-sec">新增 <small>${add.length}</small></div>
    <div class="kb-betalist">${add.map(x => `<div class="kb-betaitem"><b>${esc(x.name)}</b><span>${esc(x.typeZh || "")}${x.sinceVersion ? " · " + esc(x.sinceVersion) : ""}${x.element ? " · " + esc(ELE_ZH[x.element] || x.element) : ""}${x.hp ? " · 生命 " + x.hp : ""}</span>${x.effect ? `<p>${esc(x.effect.slice(0, 200))}</p>` : ""}${x.story ? `<small>${esc(x.story)}</small>` : ""}</div>`).join("")}</div>
    ${chg.length ? `<div class="sk-sec">已有卡改动 <small>${chg.length}</small></div><div class="kb-chlist">${chg.map(x => `<div class="kb-chrow"><button class="kb-chname" data-goto="${Number(x.id)}" title="查看当前版本">${esc(x.name)}</button><span class="kb-chpills">${Object.keys(x.fields || {}).map(f => `<span class="tagpill${f === "description" ? " txt" : ""}">${esc(FIELD_ZH[f] || f)}</span>`).join("")}</span></div>`).join("")}</div>` : ""}`;
}

/* ---------- 结果区 / 整页 ---------- */
function resultsHtml(): string {
  switch (kbState.sec) {
    case "ver": return verResultsHtml();
    case "mech": return mechResultsHtml();
    case "rules": return rulesResultsHtml();
    case "decks": return decksResultsHtml();
    case "meta": return metaResultsHtml();
    case "coll": return collResultsHtml();
    case "enemy": return enemyResultsHtml();
    case "match": return matchResultsHtml();
    case "mine": return mineResultsHtml();
    case "beta": return betaResultsHtml();
    default: return "";
  }
}
function ctlHtml(): string {
  switch (kbState.sec) {
    case "ver": return verCtlHtml();
    case "rules": {
      const chs = dsRules();
      return `<div class="kb-ctl"><input class="kb-input" id="kbRulesQ" placeholder="搜规则：关键词 / 条目名…" value="${esc(kbState.rulesQ)}" spellcheck="false" autocomplete="off">
        ${chip(kbState.rulesCh === 0, `全部章节${count(chs.reduce((a, r) => a + r.rules.length, 0))}`, 'data-kbrules="0"')}
        ${chs.map(r => chip(kbState.rulesCh === r.id, esc(r.name), `data-kbrules="${r.id}"`)).join("")}</div>`;
    }
    case "decks": return decksCtlHtml();
    case "meta": {
      const nOf = (k: NewsItem["kind"]) => newsItems(k).length;
      return `<div class="kb-ctl">${chip(!kbState.metaKind, `全部${count(newsItems().length)}`, 'data-kbmeta=""')}
        ${KIND_ORDER.map(k => chip(kbState.metaKind === k, NEWS_KIND_ZH[k] + count(nOf(k)), `data-kbmeta="${k}"`)).join("")}</div>`;
    }
    case "enemy": {
      const els = ["CRYO", "HYDRO", "PYRO", "ELECTRO", "ANEMO", "GEO", "DENDRO"].filter(e => pool.some(x => x.enemy && x.element === e));
      return `<div class="kb-ctl"><input class="kb-input" id="kbEnemyQ" placeholder="搜魔物：名字 / 技能关键词…" value="${esc(kbState.enemyQ)}" spellcheck="false" autocomplete="off">
        ${chip(!kbState.enemyEl, "全部元素", 'data-kbenemy=""')}${els.map(e => chip(kbState.enemyEl === e, ELE_ZH[e], `data-kbenemy="${e}"`)).join("")}</div>`;
    }
    case "match": return matchFormHtml();
    default: return "";
  }
}
/** 只重绘结果区（输入类控件改状态时用：整页重建会让输入框失焦）。 */
export function renderKbResults(): void {
  const box = $("kbResults");
  if (box) box.innerHTML = resultsHtml();
}
/** 资料库整页：分区 chips + 当前分区的控件 + 结果区。 */
export function renderKbView(): void {
  const s = secOf(kbState.sec);
  $("view-kb").innerHTML = `<div class="kb-view">
    <div class="kb-head"><h2 class="cmp-title">资料库</h2><small>${esc(s.hint)}</small></div>
    <div class="kb-secs" role="tablist">${KB_SECTIONS.map(x => `<button class="fchip kb-sec${x.id === s.id ? " on" : ""}" role="tab" aria-selected="${x.id === s.id}" data-kbsec="${x.id}">${x.label}</button>`).join("")}</div>
    ${ctlHtml()}
    <div id="kbResults">${resultsHtml()}</div>
  </div>`;
}

/* ---------- 交互（事件委托；视图是 innerHTML 重建的） ---------- */
$("view-kb").addEventListener("input", ev => {
  const t = ev.target as HTMLElement;
  if (t.id === "kbRulesQ") kbState.rulesQ = (t as HTMLInputElement).value;
  else if (t.id === "kbEnemyQ") kbState.enemyQ = (t as HTMLInputElement).value;
  else if (t.id === "kbDeckQ") { kbState.deckQ = (t as HTMLInputElement).value; kbState.openDeck = -1; }
  else return;
  kbState.more = 0;
  renderKbResults();
});
$("view-kb").addEventListener("change", ev => {
  const t = ev.target as HTMLElement;
  if (t.id === "kbmDeck") {
    kbState.matchDeckId = Number((t as HTMLSelectElement).value);
    /* 只更新预览行，不整块重建表单：否则用户刚填的备注与焦点会被清掉 */
    const cur = decks.find(d => d.id === kbState.matchDeckId);
    const oppSel = ["kbmOpp0", "kbmOpp1", "kbmOpp2"].map(id => {
      const el = $<HTMLSelectElement>(id);
      return el ? Number(el.value) || 0 : 0;
    }).filter(n => n > 0);
    const note = $("kbMatchForm")?.querySelector?.(".dnote");
    if (note) note.innerHTML = cur
      ? `记为：${avatars(cur.chars)} 对 ${oppSel.length ? avatars(oppSel) : "（请选择对手角色）"}`
      : "我方角色取自所选牌组；对手可只填已知的。";
    return;
  }
  if (t.id === "kbmOpp0" || t.id === "kbmOpp1" || t.id === "kbmOpp2") {
    const val = (id: string) => { const el = $<HTMLSelectElement>(id); return el ? Number(el.value) || 0 : 0; };
    kbState.matchOpp = [val("kbmOpp0"), val("kbmOpp1"), val("kbmOpp2")].filter(n => n > 0);
    const cur = decks.find(d => d.id === kbState.matchDeckId);
    const note = $("kbMatchForm")?.querySelector?.(".dnote");
    if (note && cur) note.innerHTML = `记为：${avatars(cur.chars)} 对 ${kbState.matchOpp.length ? avatars(kbState.matchOpp) : "（未选对手）"}`;
    return;
  }
  const ver = t.closest("[data-kbver]") as HTMLSelectElement | null;
  if (ver && ver.tagName === "SELECT") { kbState.ver = ver.value; kbState.more = 0; renderKbView(); syncKbHash(); return; }
  if (t.closest("[data-kbdecksSort]")) { kbState.deckSort = (t as HTMLSelectElement).value as typeof kbState.deckSort; kbState.more = 0; kbState.openDeck = -1; renderKbResults(); }
});
$("view-kb").addEventListener("submit", ev => {
  ev.preventDefault();
  submitMatchForm();
});
/* 对局筛选：只重绘结果区，不重建表单（否则输入框失焦） */
$("view-kb").addEventListener("change", ev => {
  const sel = (ev.target as HTMLElement).closest("[data-kbmfdeck]") as HTMLSelectElement | null;
  if (!sel) return;
  kbState.matchFilterDeck = sel.value ? Number(sel.value) : null;
  kbState.more = 0;
  renderKbResults();
});
$("view-kb").addEventListener("click", ev => {
  const win = (ev.target as HTMLElement).closest("[data-kbmfwin]") as HTMLElement | null;
  if (win) {
    kbState.matchFilterWin = (win.dataset.kbmfwin || "") as typeof kbState.matchFilterWin;
    kbState.more = 0; renderKbResults(); return;
  }
  const first = (ev.target as HTMLElement).closest("[data-kbmffirst]") as HTMLElement | null;
  if (first) {
    kbState.matchFilterFirst = (first.dataset.kbmffirst || "") as typeof kbState.matchFilterFirst;
    kbState.more = 0; renderKbResults(); return;
  }
});
/* 载入 / 复制按「当前筛选后的序号」找牌组：与列表渲染用的是同一份排序结果 */
function currentDeckList(): Array<{ c: number[]; a: number[]; name: string }> {
  if (kbState.src === "kqm") return kqmDecks().filter(d => kbState.card == null || d.c.includes(kbState.card) || pairsOf(d.a).some(p => p[0] === kbState.card))
    .map(d => ({ c: d.c, a: d.a, name: d.name }));
  let list = squareDecks();
  if (kbState.card != null && !kbState.trio) list = decksUsing([kbState.card]);
  if (kbState.trio) list = decksUsing(kbState.trio, true).filter(d => kbState.card == null || d.c.includes(kbState.card) || pairsOf(d.a).some(p => p[0] === kbState.card));
  const q = kbState.deckQ.trim().toLowerCase();
  if (q) list = list.filter(d => (d.t || "").toLowerCase().includes(q) || (d.u || "").toLowerCase().includes(q));
  if (kbState.deckSort === "like") list = list.slice().sort((a, b) => b.l - a.l);
  else if (kbState.deckSort === "new") list = list.slice().sort((a, b) => b.d - a.d);
  return list.map(d => ({ c: d.c, a: d.a, name: d.t }));
}
$("view-kb").addEventListener("click", ev => {
  const el = ev.target as HTMLElement;
  const hit = (sel: string): HTMLElement | null => (el.closest ? el.closest(sel) as HTMLElement | null : null);
  const sec = hit("[data-kbsec]");
  if (sec) { kbState.sec = sec.dataset.kbsec || "ver"; kbState.more = 0; kbState.openDeck = -1; renderKbView(); syncKbHash(); $("view-kb")?.scrollIntoView?.({ block: "start" }); return; }
  const more = hit("[data-kbmore]");
  if (more) { kbState.more += CHUNK; renderKbResults(); return; }
  const verBtn = hit("[data-kbver]");
  if (verBtn && verBtn.tagName !== "SELECT") { kbState.ver = verBtn.dataset.kbver || ""; kbState.more = 0; renderKbView(); syncKbHash(); return; }
  const chBtn = hit("[data-kbrules]");
  if (chBtn) { kbState.rulesCh = Number(chBtn.dataset.kbrules) || 0; renderKbView(); return; }
  const srcBtn = hit("[data-kbsrc]");
  if (srcBtn) { kbState.src = srcBtn.dataset.kbsrc === "kqm" ? "kqm" : "square"; kbState.more = 0; kbState.openDeck = -1; renderKbView(); syncKbHash(); return; }
  const clr = hit("[data-kbclear]");
  if (clr) { if (clr.dataset.kbclear === "card") kbState.card = null; else kbState.trio = null; kbState.more = 0; renderKbView(); syncKbHash(); return; }
  const trio = hit("[data-kbtrio]");
  if (trio) { const key = trio.dataset.kbtrio || ""; kbState.trio = kbState.trio && kbState.trio.join(",") === key ? null : key.split(",").map(Number); kbState.more = 0; renderKbResults(); return; }
  const open = hit("[data-kbd]");
  if (open) { const i = Number(open.dataset.kbd); kbState.openDeck = kbState.openDeck === i ? -1 : i; renderKbResults(); return; }
  const metaBtn = hit("[data-kbmeta]");
  if (metaBtn) { kbState.metaKind = metaBtn.dataset.kbmeta as NewsItem["kind"]; kbState.more = 0; renderKbView(); syncKbHash(); return; }
  const enBtn = hit("[data-kbenemy]");
  if (enBtn) { kbState.enemyEl = enBtn.dataset.kbenemy || ""; kbState.more = 0; renderKbView(); return; }
  const seg = hit("[data-kbseg]");
  if (seg) {
    const [key] = String(seg.dataset.kbseg).split(":");
    /* 同一组分段按钮里只亮一个（先手/后手、胜/负各成一组，按 key 归组） */
    if (typeof document.querySelectorAll === "function") {
      document.querySelectorAll(`[data-kbseg^="${key}:"]`).forEach(b => { b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); });
    }
    seg.classList.add("on");
    seg.setAttribute("aria-pressed", "true");
    return;
  }
  const load = hit("[data-kbload]");
  if (load) {
    const i = Number(String(load.dataset.kbload).split(":")[1]);
    const d = currentDeckList()[i];
    if (!d) { toast("这套牌组对不上当前数据，无法载入", true); return; }
    const deck = importDeckAs(d.name || "导入牌组", d.c, pairsOf(d.a));
    if (deck) toast(`已载入为新牌组「${deck.name}」`);
    return;
  }
  const code = hit("[data-kbcode]");
  if (code) {
    const i = Number(String(code.dataset.kbcode).split(":")[1]);
    const d = currentDeckList()[i];
    const c2 = d ? deckCodeOf(d.c, d.a) : null;
    if (!c2) { toast("这套牌组里有不可构筑的牌，无法生成分享码", true); return; }
    copyText(c2).then(() => toast("分享码已复制"), () => toast("复制失败", true));
    return;
  }
  const oldBtn = hit("[data-kbold]");
  if (oldBtn) { showDetailAt(Number(oldBtn.dataset.kbold), undefined, oldBtn.dataset.kbv || ""); return; }
  const betaBtn = hit("[data-kbbeta]");
  if (betaBtn) { setBetaEnabled(!betaEnabled()); renderKbResults(); return; }
  const mineOpen = hit("[data-mineopen]");
  if (mineOpen) {
    setActiveDeckById(Number(mineOpen.dataset.mineopen));
    switchView("grid");
    return;
  }
  const mineEdit = hit("[data-minedit]");
  if (mineEdit) {
    setActiveDeckById(Number(mineEdit.dataset.minedit));
    openDraftPanel();
    return;
  }
  const ownClr = hit("[data-kbownclear]");
  if (ownClr) {
    const before = [...owned];
    clearOwned("kb");
    renderKbResults();
    if (before.length) recordUndo("已清空拥有标记", "清空拥有标记", () => { addOwned(before, "undo"); renderKbResults(); });
    return;
  }
  const ownOne = hit("[data-kbown]");
  if (ownOne) {
    const id = Number(ownOne.dataset.kbown);
    const n = addOwned([id], "kb");
    renderKbResults();
    if (n) recordUndo("已标记为拥有", "标记拥有", () => { removeOwned([id], "undo"); renderKbResults(); });
    else toast("这张牌已经标记过");
    return;
  }
  const ownAll = hit("[data-kbownall]");
  if (ownAll) {
    const ids = missingLedger().map(r => r.id).filter(id => !isOwned(id));
    const n = ids.length ? addOwned(ids, "kb") : 0;
    renderKbResults();
    if (n) recordUndo(`已标记 ${n} 种缺卡为拥有`, "批量标记拥有", () => { removeOwned(ids, "undo"); renderKbResults(); });
    else toast("没有可标记的缺卡");
    return;
  }
  const copyMiss = hit("[data-kbcopymiss]");
  if (copyMiss) {
    const rows = missingLedger();
    const text = ["缺卡总账（" + rows.length + " 种）", ...rows.map(r => `- ${r.name} ×${r.total} · ${r.kind} · 缺于 ${r.deckNames.length} 套`)].join("\n");
    copyText(text).then(() => toast("缺卡清单已复制"), () => toast("复制失败", true));
    return;
  }
  const mDel = hit("[data-kbmdel]");
  if (mDel) {
    const at = Number(mDel.dataset.kbmdel);
    const rec = matches.find(m => m.at === at);
    if (rec) {
      const copy = { ...rec, chars: [...rec.chars], opp: [...rec.opp] };
      removeMatch(at);
      renderKbResults();
      recordUndo("已删除该条对局记录", "删除对局记录", () => { restoreMatch(copy); renderKbResults(); });
    }
    return;
  }
  const mClr = hit("[data-kbmclear]");
  if (mClr) {
    const before = matches.map(m => ({ ...m, chars: [...m.chars], opp: [...m.opp] }));
    clearMatches();
    renderKbResults();
    if (before.length) recordUndo("已清空对局记录", "清空对局记录", () => { addMatches(before); renderKbResults(); });
    return;
  }
  /* 卡片网格（新增的牌 / 魔物牌）里的瓦片动作与卡库一致 */
  const add = hit("[data-add]");
  if (add) { ev.stopPropagation(); draftAdd(Number(add.dataset.add)); return; }
  const fav = hit("[data-fav]");
  if (fav) { const on = toggleFav(Number(fav.dataset.fav)); fav.classList.toggle("on", on); fav.setAttribute("aria-pressed", String(on)); return; }
  const tile = hit("[data-id]");
  if (tile) showDetail(Number(tile.dataset.id));
});
let kbClearArm = 0;
/* 详情页「看牌组 ↗」入口（document 级：按钮在弹层里） */
document.addEventListener("click", ev => {
  const b = (ev.target as HTMLElement).closest ? (ev.target as HTMLElement).closest("[data-kb]") as HTMLElement | null : null;
  if (!b) return;
  ev.stopPropagation();
  openKb(b.dataset.kb || "", { card: Number(b.dataset.kbcard) });
});

/* ---------- 路由接口（99-main 调用） ---------- */
let switchView: (name: string) => void = () => {};
/** 99-main 在模块求值后注入 switchView（两者互相引用，延迟绑定避免循环导入的求值期依赖）。 */
export function bindKbSwitch(fn: (name: string) => void): void { switchView = fn; }
export { KB_SECTIONS, kbState, kbHash, CHUNK, missingLedger };
