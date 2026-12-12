/* 70-search.ts —— 检索：卡牌、概念、技能的统一定位与建议。 */
import { BROWSE_DIMS, browseExtraPass, browseFilter, browseState, passFilter, renderBrowse, renderBrowseResults, syncBrowseHash, emptyBrowseFilters } from "./85-views";
import { $ } from "./core/dom";
import { pool } from "./45-pool";
import { recordOfId, nameCmp, isEnemyId } from "./data/records";
import { KIND_ZH, backlinks } from "./50-backlinks";
import { conceptTextOf, escapeRe, termEntries, termIndex } from "./40-concepts";
import { dataReady, ensureData } from "./20-data";

/* ---------- 卡牌检索（本地全量数据，无额外网络请求） ----------
   打分策略（分数越小越相关）：
     0   名称完全一致
     10  名称前缀          16  词首（按空格/标点切段）
     24  名称包含（按命中位置 +0~8）
     30  全拼完全          36  首字母完全
     38  全拼前缀          40  英文名完全
     44  首字母前缀（查询≥3 字母）
     46  英文名前缀        48  英文名词首（查询≥3 字母）
     52  全拼包含（查询≥3 字母，按位置 +0~4）
     56  英文名包含（查询≥4 字母，按位置 +0~4）
     64  英文名整串编辑距离 1（查询≥4 字母）
     66  全拼整串编辑距离 1
     68  中文近似写法（错一个字，如「芙宁那」→「芙宁娜」）
     70  模糊子序列（查询≥3 字符，间隔越大分越差）
     100 描述/释义命中（排在最后，且限量，避免长文淹没名称命中）
   短查询（2 字母）不做英文前缀/包含与子序列模糊——命中面过大只会制造噪音。
   同一分数内：角色 > 卡牌 > 概念；可构筑版本 > 历史变体；短名优先。
   范围开关（标题/拼音/描述）只决定哪些字段参与命中，不改变上述层级分数；
   检索语料始终是"当前牌库"（受牌库筛选约束），概念仅在筛选时按引用关系收敛。 */
const searchState: { q: string; results: SearchHit[]; filter: string } = { q: "", results: [], filter: "" };
/* 搜索范围：只决定关键词去哪些字段里找，与牌库筛选（缩小卡池）是两套独立状态 */
function loadSearchScope() {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEYS.searchScope) || "null");
    if (v && typeof v === "object") return { title: v.title !== false, pinyin: v.pinyin !== false, desc: v.desc !== false };
  } catch (e) {}
  return { title: true, pinyin: true, desc: true };
}
type SearchScope = { title: boolean; pinyin: boolean; desc: boolean };
const searchScope: SearchScope = loadSearchScope();
function saveSearchScope() { try { localStorage.setItem(STORAGE_KEYS.searchScope, JSON.stringify(searchScope)); } catch (e) {} }
const browseActive = () => BROWSE_DIMS.some(d => browseState[d] !== "");
/* 检索基于当前牌库：牌库筛选生效时只在该结果集内检索，避免"搜到了却被筛掉" */
function searchCorpus() { return browseActive() ? pool.filter(x => passFilter(x, browseState) && browseExtraPass(x)) : pool.filter(browseExtraPass); }
/* 概念不在牌库里：筛选生效时，只保留被当前牌库条目引用过的概念 */
function conceptInCorpus(name, corpusIds) {
  if (!corpusIds) return true;
  const refs = backlinks.get(name);
  if (!refs) return false;
  for (const id of refs) if (corpusIds.has(id)) return true;
  return false;
}
const CARD_LIKE_KINDS = new Set(["card", "char", "cardref", "charref"]);
/* 只有「不是牌面镜像」的非卡牌条目才算独立概念：
   · 纯卡牌/角色词条（补充库里的历史卡、带书名号的变体）不单列概念；
   · 释义与牌面等价的镜像条目（如「焰主之祝」的状态说明）也不单列；
   · 结晶、护盾、下落攻击这类"同名但释义不同"的机制仍保留（双重含义）。 */
const conceptEntriesOf = entries => entries.filter(e => !CARD_LIKE_KINDS.has(e.kind));
const isConceptRow = entries => conceptEntriesOf(entries).some(e => !e.mirrorCard);
/* 概念按归一化名字去重：引号/感叹号写法不同但指向同一概念的只留一行 */
const conceptKeyOf = name => "concept#" + nameKey(name);
const HAN_RE = /\p{Script=Han}/u;
const normCompact = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/* 拼音数据只有一份：构建期由 pinyin-pro 算好写进每条记录的 aliases.pinyin
   （空格分隔音节、无声调），随数据集压缩存储。这里按名字建运行时索引并派生
   全拼与首字母——曾有独立的 pinyin.js（names + 逐字兜底表，126KB）原样打进
   每个产物，数据集既然人手一份压缩包，它就没有存在意义了。 */
import { DATASET } from "./07-dataset";
import { state } from "./data/state";
import type { PoolEntry, SearchHit, SuggestHit } from "./types";
import { STORAGE_KEYS, eleIcon } from "./core/resources";
import { esc, toast } from "./core/dom";
import { typeZhOf, nameKey } from "./data/model";
import { buildPool } from "./45-pool";
let pyIndex: Map<string, { full: string; initials: string } | null> | null = null;
let pyIndexFor: unknown = null;
function pyIndexOf(): Map<string, { full: string; initials: string } | null> {
  /* 数据集刷新（adopt 产生新对象）后按引用变化自动重建 */
  if (pyIndexFor !== DATASET || !pyIndex) {
    const idx = new Map<string, { full: string; initials: string } | null>();
    for (const r of DATASET ? DATASET.records : []) {
      if (!r.name || idx.has(r.name)) continue;
      const syl = (r.aliases.pinyin || "").split(" ").filter(Boolean);
      idx.set(r.name, syl.length ? { full: syl.join(""), initials: syl.map(s => s[0]).join("") } : null);
    }
    pyIndex = idx;
    pyIndexFor = DATASET;
    return idx;
  }
  return pyIndex;
}
function pinyinOf(name) {
  if (!DATASET) return null;
  return pyIndexOf().get(String(name)) ?? null;
}

function queryCtx(q) {
  const raw = String(q || "").trim();
  const compact = normCompact(raw);
  return { raw, compact, len: compact.length, latin: /^[a-z]+$/.test(compact), han: HAN_RE.test(compact) };
}

const segmentsOf = s => String(s || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function literalScore(ctx, name) {
  const t = normCompact(name);
  if (!t || !ctx.compact) return null;
  if (t === ctx.compact) return { score: 0, match: "exact" };
  if (t.startsWith(ctx.compact)) return { score: 10, match: "prefix" };
  const segs = segmentsOf(name);
  if (segs.length > 1 && segs.some(s => normCompact(s).startsWith(ctx.compact))) return { score: 16, match: "segment" };
  const i = t.indexOf(ctx.compact);
  if (i >= 0) return { score: 24 + Math.min(i, 8), match: "contains" };
  return null;
}

function englishScore(ctx, en) {
  if (!ctx.latin) return null;
  const t = normCompact(en);
  if (!t) return null;
  if (t === ctx.compact) return { score: 40, match: "en" };
  /* 2 字母的英文前缀/包含命中面过大（gy、fn 会命中几十张卡），只保留精确匹配 */
  if (ctx.len < 3) return null;
  if (t.startsWith(ctx.compact)) return { score: 46, match: "en" };
  const segs = segmentsOf(en);
  if (segs.length > 1 && segs.some(s => normCompact(s).startsWith(ctx.compact))) return { score: 48, match: "en" };
  if (ctx.len >= 4) {
    const i = t.indexOf(ctx.compact);
    if (i >= 0) return { score: 56 + Math.min(i, 4), match: "en" };
  }
  return null;
}

function pinyinScore(ctx, name) {
  if (!ctx.latin || ctx.len < 2) return null;
  const py = pinyinOf(name);
  if (!py) return null;
  const q = ctx.compact;
  if (py.full === q) return { score: 30, match: "pinyin", note: py.full };
  if (py.initials === q) return { score: 36, match: "initials", note: py.initials };
  if (py.full.startsWith(q)) return { score: 38, match: "pinyin", note: py.full };
  if (ctx.len >= 3) {
    if (py.initials.startsWith(q)) return { score: 44, match: "initials", note: py.initials };
    const i = py.full.indexOf(q);
    if (i >= 0) return { score: 52 + Math.min(i, 4), match: "pinyin", note: py.full };
  }
  return null;
}

/* 子序列匹配：返回最紧凑的窗口（gap = 窗口长度 - 查询长度） */
function subseqWindow(q: string, t: string): { gap: number; start: number } | null {
  if (q.length < 2 || t.length < q.length) return null;
  let best: { gap: number; start: number } | null = null;
  for (let s = 0; s < t.length; s++) {
    if (t[s] !== q[0]) continue;
    let qi = 1, last = s;
    for (let i = s + 1; i < t.length && qi < q.length; i++) {
      if (t[i] === q[qi]) { qi++; last = i; }
    }
    if (qi === q.length) {
      const gap = last - s + 1 - q.length;
      if (!best || gap < best.gap) best = { gap, start: s };
    }
  }
  return best;
}

/* 编辑距离 ≤1（只用于整串，拉丁查询≥4 字母） */
function withinOneEdit(a, b) {
  if (!a || !b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function fuzzyScore(ctx, forms) {
  const q = ctx.compact;
  const maxGap = Math.max(1, Math.floor(q.length / 2));
  for (const f of forms) {
    const m = subseqWindow(q, f);
    if (m && m.gap <= maxGap) return { score: 70 + Math.min(m.gap * 2, 10), match: "fuzzy", note: f };
  }
  return null;
}

/* 社区俗称/缩写：官方名优先。俗称精确命中（18）排在官方前缀之后、全拼 / 首字母精确命中之前；
 * 俗称前缀（37）排在首字母精确命中之后——「gy」应当先给出首字母正好是 gy 的甘雨，
   而不是缩写 gys / gydcb 的两张牌。俗称通常很短（gy / 椰羊 / hbsj），只在标题范围开启时参与。 */
function aliasScore(ctx, aliases: string[] | undefined): { score: number; match: string; note: string } | null {
  if (!aliases || !aliases.length) return null;
  let best: { score: number; match: string; note: string } | null = null;
  for (const a of aliases) {
    const t = normCompact(a);
    if (!t || !ctx.compact) continue;
    let cand: { score: number; match: string; note: string } | null = null;
    if (t === ctx.compact) cand = { score: 18, match: "alias", note: a };
    else if (t.startsWith(ctx.compact)) cand = { score: 37, match: "alias", note: a };
    else if (ctx.len >= 3 && t.includes(ctx.compact)) cand = { score: 46, match: "alias", note: a };
    else if (ctx.len >= 3) {
      const m = subseqWindow(ctx.compact, t);
      if (m && m.gap <= Math.max(1, Math.floor(ctx.compact.length / 2))) cand = { score: 58 + Math.min(m.gap * 2, 8), match: "alias", note: a };
    }
    if (cand && (!best || cand.score < best.score)) best = cand;
  }
  return best;
}

function scoreName(ctx, name, englishName, sc = searchScope, aliases?: string[]): { score: number; match: string; note?: string } | null {
  let best: { score: number; match: string; note?: string } | null = null;
  let aliasHit: { score: number; match: string; note?: string } | null = null;
  let pyHit: { score: number; match: string; note?: string } | null = null;
  /* 同一个名字上，全拼 / 首字母的命中比「俗称前缀」更能解释这次命中：社区别名表里的
     缩写（fnn、gy、jslyzh）本身就是首字母，标成「俗称」反而让人看不懂。
     best 在闭包里改写，TS 看不到它的收窄，所以这里用 bestScore 判断「胜出的是谁」 */
  let bestScore = Infinity;
  const take = (r: { score: number; match: string; note?: string } | null) => { if (r && r.score < bestScore) { best = r; bestScore = r.score; } };
  if (sc.title) {
    take(literalScore(ctx, name));
    const al = aliasScore(ctx, aliases);
    aliasHit = al;
    take(al);
    if (ctx.latin) {
      take(englishScore(ctx, englishName));
      if (ctx.len >= 4 && withinOneEdit(ctx.compact, normCompact(englishName))) take({ score: 64, match: "fuzzy", note: "英文名近似" });
    }
  }
  if (sc.pinyin && ctx.latin) {
    pyHit = pinyinScore(ctx, name);
    take(pyHit);
    if (ctx.len >= 4) {
      const p = pinyinOf(name);
      if (p && withinOneEdit(ctx.compact, p.full)) take({ score: 66, match: "fuzzy", note: p.full });
    }
  }
  /* 俗称命中与拼音命中落在同一个名字上、而这条俗称本身就是该名字的拼音（缩写 fnn / gy /
     jslyzh 都是首字母）时，标成「首字母 / 拼音」——分数不变，只换一个看得懂的解释 */
  if (aliasHit && pyHit && aliasHit.score <= bestScore) {
    const py = pinyinOf(name), a = normCompact(aliasHit.note);
    if (py && (py.initials.startsWith(a) || py.full.startsWith(a))) return { ...pyHit, score: aliasHit.score, note: aliasHit.note };
  }
  if (!best && ctx.len >= 2) {
    /* 中文近似写法（错一个字）：如「芙宁那」→「芙宁娜」，属于标题容错 */
    if (sc.title && ctx.han && !ctx.latin && withinOneEdit(ctx.compact, normCompact(name))) take({ score: 68, match: "fuzzy", note: "近似写法" });
    /* 子序列模糊：2 字母命中面太大，从 3 个字符起才启用 */
    if (!best && ctx.len >= 3) {
      const forms: string[] = [];
      if (sc.title) {
        forms.push(normCompact(name), normCompact(englishName));
      }
      if (sc.pinyin && ctx.latin) {
        const py = pinyinOf(name);
        if (py) forms.push(py.full);
      }
      if (forms.length) take(fuzzyScore(ctx, forms.filter(Boolean)));
    }
  }
  return best;
}

function compareResults(a, b) {
  /* 魔物牌排在可构筑角色之后、卡牌之前：同名时玩家要找的几乎总是能进牌组的那张 */
  const W = { char: 0, card: 1, concept: 2 };
  const w = x => (x.kind === "char" && isEnemyId(x.id) ? 0.5 : W[x.kind]);
  const bb = x => (x.kind === "concept" || x.buildable ? 0 : 1);
  return a.score - b.score
    || w(a) - w(b)
    || bb(a) - bb(b)
    || a.name.length - b.name.length
    || nameCmp(a.name, b.name);
}

function searchCards(q: string, opts: { scope?: SearchScope; corpus?: PoolEntry[]; noDesc?: boolean; limit?: number } = {}) {
  const ctx = queryCtx(q);
  if (!ctx.compact) return [];
  const sc = opts.scope || searchScope;
  const corpus = opts.corpus || searchCorpus();
  const corpusIds = browseActive() ? new Set(corpus.map(x => x.id)) : null;
  const out: SearchHit[] = [];
  const descOut: SearchHit[] = [];
  const nameKeys = new Set();
  const push = (kind: SearchHit["kind"], id: number | null, name: string, extra: Partial<SearchHit>, src?: { englishName?: string; description?: string; nick?: string[] }) => {
    const s = scoreName(ctx, name, src && src.englishName, sc, src && src.nick);
    if (!s) return false;
    nameKeys.add(kind + ":" + name);
    out.push({ kind, id, name, score: s.score, match: s.match, note: s.note, ...(s.match === "alias" ? { alias: s.note } : {}), ...extra });
    return true;
  };

  /* 角色/卡牌只来自当前牌库：牌库筛选生效时，检索范围随之缩小 */
  for (const x of corpus) {
    push(x.kind, x.id, x.name,
      x.kind === "char" ? { buildable: x.share != null } : { ver: x.ver, noShare: x.share == null, buildable: x.share != null },
      x);
  }
  /* 术语/规则/状态等概念不在牌库里：筛选生效时只保留被当前牌库条目引用过的。
     牌面镜像（与实体卡同义）与纯卡牌/角色词条不单列；同一概念的不同写法
     （引号/感叹号差异）按归一化名只保留一行。 */
  const conceptKeys = new Set();
  for (const [name, entries] of termIndex) {
    if (!isConceptRow(entries) || !conceptInCorpus(name, corpusIds)) continue;
    const ck = conceptKeyOf(name);
    if (conceptKeys.has(ck)) continue;
    const ckind = conceptEntriesOf(entries).find(e => !e.mirrorCard)?.kind;
    /* 描述检索同时扫 desc（可链接释义）与 story（角色简介）：搜得到简介、渲染时不链接。
       拼装单点在 conceptTextOf——旧 || 写法在 desc、story 同时非空时会静默丢 story */
    if (push("concept", null, name, { ckind }, { englishName: "", description: conceptTextOf(entries) }))
      conceptKeys.add(ck);
  }

  /* 描述命中：仅在开启"描述"范围时扫描；小写文本在 buildPool 时已缓存 */
  const rawLower = ctx.raw.toLowerCase();
  if (rawLower && sc.desc && !opts.noDesc) {
    const descKeys = new Set();
    const pushDesc = (r: SearchHit) => {
      const k = r.kind + ":" + r.name;
      if (nameKeys.has(k) || descKeys.has(k)) return false;
      descKeys.add(k);
      descOut.push(r);
      return true;
    };
    for (const x of corpus) {
      if (nameKeys.has(x.kind + ":" + x.name)) continue;
      if (x.descAll && x.descAll.includes(rawLower))
        pushDesc({ kind: x.kind, id: x.id, name: x.name, score: 100, match: "desc", ver: x.ver, noShare: x.kind === "card" && x.share == null, buildable: x.share != null, descText: recordOfId(x.id)?.desc?.effect || "" });
    }
    for (const [name, entries] of termIndex) {
      if (!isConceptRow(entries) || !conceptInCorpus(name, corpusIds)) continue;
      const ck = conceptKeyOf(name);
      if (conceptKeys.has(ck) || nameKeys.has("concept:" + name)) continue;
      const concept = conceptEntriesOf(entries).find(e => !e.mirrorCard && conceptTextOf([e]).toLowerCase().includes(rawLower));
      if (concept && pushDesc({ kind: "concept", id: null, name, score: 100, match: "desc", ckind: concept.kind, descText: conceptTextOf([concept]) }))
        conceptKeys.add(ck);
    }
  }

  /* 同名多版本（如角色基础版 + 对局变体）只保留一条，优先可构筑版本 */
  const uniq = new Map();
  for (const r of out) {
    const k = r.kind + ":" + r.name;
    const prev = uniq.get(k);
    if (!prev) { uniq.set(k, r); continue; }
    const delta = Number(!!r.buildable) - Number(!!prev.buildable);
    if (delta > 0 || (delta === 0 && r.score < prev.score)) uniq.set(k, r);
  }
  const ranked = [...uniq.values()].sort(compareResults);
  const limit = opts.limit || 90;
  const keep = ranked.slice(0, limit);
  descOut.sort(compareResults);
  const descCap = Math.max(0, Math.min(30, limit - keep.length));
  return keep.concat(descOut.slice(0, descCap));
}

/* 描述命中的上下文片段（首个命中 ±radius 字），命中段 <mark> 高亮。
   描述检索的结果瓦片只有一枚「描述」chip，看不出命中原因——片段补上这个解释。
   纯函数；大小写不敏感（与检索同口径），原文大小写原样保留。 */
export function descSnippet(text: string, q: string, radius = 22): string | null {
  const needle = q.trim().toLowerCase();
  if (!needle) return null;
  const i = text.toLowerCase().indexOf(needle);
  if (i < 0) return null;
  const start = Math.max(0, i - radius), end = Math.min(text.length, i + needle.length + radius);
  const lead = start > 0 ? "…" : "";
  const body = lead + text.slice(start, end) + (end < text.length ? "…" : "");
  const at = i - start + lead.length;
  return esc(body.slice(0, at)) + "<mark>" + esc(body.slice(at, at + needle.length)) + "</mark>" + esc(body.slice(at + needle.length));
}

/* 空态近似词：放宽间隔限制，只用于"没找到"时给下一步线索 */
function nearNames(q, limit = 6) {
  const ctx = queryCtx(q);
  if (!ctx.compact) return [];
  const cand: Array<{ name: string; kind: SearchHit["kind"]; id?: number }> = [];
  const corpus = searchCorpus();
  const corpusIds = browseActive() ? new Set(corpus.map(x => x.id)) : null;
  for (const x of corpus) cand.push({ name: x.name, kind: x.kind, id: x.id });
  const conceptSeen = new Set();
  for (const [name, entries] of termIndex) {
    if (!isConceptRow(entries) || !conceptInCorpus(name, corpusIds)) continue;
    const ck = conceptKeyOf(name);
    if (conceptSeen.has(ck)) continue;
    conceptSeen.add(ck);
    cand.push({ name, kind: "concept" });
  }
  const out: SuggestHit[] = [];
  const maxGap = Math.max(2, ctx.len);
  for (const x of cand) {
    const m = subseqWindow(ctx.compact, normCompact(x.name));
    if (m && m.gap <= maxGap) { out.push({ ...x, gap: m.gap }); continue; }
    const py = ctx.latin ? pinyinOf(x.name) : null;
    if (py && (py.full.startsWith(ctx.compact) || py.initials.startsWith(ctx.compact))) out.push({ ...x, gap: 9 });
  }
  out.sort((a, b) => a.gap - b.gap || a.name.length - b.name.length);
  const seen = new Set();
  return out.filter(x => { const k = x.kind + ":" + x.name; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}
/* 检索结果分类 chips 的固定顺序（与 12-model.js 的类型序一致，概念收尾）；
   魔物牌紧跟事件牌——它是角色牌形状的 PvE 资料，但不属于「角色」那一栏 */
const CAT_ORDER = ["角色", "装备牌", "支援牌", "事件牌", "魔物牌", "队伍状态", "状态牌", "召唤物", "附加状态", "技能", "概念"];
function resultTypeLabel(r) {
  if (r.kind === "char") return isEnemyId(r.id) ? "魔物牌" : "角色";
  if (r.kind === "card") return recordOfId(r.id)?.typeZh || "卡牌";
  if (r.kind === "skill") return "技能";
  /* 技能命中单列「技能」组：它们有自己的技能页（费用/所属/牌面），
     不是无主的释义文本；具体是特技还是元素战技由瓦片自身标出 */
  if (r.ckind === "skill") return "技能";
  return "概念";   /* 概念类统一一档分类；具体种类由卡块自身标出 */
}
/* ---------- 最近搜索（本地记录，可点击重放） ---------- */
function loadRecent() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.recent) || "[]").filter(x => typeof x === "string").slice(0, 8); } catch { return []; }
}
function pushRecent(q) {
  const r = loadRecent().filter(x => x !== q);
  r.unshift(q);
  try { localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(r.slice(0, 8))); } catch (e) {}
}
/* 范围行：字段开关 + 当前牌库规模 + 筛选状态。
   开关只影响"关键词匹配哪些字段"，不会增删卡池；卡池由牌库筛选决定。 */
function scopeRow() {
  const n = searchCorpus().length;
  const sc = searchScope;
  const chip = (k, label, title) =>
    `<button class="fchip${sc[k] ? " on" : ""}" data-scope="${k}" aria-pressed="${sc[k]}" title="${title}">${label}</button>`;
  return `<div class="srow">
    <span class="slabel">搜索范围</span>
    ${chip("title", "标题", "中文名 / 英文名")}
    ${chip("pinyin", "拼音", "全拼 / 首字母（由标题生成）")}
    ${chip("desc", "描述", "卡牌效果、角色技能与故事、概念释义；关闭可提速")}
    <span class="smeta">牌库 <b>${n}</b> 项${browseActive() ? "（已筛选）" : ""}</span>
    ${sc.desc ? `<span class="smeta sslow" title="描述检索需扫描全文，比只搜标题慢">描述较慢</span>` : ""}
    ${browseActive() ? `<button class="slink" data-scope-clear title="清除牌库筛选，恢复全库检索">清除牌库筛选</button>` : ""}
  </div>`;
}
function inputHint() {
  const parts: string[] = [];
  if (searchScope.title) parts.push("中文名", "英文名");
  if (searchScope.pinyin) parts.push("拼音全拼 / 首字母");
  parts.push("模糊输入");
  return `支持${parts.join("、")}　|　描述检索${searchScope.desc ? "已开启（较慢）" : "已关闭（更快）"}`;
}
function toggleSearchScope(k) {
  const next = { ...searchScope, [k]: !searchScope[k] };
  if (!next.title && !next.pinyin && !next.desc) { toast("至少保留一个搜索范围"); return; }
  Object.assign(searchScope, next);
  saveSearchScope();
  if (searchState.q) {
    searchState.results = searchCards(searchState.q, { corpus: browseFilter() });
  }
  renderBrowseResults();
}
/* 清除卡库筛选（第一阶段），检索词保留并基于恢复后的全库重算 */
function clearBrowseFilters() {
  Object.assign(browseState, emptyBrowseFilters());
  renderBrowse();
}

/* ---------- 输入建议（combobox）：输入即出候选，↑↓ 选择，Enter 检索全部 ---------- */
const HOT_WORDS = ["感电", "护盾", "天赋", "芙宁娜", "幻戏", "秘传", "万能元素", "下落攻击"];
const MATCH_ZH = { pinyin: "拼音", initials: "首字母", fuzzy: "模糊", en: "英文", desc: "释义", segment: "词首", alias: "俗称" };
const sugState: { open: boolean; items: SuggestHit[]; idx: number } = { open: false, items: [], idx: -1 };
let sugTimer = 0;

/** 取消待执行的建议刷新。计时器的读写只发生在搜索模块内部。 */
export function resetSuggestTimer(): void {
  clearTimeout(sugTimer);
  sugTimer = 0;
}

/** 防抖刷新搜索建议。调用方只说"该刷新了"，不再关心具体延迟与计时器。 */
export function scheduleSuggest(delay = 200): void {
  clearTimeout(sugTimer);
  sugTimer = window.setTimeout(() => { void refreshSuggest(); }, delay);
}

function matchChip(r) {
  const label = MATCH_ZH[r.match];
  if (!label) return "";
  const note = r.note ? ` title="命中：${esc(r.note)}"` : "";
  return `<span class="mchip${r.match === "desc" ? " dim" : ""}"${note}>${label}</span>`;
}

function sugKindLabel(r) {
  if (r.kind === "char") return isEnemyId(r.id) ? "魔物牌" : "角色";
  if (r.kind === "card") return recordOfId(r.id)?.typeZh || "卡牌";
  /* 技能建议标具体类型（特技 / 元素战技…），与检索瓦片同一口径 */
  if (r.ckind === "skill") {
    const e = termEntries(r.name).find(x => x.kind === "skill");
    return (e && e.type) || "技能";
  }
  return KIND_ZH[r.ckind] || "概念";
}

function hlText(text, q) {
  if (!q) return esc(text);
  return esc(text).replace(new RegExp(escapeRe(esc(q)), "gi"), m => `<b class="hl">${m}</b>`);
}

function renderSuggestItems(q, items) {
  const box = $("suggest");
  if (!box) return;
  sugState.items = items;
  sugState.idx = -1;
  if (!items.length) {
    closeSuggest();
    return;
  }
  box.innerHTML = items.map((r, i) => {
    const el = r.id != null ? recordOfId(r.id)?.stats.element || "" : "";
    return `
    <div class="sug-item" role="option" id="sug-opt-${i}" data-i="${i}" aria-selected="false">
      ${el ? eleIcon(el, "sug-el") : ""}
      <span class="sug-name">${hlText(r.name, q)}</span>
      <span class="sug-kind">${esc(sugKindLabel(r))}</span>
      ${matchChip(r)}
    </div>`;
  }).join("") + `<div class="sug-foot" role="presentation">↑↓ 选择 · Enter 检索全部 · Esc 关闭</div>`;
  openSuggest();
}

function openSuggest() {
  const box = $("suggest"), input = $("browseSearch");
  if (!box) return;
  box.classList.add("show");
  sugState.open = true;
  if (input) input.setAttribute("aria-expanded", "true");
}

function closeSuggest() {
  const box = $("suggest"), input = $("browseSearch");
  if (!box) return;
  box.classList.remove("show");
  sugState.open = false;
  sugState.idx = -1;
  sugState.items = [];
  if (input) {
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
}

function moveSuggest(d) {
  if (!sugState.open || !sugState.items.length) return;
  sugState.idx = (sugState.idx + d + sugState.items.length) % sugState.items.length;
  const box = $("suggest");
  if (box) {
    box.querySelectorAll(".sug-item").forEach((el, i) => el.setAttribute("aria-selected", i === sugState.idx ? "true" : "false"));
    const active = box.querySelector(`#sug-opt-${sugState.idx}`);
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }
  const input = $<HTMLInputElement>("browseSearch");
  if (input) input.setAttribute("aria-activedescendant", "sug-opt-" + sugState.idx);
}

/* 选中建议 = 用该名字在当前卡库子集内检索（不直接跳详情，保留结果全貌） */
function selectSuggest(i) {
  const r = sugState.items[i];
  if (!r) return;
  const name = r.name;
  const input = $<HTMLInputElement>("browseSearch");
  closeSuggest();
  if (input) input.value = name;
  searchState.q = name;
  searchState.filter = "";
  searchState.results = searchCards(name, { corpus: browseFilter() });
  renderBrowseResults();
  syncBrowseHash();
  const box = $("browseResults");
  if (box && box.scrollIntoView) { try { box.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) {} }
}

async function refreshSuggest() {
  const input = $<HTMLInputElement>("browseSearch");
  if (!input) return;
  const v = input.value.trim();
  if (!v) { closeSuggest(); return; }
  if (!dataReady) {
    const box = $("suggest");
    if (box) {
      sugState.items = [];
      sugState.idx = -1;
      box.innerHTML = `<div class="sug-empty"><span class="spin"></span>正在载入数据…</div>`;
      openSuggest();
    }
    try { await ensureData(); } catch (e) { closeSuggest(); return; }
  }
  if (!input || input.value.trim() !== v) return;   /* 异步期间用户已改动输入 → 丢弃这次结果 */
  renderSuggestItems(v, searchCards(v, { limit: 8, noDesc: true, corpus: browseFilter() }));
}

export { searchState, loadSearchScope, searchScope, saveSearchScope, browseActive, searchCorpus, conceptInCorpus, CARD_LIKE_KINDS, conceptEntriesOf, isConceptRow, conceptKeyOf, HAN_RE, normCompact, pinyinOf, queryCtx, segmentsOf, literalScore, englishScore, pinyinScore, subseqWindow, withinOneEdit, fuzzyScore, scoreName, compareResults, searchCards, nearNames, CAT_ORDER, resultTypeLabel, loadRecent, pushRecent, scopeRow, inputHint, toggleSearchScope, clearBrowseFilters, HOT_WORDS, MATCH_ZH, sugState, matchChip, sugKindLabel, hlText, renderSuggestItems, openSuggest, closeSuggest, moveSuggest, selectSuggest, refreshSuggest };
