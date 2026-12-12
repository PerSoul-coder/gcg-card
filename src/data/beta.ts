/* data/beta.ts —— beta 前瞻开关与轻量展示。
 *
 * beta 卡不进入正式 dataset.records（它们没有经过完整归一化，也不可构筑）。
 * 这里只提供“新增摘要 + 已有卡改动”的只读视图；默认关闭，开启后也不参与
 * 分享码/导出。后续若要 full beta 卡池，应在构建期把 beta 原始记录跑一遍
 * 归一化再写入 dataset，而不是在运行时猜字段。
 */
import type { BetaData, BetaRecord } from "../types";
import { dsBeta, dsBetaVersion, dsReady } from "../07-dataset";
import { STORAGE_KEYS } from "../core/resources";

export const betaData = (): BetaData | null => dsBeta();
export const betaVersion = (): string | null => dsBetaVersion();

export function betaEnabled(): boolean {
  try { return localStorage.getItem(STORAGE_KEYS.beta) === "1"; } catch (e) { return false; }
}
export function setBetaEnabled(on: boolean): void {
  try { localStorage.setItem(STORAGE_KEYS.beta, on ? "1" : "0"); } catch (e) {}
}
export function betaAdded(): BetaRecord[] {
  return dsReady() ? (betaData()?.added || []) : [];
}
export function betaChanged() {
  return dsReady() ? (betaData()?.changed || []) : [];
}
