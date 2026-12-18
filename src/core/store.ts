/* core/store.ts —— 个人数据的「变更版本 + 广播」底座。
 *
 * 牌组、拥有、收藏、对局、视图分散在各自模块的 localStorage 里，过去一个界面改了
 * 数据，另一个还在屏幕上的界面（卡库瓦片上的星标、打开着的医生面板、卡牌详情）
 * 只能等下次重绘才一致。这里不做数据存储，只维护每个域单调递增的版本号：
 *
 *   · 写入口在落盘后调用 bumpPersonal(scope, origin)；
 *   · 需要在屏幕上即时同步的界面在 boot 中 subscribePersonal 订阅；
 *   · 派生计算可经 memoPersonal 以版本号为 key 记忆，数据一变自动失效。
 *
 * 不直接操作 DOM、不依赖任何业务模块，避免把底座重新绑回界面。 */

export type PersonalScope = "decks" | "favs" | "owned" | "matches" | "views" | "recent";

export interface PersonalChange {
  scope: PersonalScope;
  /** 可选来源标记（测试 / 调试用；界面同步不依赖它） */
  origin?: string;
}

const revs: Record<PersonalScope, number> = { decks: 0, favs: 0, owned: 0, matches: 0, views: 0, recent: 0 };
let totalRev = 0;
const listeners = new Set<(c: PersonalChange) => void>();

/** 标记某个个人数据域发生一次写入。订阅者抛错不会反向中断写入路径。 */
export function bumpPersonal(scope: PersonalScope, origin?: string): void {
  revs[scope]++;
  totalRev++;
  if (!listeners.size) return;
  const change: PersonalChange = origin ? { scope, origin } : { scope };
  for (const fn of [...listeners]) {
    try { fn(change); } catch (e) { /* 单个订阅者异常隔离 */ }
  }
}

/** 订阅个人数据变更；返回取消订阅函数。 */
export function subscribePersonal(fn: (c: PersonalChange) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 当前域 / 总版本号（派生缓存与测试用）。 */
export function personalRev(scope?: PersonalScope): number {
  return scope ? revs[scope] : totalRev;
}

/* ---------- 派生计算的版本记忆 ----------
   同一份数据在同一版本下只算一次；任何依赖域的写入都会让下一次调用按新版本重算。
   缓存键由调用方给（例如 "missingLedger"），值只在内存里活一次会话。 */
interface MemoCell { sig: string; value: unknown }
const memo = new Map<string, MemoCell>();

export function memoPersonal<T>(key: string, scopes: PersonalScope[], compute: () => T): T {
  const sig = scopes.map(s => `${s}=${revs[s]}`).join("|");
  const hit = memo.get(key);
  if (hit && hit.sig === sig) return hit.value as T;
  const value = compute();
  memo.set(key, { sig, value });
  return value;
}

/** 清空记忆（测试隔离用；生产只在数据全量重载时不需要，版本号已覆盖）。 */
export function clearPersonalMemo(): void {
  memo.clear();
}
