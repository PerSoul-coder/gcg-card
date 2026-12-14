/* 86-saved-views.ts —— 命名浏览视图（Saved View）与 #v= 可分享状态。
 *
 * 卡库已经有 12 个筛选维度 + 排序 + 时间机器 + 收藏/拥有模式；但这些状态只在
 * 当前地址栏里活一次，用户无法把「火 · 事件牌 · 费用 1」这类常用组合命名保存。
 * 本模块把整屏浏览状态收成一个纯数据 spec：
 *
 *   { v:1, filters:{...}, sort, dir, u, f, w, a, q }
 *
 * · 本地保存：localStorage，最多 20 个，palette 的「我的视图」自动列出；
 * · 分享：`#v=` + URL 编码 JSON，自包含，不依赖对方本地记录；
 * · 应用：批量写回 85-views 的公开 setter，再重建列表，绝不绕过既有筛选管线。
 */
import { $, copyText, toast } from "./core/dom";
import { registerSearchProvider, type SearchItem } from "./core/search-registry";
import { STORAGE_KEYS } from "./core/resources";
import {
  FILTER_DIMS, browseAsOf, browseState, emptyBrowseFilters, renderBrowse,
  setBrowseAsOf, setShowFavsOnly, setShowOwnedOnly, setShowUnbuildable,
  showFavsOnly, showOwnedOnly, showUnbuildable, syncBrowseHash,
} from "./85-views";
import { searchState } from "./70-search";

export interface SavedViewSpec {
  v: 1;
  filters: Record<string, string>;
  sort: string;
  dir: number;
  u: boolean;
  f: boolean;
  w: boolean;
  a: string;
  q: string;
}
export interface SavedView {
  id: string;
  name: string;
  spec: SavedViewSpec;
  at: number;
}

const KEY = STORAGE_KEYS.savedViews;
let list: SavedView[] = [];
let applyNav: (() => void) | null = null;

/** 由入口装配：应用视图后切到卡库视图（避免 86 ↔ 99 循环）。 */
export function bindSavedViewNav(fn: () => void): void { applyNav = fn; }

function read(): SavedView[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(v => v && typeof v.id === "string" && typeof v.name === "string" && v.spec && v.spec.v === 1).slice(0, 20);
  } catch (e) { return []; }
}
export function loadSavedViews(): void { list = read(); }
export const savedViews = (): SavedView[] => list.slice();

function persist(): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
}

/** 当前屏幕 → 纯数据 spec（只保留可序列化、可分享的字段）。 */
export function captureViewSpec(): SavedViewSpec {
  const filters: Record<string, string> = {};
  for (const d of FILTER_DIMS) filters[d.key] = String(browseState[d.key] || "");
  return {
    v: 1,
    filters,
    sort: browseState.sort || "name",
    dir: browseState.dir === -1 ? -1 : 1,
    u: !!showUnbuildable,
    f: !!showFavsOnly,
    w: !!showOwnedOnly,
    a: browseAsOf || "",
    q: searchState.q || "",
  };
}

/** 应用 spec；未知筛选键丢弃，排序只接受白名单。 */
export function applyViewSpec(spec: SavedViewSpec): boolean {
  if (!spec || spec.v !== 1) return false;
  const base = emptyBrowseFilters();
  const filters: Record<string, string> = {};
  for (const d of FILTER_DIMS) filters[d.key] = typeof spec.filters?.[d.key] === "string" ? spec.filters[d.key] : "";
  Object.assign(browseState, base, filters);
  browseState.sort = ["name", "cost", "ver", "hot", "id"].includes(spec.sort) ? spec.sort : "name";
  browseState.dir = spec.dir === -1 ? -1 : 1;
  setShowUnbuildable(!!spec.u, false);
  setShowFavsOnly(!!spec.f);
  setShowOwnedOnly(!!spec.w);
  setBrowseAsOf(spec.a || "");
  searchState.q = typeof spec.q === "string" ? spec.q : "";
  return true;
}

/** 保存当前视图；不传 name 时自动生成，返回保存项（重复 spec 会更新原项）。 */
export function saveCurrentView(name?: string): SavedView | null {
  const spec = captureViewSpec();
  const key = JSON.stringify(spec);
  const old = list.find(v => JSON.stringify(v.spec) === key);
  const finalName = (name || "").trim().slice(0, 24) || old?.name || `视图 ${list.length + 1}`;
  const at = Date.now();
  if (old) { old.name = finalName; old.at = at; persist(); return old; }
  const v: SavedView = { id: "v" + at.toString(36) + Math.random().toString(36).slice(2, 5), name: finalName, spec, at };
  list.unshift(v);
  list = list.slice(0, 20);
  persist();
  return v;
}

export function deleteSavedView(id: string): boolean {
  const n = list.length;
  list = list.filter(v => v.id !== id);
  persist();
  return list.length !== n;
}

/** 应用本地保存的视图并导航到卡库。 */
export function openSavedView(id: string): boolean {
  const v = list.find(x => x.id === id);
  if (!v || !applyViewSpec(v.spec)) return false;
  syncBrowseHash();
  if (applyNav) applyNav(); else if ($("view-browse")) renderBrowse();
  return true;
}

/* ---------- #v= 分享编码 ---------- */
export function viewHash(): string {
  return "#v=" + encodeURIComponent(JSON.stringify(captureViewSpec()));
}
export function parseViewHash(hash: string): SavedViewSpec | null {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw.startsWith("v=")) return null;
  const body = raw.slice(2);
  const candidates = [body];
  try { candidates.push(decodeURIComponent(body)); } catch (e) {}
  for (const txt of candidates) {
    try {
      const x = JSON.parse(txt);
      if (x && x.v === 1) return x as SavedViewSpec;
    } catch (e) {}
  }
  return null;
}
export function copyViewLink(): void {
  const link = location.href.split("#")[0] + viewHash();
  copyText(link).then(() => toast("当前浏览视图链接已复制"), () => toast("复制失败", true));
}

/** 空态 / 搜索时把「我的视图」接入 palette。 */
export function registerSavedViewProvider(): void {
  const item = (v: SavedView): SearchItem => ({
    key: "view:" + v.id, group: "我的视图", label: v.name, kind: "视图",
    sub: v.spec.q ? `搜索：${v.spec.q}` : "已保存的筛选与排序",
    run: () => { if (!openSavedView(v.id)) toast("视图不存在或已损坏", true); },
  });
  registerSearchProvider({
    id: "saved-views", group: "我的视图", priority: 15,
    search: (q, limit) => list.filter(v => v.name.toLowerCase().includes(q.toLowerCase())).slice(0, limit).map(item),
    empty: limit => list.slice(0, limit).map(item),
  });
}

/** 供 palette 动作使用：弹一个轻量命名框；没有 prompt 环境时用自动名。 */
export function promptSaveCurrentView(): void {
  if (!list.length) loadSavedViews();
  let name = "";
  try {
    if (typeof window !== "undefined" && typeof window.prompt === "function") {
      const answer = window.prompt("保存当前视图（可留空自动命名）", "");
      if (answer === null) return;   /* 取消：不保存，也不改旧视图名 */
      name = answer;
    }
  } catch (e) {}
  const v = saveCurrentView(name);
  if (v) toast(`已保存视图「${v.name}」；Ctrl+K 可随时打开`);
}
