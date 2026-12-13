/* data/community.ts —— 社区与环境快照的运行时视图。
 *
 * 数据集里的 square / kqm / news 是构建期快照（见 scripts/snapshot-*.mjs），这里只做三件事：
 *   1) 把扁平的牌组样本摊成可直接读的统计（出现率、三人组）；
 *   2) 需要分享码时按 id 运行时重新编码（码不入包——它不可压缩）；
 *   3) 给情报条目算「未开始 / 进行中 / 已结束」。
 *
 * 口径约束：官方没有公开的胜率接口，这些样本只能回答「出现得多不多」。
 * 所有对外数字都带样本量与快照日期，界面文案统一写「样本热度，非胜率」。 */
import type { KqmDeck, NewsItem, SquareDeck } from "../types";
import { dsKqm, dsNews, dsSquare, dsReady } from "../07-dataset";
import { shareOfId } from "./records";
import { encodeRaw } from "../10-codec";

const DAY = 86400000;

/* ---------- 官方卡牌广场样本 ---------- */
export const squareDecks = (): SquareDeck[] => (dsReady() && dsSquare()?.decks) || [];
export const squareMeta = (): { at: string; n: number } | null => {
  const s = dsSquare();
  return s && s.decks.length ? { at: s.at, n: s.n } : null;
};
/** 样本里的创建日 → YYYY-MM-DD（构建期已按北京时间的日边界折算成天数）。 */
export const deckDay = (d: number): string => new Date(d * DAY).toISOString().slice(0, 10);
/** 扁平的行动牌数组 → [id, 份数] 对。 */
export const pairsOf = (a: number[]): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
  return out;
};

interface SquareUse {
  for: unknown;
  cards: Map<number, { decks: number; copies: number }>;
  chars: Map<number, number>;
  trios: Map<string, { c: number[]; n: number }>;
}
let useMemo: SquareUse | null = null;
/* 出现统计按快照对象记忆：数据刷新后引用变化自动失效；937 套 × 20 项一次算完不到 1ms。 */
function use(): SquareUse {
  const s = dsSquare();
  if (useMemo && useMemo.for === s) return useMemo;
  const cards = new Map<number, { decks: number; copies: number }>();
  const chars = new Map<number, number>();
  const trios = new Map<string, { c: number[]; n: number }>();
  for (const d of s?.decks || []) {
    for (const id of d.c) chars.set(id, (chars.get(id) || 0) + 1);
    for (const [id, n] of pairsOf(d.a)) {
      const cur = cards.get(id) || { decks: 0, copies: 0 };
      cur.decks++;
      cur.copies += n;
      cards.set(id, cur);
    }
    const trio = [...d.c].sort((a, b) => a - b);
    const k = trio.join(",");
    const t = trios.get(k) || { c: trio, n: 0 };
    t.n++;
    trios.set(k, t);
  }
  useMemo = { for: s, cards, chars, trios };
  return useMemo;
}

/** 一张牌 / 一个角色在样本里的出现情况：decks = 含它的牌组数，copies = 累计张数（角色恒为 decks），pct = 出现率（%）。 */
export function popularityOf(id: number): { decks: number; copies: number; pct: number } | null {
  const n = squareMeta()?.n || 0;
  if (!n) return null;
  const c = use().cards.get(Number(id));
  if (c) return { decks: c.decks, copies: c.copies, pct: Math.round(c.decks / n * 1000) / 10 };
  const k = use().chars.get(Number(id));
  return k ? { decks: k, copies: k, pct: Math.round(k / n * 1000) / 10 } : null;
}
/** 出现最多的三人组（角色 id 升序）。 */
export function triosTop(n = 24): Array<{ c: number[]; n: number }> {
  return [...use().trios.values()].sort((a, b) => b.n - a.n || a.c[0] - b.c[0]).slice(0, n);
}
/** 含有指定卡牌 / 角色的样本牌组。all=true 表示必须同时含全部 id。 */
export function decksUsing(ids: number[], all = false): SquareDeck[] {
  const want = ids.map(Number).filter(Number.isFinite);
  if (!want.length) return squareDecks();
  return squareDecks().filter(d => {
    let hit = 0;
    for (const id of want) {
      const has = d.c.includes(id) || pairsOf(d.a).some(p => p[0] === id);
      if (has) hit++;
    }
    return all ? hit === want.length : hit > 0;
  });
}
/** 社区里与当前牌组最接近的样本：角色命中占 40%，行动牌重合占 60%。
 *  只用于「找个参照牌组对照」，不是胜率或强度排序；返回的是快照数组下标，
 *  载入时与资料库列表共用 squareDecks()[idx]。 */
export interface DeckNeighbor {
  idx: number;
  deck: SquareDeck;
  score: number;
  charHits: number;
  cardHits: number;
}
export function nearestDecks(chars: number[], cards: number[], n = 3): DeckNeighbor[] {
  const chSet = new Set(chars.map(Number).filter(Number.isFinite));
  const caSet = new Set(cards.map(Number).filter(Number.isFinite));
  if (!chSet.size && !caSet.size) return [];
  const cardBase = Math.max(10, caSet.size);   /* 牌组没填满时也别让 3 张重合就接近满分 */
  const out: DeckNeighbor[] = [];
  squareDecks().forEach((d, idx) => {
    let charHits = 0;
    for (const id of d.c) if (chSet.has(id)) charHits++;
    let cardHits = 0;
    for (let i = 0; i + 1 < d.a.length; i += 2) if (caSet.has(d.a[i])) cardHits++;
    const score = 0.4 * (chSet.size ? charHits / 3 : 0) + 0.6 * (cardHits / cardBase);
    if (charHits || cardHits) out.push({ idx, deck: d, score, charHits, cardHits });
  });
  return out.sort((a, b) => b.score - a.score || (b.deck.l || 0) - (a.deck.l || 0)).slice(0, n);
}

/** 由角色 / 行动牌 id 重建分享码（与官方码同一编码；任何一张不可构筑则返回 null）。 */
export function deckCodeOf(c: number[], a: number[]): string | null {
  const ids = [...c, ...pairsOf(a).flatMap(([id, n]) => Array(n).fill(id))];
  if (ids.length !== 33) return null;
  const shares: number[] = [];
  for (const id of ids) {
    const s = shareOfId(id);
    if (s == null) return null;
    shares.push(s);
  }
  try { return encodeRaw(shares); } catch (e) { return null; }
}

/* ---------- KQM 经典参考牌组 ---------- */
export const kqmMeta = (): { at: string; commit: string } | null => {
  const k = dsKqm();
  return k && k.decks.length ? { at: k.at, commit: k.commit } : null;
};
export const kqmDecks = (): KqmDeck[] => (dsReady() && dsKqm()?.decks) || [];
export const kqmCode = (d: KqmDeck): string | null => deckCodeOf(d.c, d.a);

/* ---------- 环境情报 ---------- */
export const newsMeta = (): { at: string; n: number } | null => {
  const n = dsNews();
  return n && n.items.length ? { at: n.at, n: n.items.length } : null;
};
/** 情报条目，按发布时间倒序；给定 kind 时只取该类。 */
export function newsItems(kind?: NewsItem["kind"]): NewsItem[] {
  const items = (dsReady() && dsNews()?.items) || [];
  return kind ? items.filter(x => x.kind === kind) : items;
}
/** 热斗模式的各期档期（带活动时间的官方公告），新的在前。 */
export const hotModes = (): NewsItem[] => newsItems("hotmode").filter(x => !!x.start && !!x.end);
export type HotStatus = "live" | "upcoming" | "ended";
/** 档期状态。档期写的是北京时间，按 +08:00 解析成时间戳再与 now 比较。 */
export function hotStatus(item: NewsItem, now = Date.now()): HotStatus {
  const parse = (s: string) => Date.parse(s.replace(" ", "T") + "+08:00");
  const a = parse(item.start || ""), b = parse(item.end || "");
  if (Number.isNaN(a) || Number.isNaN(b)) return "ended";
  if (now < a) return "upcoming";
  return now <= b ? "live" : "ended";
}
export const HOT_STATUS_ZH: Record<HotStatus, string> = { live: "进行中", upcoming: "未开始", ended: "已结束" };
export const NEWS_KIND_ZH: Record<NewsItem["kind"], string> = { patch: "版本调整", hotmode: "热斗模式", event: "活动赛事", guide: "攻略牌组" };
/* 米游社时间戳按北京时间发布：先加 8 小时再取 UTC 日期，避免清晨发布的帖子显示成前一天 */
export const fmtNewsDate = (sec: number): string => new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 10);
