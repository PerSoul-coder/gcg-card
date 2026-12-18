/* data/deck-view.ts —— 牌组内容 → 展示投影的单一构造函数。
 *
 * 分享码解码（60-parse）与个人牌组的「当前展示牌组」同步（85-views）都要把
 * 「3 个角色 id + 30 张行动牌 id」变成界面消费的 ParsedDeck。过去两处各写一份
 * 分组 / 排序 / 字段投影，任何字段增补都可能只改一处导致卡面与卡库显示不一致。
 * 这里只做纯数据构造（记录查表来自 data/records），不碰 DOM、不读写 state。 */
import { recordOfId, nameOfId } from "./records";
import type { ParsedDeck, ParsedCard, ParsedChar } from "../types";

const KNOWN_ORDER = ["装备牌", "支援牌", "事件牌", "援助牌"];

/** 把角色 id 列表与行动牌 id 列表（可含重复）投影成详细视图。
 *  code 可以是分享码，也可以是空串（未完成的个人牌组）。 */
export function projectDeck(charIds: number[], cardIds: number[], code = ""): ParsedDeck {
  const ids = cardIds.map(Number);
  const countMap = new Map<number, number>();
  for (const id of ids) countMap.set(id, (countMap.get(id) || 0) + 1);

  const groups: Record<string, ParsedCard[]> = {};
  for (const [id, count] of countMap) {
    const e = recordOfId(id);
    if (!e) throw new Error(`未知卡牌 id ${id}`);
    const type = e.typeZh;
    (groups[type] ??= []).push({
      id, count, name: e.name, type, typeRaw: e.typeRaw, element: e.stats.element,
      tags: e.stats.tags, tagsRaw: e.stats.tagsRaw,
      playCost: e.stats.cost, dice: e.stats.dice, energy: e.stats.energy,
      related: e.rel.relatedCharacterId == null ? null : nameOfId(e.rel.relatedCharacterId),
      relatedId: e.rel.relatedCharacterId ?? null,
      restrictions: e.reqs.play, deckReqs: e.reqs.deck,
      effect: e.desc.effect.trim(), since: e.version,
    });
  }
  const order = KNOWN_ORDER.filter(t => groups[t]).concat(Object.keys(groups).filter(t => !KNOWN_ORDER.includes(t)));

  const chars: ParsedChar[] = charIds.map((id) => {
    const c = recordOfId(id);
    if (!c) throw new Error(`未知角色 id ${id}`);
    return {
      id, name: c.name, hp: c.stats.hp ?? undefined, energy: c.stats.maxEnergy ?? undefined,
      since: c.version, element: c.stats.element,
    };
  });

  return { code, charIds: charIds.map(Number), cardIds: ids, chars, groups, order };
}

/** 详情翻页顺序：3 名角色 + 各类型分组内的行动牌（同类型按投影顺序，不重复份数）。 */
export function deckOrderOf(view: ParsedDeck): number[] {
  return [...view.chars.map(c => c.id), ...view.order.flatMap(t => view.groups[t].map(x => x.id))];
}
