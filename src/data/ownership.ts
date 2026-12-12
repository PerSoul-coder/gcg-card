/* data/ownership.ts —— 「我的拥有」标记：这套牌在现实里我有没有。
 *
 * 与收藏（favs）是两件事：收藏是「想之后再看的卡」，拥有是「游戏里已经拿到的卡」。
 * 后者让「按自己实际有的牌组牌」成立：卡库只看已拥有、牌组医生列缺卡清单并按获取方式归类。
 * 只存池内 id；数据集更新后 prune 掉失效 id。随备份一起导出 / 恢复。 */
import { recordOfId } from "./records";
import { STORAGE_KEYS } from "../core/resources";

export const owned = new Set<number>();

export function loadOwned(): void {
  owned.clear();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.owned) || "[]");
    if (Array.isArray(raw)) for (const id of raw) if (Number.isFinite(id)) owned.add(Number(id));
  } catch (e) { /* 损坏的本地存储按空处理（favs 同款降级） */ }
}
function saveOwned(): void {
  try { localStorage.setItem(STORAGE_KEYS.owned, JSON.stringify([...owned])); } catch (e) {}
}
export const isOwned = (id: number | null | undefined): boolean => id != null && owned.has(Number(id));
/** 切换拥有标记，返回切换后的状态。 */
export function toggleOwned(id: number): boolean {
  id = Number(id);
  if (owned.has(id)) owned.delete(id); else owned.add(id);
  saveOwned();
  return owned.has(id);
}
/** 批量标记为已拥有（恢复备份 / 「这套牌我都有」用）；只收池内 id，返回实际新增数。 */
export function addOwned(ids: unknown[]): number {
  let n = 0;
  for (const id of ids) {
    const num = Number(id);
    if (Number.isFinite(num) && num > 0 && recordOfId(num) && recordOfId(num)!.share != null && !owned.has(num)) { owned.add(num); n++; }
  }
  if (n) saveOwned();
  return n;
}
/** 批量取消拥有；返回实际移除数。 */
export function removeOwned(ids: unknown[]): number {
  let n = 0;
  for (const id of ids) {
    const num = Number(id);
    if (Number.isFinite(num) && owned.delete(num)) n++;
  }
  if (n) saveOwned();
  return n;
}
export function clearOwned(): void {
  owned.clear();
  saveOwned();
}
/** 数据就绪后清掉失效 id（数据版本更新后已不存在的卡）。 */
export function pruneOwned(): void {
  let dirty = false;
  for (const id of owned) {
    if (!recordOfId(id)) { owned.delete(id); dirty = true; }
  }
  if (dirty) saveOwned();
}
