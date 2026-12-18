/* data/matches.ts —— 个人对局记录：这套牌我打得怎么样。
 *
 * 官方没有公开的胜率接口，社区样本只能回答「出现得多不多」（见 community.ts）；
 * 真正能回答「我这套牌对上某某赢不赢」的只有自己的对局。记录存本地、随备份导出：
 * 我方牌组 / 双方角色 / 先后手 / 胜负 / 备注。
 *
 * 口径约束：统计只做描述（对局数、胜率、先后手拆分、按对手角色），样本量与数字
 * 永远一起出现；不做评分、不预测、不把 3 局 2 胜说成「66% 胜率很强」。 */
import { STORAGE_KEYS } from "../core/resources";
import { bumpPersonal } from "../core/store";
import { recordOfId } from "./records";
import type { MatchRecord } from "../types";

/** 上限：对局记录是日志不是账本，超过后丢弃最旧的。 */
export const MATCH_CAP = 500;
export const matches: MatchRecord[] = [];

/** 单条体检（落盘、恢复备份、表单提交都走这里）：字段不合规整条丢弃。 */
export function normalizeMatch(raw: unknown): MatchRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<MatchRecord>;
  const ids = (list: unknown, max: number): number[] =>
    (Array.isArray(list) ? list : []).map(Number).filter(n => Number.isFinite(n) && n > 0).slice(0, max);
  const chars = ids(r.chars, 3), opp = ids(r.opp, 3);
  if (!chars.length || typeof r.win !== "boolean") return null;
  return {
    at: Number.isFinite(r.at) ? (r.at as number) : Date.now(),
    deckId: Number.isFinite(r.deckId) ? (r.deckId as number) : null,
    chars, opp,
    first: !!r.first,
    win: r.win,
    note: typeof r.note === "string" ? r.note.slice(0, 120) : "",
  };
}

export function loadMatches(): void {
  matches.length = 0;
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.matches) || "[]");
    if (Array.isArray(raw)) for (const x of raw) { const m = normalizeMatch(x); if (m) matches.push(m); }
  } catch (e) { /* 损坏的本地存储按空处理 */ }
}
function saveMatches(origin?: string): void {
  try { localStorage.setItem(STORAGE_KEYS.matches, JSON.stringify(matches)); } catch (e) {}
  bumpPersonal("matches", origin);
}
/** 新增一条对局（最新的在前）；超限时丢最旧的。返回入库后的记录。 */
export function addMatch(input: unknown): MatchRecord | null {
  const m = normalizeMatch({ ...((input && typeof input === "object") ? input as object : {}), at: Date.now() });
  if (!m) return null;
  matches.unshift(m);
  if (matches.length > MATCH_CAP) matches.length = MATCH_CAP;
  saveMatches();
  return m;
}
export function removeMatch(at: number): boolean {
  const i = matches.findIndex(m => m.at === at);
  if (i < 0) return false;
  matches.splice(i, 1);
  saveMatches();
  return true;
}
/** 恢复一条被删除的对局（撤销 / 测试用）：按时间放回，同时间戳覆盖。 */
export function restoreMatch(m: MatchRecord): void {
  const clean = normalizeMatch(m);
  if (!clean) return;
  const i = matches.findIndex(x => x.at === clean.at);
  if (i >= 0) matches[i] = clean; else matches.push(clean);
  matches.sort((a, b) => b.at - a.at);
  if (matches.length > MATCH_CAP) matches.length = MATCH_CAP;
  saveMatches();
}
export function clearMatches(): void {
  matches.length = 0;
  saveMatches();
}
/** 恢复备份：并入对端记录（同一时间戳视为同一条），返回新增数。 */
export function addMatches(list: unknown): number {
  let n = 0;
  const have = new Set(matches.map(m => m.at));
  const added: MatchRecord[] = [];
  for (const x of (Array.isArray(list) ? list : [])) {
    const m = normalizeMatch(x);
    if (!m || have.has(m.at)) continue;
    have.add(m.at);
    added.push(m);
    n++;
  }
  if (!n) return 0;
  matches.push(...added);
  matches.sort((a, b) => b.at - a.at);
  if (matches.length > MATCH_CAP) matches.length = MATCH_CAP;
  saveMatches();
  return n;
}
/** 数据就绪后清掉已不存在的角色 id（只删 id，不删记录）。 */
export function pruneMatches(): void {
  let dirty = false;
  for (const m of matches) {
    const mine = m.chars.filter(id => !!recordOfId(id));
    const opp = m.opp.filter(id => !!recordOfId(id));
    if (mine.length !== m.chars.length || opp.length !== m.opp.length) dirty = true;
    m.chars = mine;
    m.opp = opp;
  }
  if (dirty) saveMatches("prune");
}

export interface WinSplit { n: number; wins: number; rate: number }
export interface MatchStats extends WinSplit {
  first: WinSplit;
  second: WinSplit;
  /** 按我方牌组（deckId 为 null 的临时牌组不单列）。 */
  byDeck: Array<{ deckId: number; n: number; wins: number }>;
  /** 按对手角色（一个对手阵容计到它的每名角色上）。 */
  vsChar: Array<{ id: number; name: string; n: number; wins: number }>;
  /** 按我方角色（同上口径）。 */
  withChar: Array<{ id: number; name: string; n: number; wins: number }>;
}
const split = (list: MatchRecord[]): WinSplit => {
  const wins = list.filter(m => m.win).length;
  return { n: list.length, wins, rate: list.length ? Math.round(wins / list.length * 1000) / 10 : 0 };
};
const tally = <K>(list: MatchRecord[], keyOf: (m: MatchRecord) => K[], labelOf: (k: K) => string | null) => {
  const map = new Map<K, MatchRecord[]>();
  for (const m of list) for (const k of keyOf(m)) (map.get(k) || map.set(k, []).get(k)!).push(m);
  return [...map.entries()]
    .map(([k, l]) => ({ k, name: labelOf(k), ...split(l) }))
    .filter(x => x.name != null)
    .sort((a, b) => b.n - a.n || a.name!.localeCompare(b.name!, "zh"));
};
/** 描述性统计：每个数字都带样本量 n，界面必须一起显示。 */
export function matchStats(list: MatchRecord[] = matches): MatchStats {
  return {
    ...split(list),
    first: split(list.filter(m => m.first)),
    second: split(list.filter(m => !m.first)),
    byDeck: (tally(list, m => (m.deckId == null ? [] : [m.deckId]), k => String(k)) as Array<{ k: number; name: string; n: number; wins: number; rate: number }>)
      .map(({ k, n, wins }) => ({ deckId: k, n, wins })),
    vsChar: tally(list, m => m.opp, k => recordOfId(k)?.name || null).map(({ k, name, n, wins }) => ({ id: k, name: name!, n, wins })),
    withChar: tally(list, m => m.chars, k => recordOfId(k)?.name || null).map(({ k, name, n, wins }) => ({ id: k, name: name!, n, wins })),
  };
}
/** 胜率文案：永远「胜率 x%（n 局）」成对出现。 */
export const rateText = (s: WinSplit): string => `${s.rate}%（${s.n} 局）`;
export const fmtMatchTime = (at: number): string =>
  new Date(at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
