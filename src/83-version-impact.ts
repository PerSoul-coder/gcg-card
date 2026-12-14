/* 83-version-impact.ts —— 版本影响体检：把公共版本动态 join 到「我的牌组」。
 *
 * 资料库现有版本页回答「这个版本改了什么」，但玩家真正关心的是「我的牌组
 * 在 vX 之后有没有被改、还能不能按原样打」。本模块只做确定性 join：
 *   · 牌组里每张牌在 vX 之后是否有 balance / text 改动；
 *   · 每张牌在 vX 时是否已经存在（时间机器口径 availableAt）；
 *   · 返回按牌组聚合的纯数据，渲染留在 54-kb。
 * 不预测强度，不做胜率结论。 */
import { availableAt, historyOf, versionCmp } from "./data/history";
import { recordOfId } from "./data/records";
import type { Deck } from "./types";

export interface ImpactCard {
  id: number;
  name: string;
  /** balance / text 变更的字段（可空：仅技能变化） */
  fields: string[];
  /** 该牌在目标版本尚不存在时的引入版本 */
  since?: string;
}
export interface DeckImpact {
  deckId: number;
  deckName: string;
  changed: ImpactCard[];
  unavailable: ImpactCard[];
}

type DeckLike = Pick<Deck, "id" | "name" | "chars" | "cards">;

/** 计算每个牌组在目标版本之后受到的影响；没有影响的不返回。 */
export function versionImpact(ver: string, deckList: DeckLike[]): DeckImpact[] {
  if (!ver) return [];
  const out: DeckImpact[] = [];
  for (const d of deckList || []) {
    const ids = [...(d.chars || []), ...(d.cards || []).map(([id]) => id)];
    const changed = new Map<number, ImpactCard>();
    const unavailable = new Map<number, ImpactCard>();
    for (const id of ids) {
      const rec = recordOfId(id);
      if (!rec) continue;
      if (!availableAt(rec, ver)) {
        unavailable.set(id, { id, name: rec.name, fields: [], since: rec.version });
      }
      const fields = new Set<string>();
      let hasSkill = false;
      for (const ch of historyOf(rec.key)) {
        if (ch.kind === "metadata" || versionCmp(ch.v, ver) <= 0) continue;
        for (const f of Object.keys(ch.fields || {})) {
          if (!["sinceVersion", "shareId", "cardFace", "relatedCharacterId"].includes(f)) fields.add(f);
        }
        if (ch.skills && ch.skills.length) hasSkill = true;
      }
      if (fields.size || hasSkill) changed.set(id, { id, name: rec.name, fields: [...fields] });
    }
    if (changed.size || unavailable.size) {
      out.push({ deckId: d.id, deckName: d.name, changed: [...changed.values()], unavailable: [...unavailable.values()] });
    }
  }
  return out;
}
