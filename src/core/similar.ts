/* core/similar.ts —— 卡牌替换 / 相似度的纯打分。
 *
 * 原来只有对比面板用它（同类型 / 同费用 / 同角色 / 标签重合 / fx 摘要）；
 * 现在医生换牌候选也要回答「这张和哪张最像」。把打分与读数抽成不依赖 DOM
 * 的纯函数，两个入口共用一份口径，避免各自演化出不同的「相似」。 */
import type { PoolEntry } from "../types";
import { costText } from "../30-deps";

export function similarMeta(x: PoolEntry): string {
  if (x.kind === "char") return `${x.enemy ? "魔物" : "角色"} · 生命 ${x.hp} · 充能 ${x.energy}`;
  return `${x.type}${costText(x.playCost) ? " · " + costText(x.playCost) : " · 无费用"}`;
}

export interface SimilarScore { score: number; why: string[] }

/** 相似度：同类型为主，费用 / 关联角色 / 元素 / 标签 / 效果摘要依次加权。 */
export function similarityScore(base: PoolEntry, cand: PoolEntry): SimilarScore {
  let score = 0;
  const why: string[] = [];
  if (base.kind === "card") {
    if (base.typeRaw === cand.typeRaw) { score += 40; why.push("同类型"); }
    if (base.dice === cand.dice) { score += 22; why.push("同费用"); }
    if (base.energyCost === cand.energyCost) score += 6;
    if (base.relatedId != null && base.relatedId === cand.relatedId) { score += 14; why.push("同角色"); }
  } else {
    if (base.element && base.element === cand.element) { score += 30; why.push("同元素"); }
    if (base.energy === cand.energy) score += 8;
  }
  if (base.element && base.element === cand.element) score += 8;
  const shared = base.tags.filter(t => cand.tags.includes(t));
  if (shared.length) { score += shared.length * 6; why.push("标签 " + shared.slice(0, 2).join("·")); }
  /* 效果相似（构建期 fx 摘要）：同伤害类型 / 伤害档位相同 / 都能治疗或套盾。
     只在两边都有摘要时参与——没有摘要的牌（纯抽牌 / 减费）不会被硬凑成「相似伤害」。 */
  const fa = base.fx || {}, fb = cand.fx || {};
  if (fa.d != null && fb.d != null) {
    const same = (fa.e || []).filter(e => (fb.e || []).includes(e));
    if (same.length) { score += 10; why.push(same.map(e => e === "物" ? "物理" : e).join("/") + "伤害"); }
    if ((fa.d <= 2) === (fb.d <= 2) && (fa.d >= 5) === (fb.d >= 5)) score += 6;
  }
  if ((fa.h || 0) > 0 && (fb.h || 0) > 0) { score += 10; why.push("都能治疗"); }
  if ((fa.s || 0) > 0 && (fb.s || 0) > 0) { score += 10; why.push("都能提供护盾"); }
  if (!why.length) why.push(base.kind === "card" ? "同类型" : "同类别");
  return { score, why };
}
