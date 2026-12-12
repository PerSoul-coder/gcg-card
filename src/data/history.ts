/* data/history.ts —— 版本调整史的运行时视图。
 *
 * 构建期把 36 个版本的字段 diff 写进 dataset.history；这里只做两件事：
 *   1) 查询某条记录/某个版本的变化；
 *   2) 从最新记录反向应用旧值，重建任意版本的单条记录。
 *
 * 不重建整库（那会把 2,739 条 × 36 版本重新跑一遍）；卡库 as-of 模式需要时
 * 用 availableAt() 先筛存在性，再按需重建单条。
 */
import type { CostEntry, Deck, GcgRecord, HistoryChange, HistoryData, HistorySkillChange } from "../types";
import { dsHistory } from "../07-dataset";
import { keyIdOf, recordOfId } from "./records";
import { tagZh } from "../core/resources";

export const historyData = (): HistoryData | null => dsHistory();

export const historyVersions = (): string[] => dsHistory()?.versions || [];
export const latestHistoryVersion = (): string => dsHistory()?.latestVersion || "";

const verTuple = (v: string): [number, number, number] => {
  const m = /^v(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(v || ""));
  return m ? [+m[1], +m[2], +(m[3] || 0)] : [0, 0, 0];
};
export function versionCmp(a: string, b: string): number {
  const x = verTuple(a), y = verTuple(b);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
export const isKnownVersion = (v: string): boolean => historyVersions().includes(v);

export const historyOf = (keyOrId: number | string): HistoryChange[] => {
  const id = typeof keyOrId === "number" ? keyOrId : keyIdOf(keyOrId);
  return (historyData()?.changes || {})[String(id)] || [];
};

/** 只保留玩法相关的变化（用于“调整历史”主时间线；metadata 修正另列）。 */
export const balanceChangesOf = (keyOrId: number | string): HistoryChange[] =>
  historyOf(keyOrId).filter(c => c.kind === "balance" || c.kind === "text");

/** 某个版本新增/改动的记录 key 列表（用于“本版本动态”）。 */
export function versionDigest(v: string): { added: string[]; changed: Array<{ key: string; id: string; kind: string }> } {
  const h = historyData();
  const added = (h?.added || {})[v] || [];
  const changed: Array<{ key: string; id: string; kind: string }> = [];
  for (const [id, list] of Object.entries(h?.changes || {})) {
    for (const c of list) if (c.v === v) changed.push({ key: id, id, kind: c.kind });
  }
  return { added, changed };
}

/* ---------- 单条记录重建 ---------- */
const costTypeOf = (c: unknown): string => (c && typeof c === "object" ? String((c as CostEntry).type || "") : String(c || ""));
const costCountOf = (c: unknown): number => (c && typeof c === "object" ? Number((c as CostEntry).count) || 0 : 1);
const diceOf = (cost: unknown): number =>
  (Array.isArray(cost) ? cost : []).filter(c => /^GCG_COST_DICE/.test(costTypeOf(c)) && costTypeOf(c) !== "GCG_COST_ENERGY").reduce((a, c) => a + costCountOf(c), 0);
const energyOf = (cost: unknown): number =>
  (Array.isArray(cost) ? cost : []).filter(c => costTypeOf(c) === "GCG_COST_ENERGY").reduce((a, c) => a + costCountOf(c), 0);

const cloneRecord = (r: GcgRecord): GcgRecord => ({
  ...r,
  aliases: { ...r.aliases, ...(r.aliases.nick ? { nick: [...r.aliases.nick] } : {}) },
  desc: { ...r.desc },
  art: { ...r.art },
  stats: {
    ...r.stats,
    cost: (r.stats.cost || []).map(c => ({ ...c })),
    tags: [...(r.stats.tags || [])],
    tagsRaw: [...(r.stats.tagsRaw || [])],
  },
  rel: { ...r.rel },
  flags: { ...r.flags },
  reqs: { deck: [...(r.reqs.deck || [])], play: [...(r.reqs.play || [])] },
  refs: [...(r.refs || [])],
  ...(r.targets ? { targets: r.targets.map(t => ({ ...t, tags: [...t.tags] })) } : {}),
  ...(r.buff ? { buff: { ...r.buff } } : {}),
  ...(r.damage ? { damage: { ...r.damage, values: [...r.damage.values] } } : {}),
});

function setField(r: GcgRecord, field: string, value: unknown): void {
  switch (field) {
    case "name": r.name = String(value ?? ""); break;
    case "description": r.desc = { ...r.desc, effect: String(value ?? "") }; break;
    case "playingDescription":
      r.desc = { ...r.desc, play: value == null || value === "" ? undefined : String(value) };
      break;
    case "playCost": {
      const cost = Array.isArray(value) ? value as CostEntry[] : [];
      r.stats = { ...r.stats, cost, dice: diceOf(cost), energy: energyOf(cost) };
      break;
    }
    case "hp": r.stats = { ...r.stats, hp: value == null ? null : Number(value) }; break;
    case "maxEnergy": r.stats = { ...r.stats, maxEnergy: value == null ? null : Number(value) }; break;
    case "tags": {
      const raw = Array.isArray(value) ? value.map(String) : [];
      r.stats = { ...r.stats, tagsRaw: raw, tags: raw.map(t => tagZh(t)).filter((t): t is string => !!t) };
      break;
    }
    case "shareId": {
      const share = value == null ? null : Number(value);
      r.share = share;
      r.flags = { ...r.flags, deckable: share != null };
      break;
    }
    case "sinceVersion": r.version = String(value ?? ""); break;
    case "relatedCharacterId": {
      const id = value == null ? null : Number(value);
      r.rel = { ...r.rel, relatedCharacterId: id, relatedCharacterKey: id == null ? null : "char:" + id };
      break;
    }
    case "cardFace": {
      const has = !!value;
      r.art = { ...r.art, hasFace: has, ref: has ? keyIdOf(r.key) : null };
      break;
    }
    default: break;
  }
}

/** 这条记录在目标版本是否存在（只看“引入版本 + 之后新增/移除”）。
 *  PvE 魔物牌没有版本史（version 为空、不在任何版本的新增 / 移除清单里），恒视为存在。 */
export function availableAt(r: GcgRecord | null | undefined, version: string): boolean {
  if (!r) return false;
  if (r.version && versionCmp(r.version, version) > 0) return false;
  const h = historyData();
  if (!h) return true;
  for (const [v, keys] of Object.entries(h.added || {})) {
    if (versionCmp(v, version) > 0 && keys.includes(r.key)) return false;
  }
  for (const [v, list] of Object.entries(h.removed || {})) {
    if (versionCmp(v, version) > 0) continue;
    /* 新格式只存 key；旧缓存里可能还是带 key 字段的对象，两种都认 */
    if ((list as unknown[]).some(x => typeof x === "string" ? x === r.key : (x as { key?: string } | null)?.key === r.key)) return false;
  }
  return true;
}

/** 从最新记录反向应用旧值，返回目标版本的记录（不存在返回 null）。 */
export function recordAt(r: GcgRecord | null | undefined, version: string): GcgRecord | null {
  if (!r || !availableAt(r, version)) return null;
  const clone = cloneRecord(r);
  for (const c of historyOf(r.key)) {
    if (versionCmp(c.v, version) <= 0) continue;
    for (const [field, pair] of Object.entries(c.fields || {})) setField(clone, field, pair?.[0]);
  }
  return clone;
}

function setSkillField(r: GcgRecord, field: string, value: unknown): void {
  switch (field) {
    case "name": r.name = String(value ?? ""); break;
    case "description": r.desc = { ...r.desc, effect: String(value ?? "") }; break;
    case "playCost": {
      const cost = Array.isArray(value) ? value as CostEntry[] : [];
      r.stats = { ...r.stats, cost, dice: diceOf(cost), energy: energyOf(cost) };
      break;
    }
    case "type": r.typeRaw = String(value ?? ""); break;
    case "hidden": r.hidden = !!value; break;
    default: break;
  }
}

/** 技能记录在目标版本的文本/费用（技能变化挂在所属角色/卡牌的 changes 里）。 */
export function skillAt(r: GcgRecord | null | undefined, version: string): GcgRecord | null {
  if (!r || r.kind !== "skill") return null;
  const ownerId = r.rel.relatedCharacterId ?? (r.rel.ownerKey ? keyIdOf(r.rel.ownerKey) : null);
  if (ownerId == null) return cloneRecord(r);
  const clone = cloneRecord(r);
  for (const c of historyOf(ownerId)) {
    if (versionCmp(c.v, version) <= 0) continue;
    for (const s of c.skills || []) {
      if (Number(s.id) !== Number(keyIdOf(r.key))) continue;
      if ("added" in s) return null;                       // 技能在目标版本尚未加入
      if ("removed" in s) continue;                        // 目标版本还存在，但没有旧值可回填
      if ("changed" in s) for (const [field, pair] of Object.entries(s.changed || {})) setSkillField(clone, field, pair?.[0]);
    }
  }
  return clone;
}

/** 牌组在目标版本是否全部卡牌可用；返回缺失项（空数组 = 合法）。 */
export function deckAvailability(deck: Deck, version: string): Array<{ id: number; name: string; reason: string }> {
  const out: Array<{ id: number; name: string; reason: string }> = [];
  const check = (id: number) => {
    const r = recordOfId(id);
    if (!r) { out.push({ id, name: "#" + id, reason: "记录缺失" }); return; }
    if (!availableAt(r, version)) out.push({ id, name: r.name, reason: "该版本尚未加入" });
  };
  for (const id of deck.chars || []) check(id);
  for (const [id] of deck.cards || []) check(id);
  return out;
}

/** 记录变化的中文标签（UI 用）。 */
export const FIELD_ZH: Record<string, string> = {
  name: "名称", description: "效果", playingDescription: "打出文本",
  playCost: "费用", hp: "生命", maxEnergy: "充能", tags: "标签", shareId: "分享 ID",
  sinceVersion: "引入版本", cardFace: "卡面", relatedCharacterId: "关联角色",
};
export const CHANGE_KIND_ZH: Record<string, string> = { balance: "平衡改动", text: "文案调整", metadata: "数据修正" };
export type { HistorySkillChange };
