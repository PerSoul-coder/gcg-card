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
import { $, copyText, esc, toast } from "./core/dom";
import { registerSearchProvider, type SearchItem } from "./core/search-registry";
import { ICON_X, STORAGE_KEYS } from "./core/resources";
import { bumpPersonal } from "./core/store";
import { overlayHashClear } from "./core/history";
import { recordUndo } from "./core/undo";
import {
  FILTER_DIMS, browseAsOf, browseState, emptyBrowseFilters, renderBrowse,
  setBrowseAsOf, setShowFavsOnly, setShowOwnedOnly, setShowUnbuildable,
  showFavsOnly, showOwnedOnly, showUnbuildable, syncBrowseHash,
} from "./85-views";
import { searchState } from "./70-search";
import { state } from "./data/state";
import { overlayClose, renderOverlay } from "./90-detail";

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

function persist(origin?: string): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
  bumpPersonal("views", origin);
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
  /* 上一次检索态的分类 chip（只看「角色」等）不属于保存视图；不重置会让恢复后的结果被旧分类藏掉 */
  searchState.filter = "";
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
export function viewHashOf(spec: SavedViewSpec): string {
  return "#v=" + encodeURIComponent(JSON.stringify(spec));
}
export function viewHash(): string {
  return viewHashOf(captureViewSpec());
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

/* ---------- 我的视图管理（overlay kind = views） ----------
   命名视图能保存却无法改名 / 删除，是能力闭环上的缺口。这里给一个轻量管理页：
   重命名（失焦或 Enter 提交）、应用、复制 #v= 链接、删除（可撤销）。 */
export function renderSavedViewsView(): void {
  const box = $("detail");
  if (!box) return;
  const rows = list.length
    ? list.map(v => `<div class="sv-row" data-svrow="${v.id}">
        <input class="sv-name" data-svid="${esc(v.id)}" value="${esc(v.name)}" maxlength="24" aria-label="视图名称">
        <small>${v.spec.q ? "搜索：" + esc(v.spec.q) + " · " : ""}${v.spec.a ? esc(v.spec.a) + " · " : ""}${v.spec.filters ? Object.values(v.spec.filters).filter(Boolean).length + " 项筛选" : ""}</small>
        <span class="sv-acts">
          <button class="lbtn primary" data-svapply="${esc(v.id)}">应用</button>
          <button class="lbtn" data-svcopy="${esc(v.id)}" title="复制 #v= 分享链接">复制链接</button>
          <button class="lbtn sv-del" data-svdel="${esc(v.id)}" title="删除这个视图（可撤销）">${ICON_X}</button>
        </span>
      </div>`).join("")
    : `<div class="empty-hint slim">还没有保存的视图。<br><small>在卡库筛选后按 Ctrl+K → 保存当前视图；这里会集中管理。</small></div>`;
  box.innerHTML = `<div class="navbtns"><button title="关闭 (Esc)" data-act="close">${ICON_X}</button></div>
    <div class="sv-view">
      <div class="cmp-title">我的视图 <small>${list.length} / 20</small></div>
      <div class="cmp-hint">命名视图保存筛选、排序、时间机器与检索词；应用后回到卡库。复制链接可把同一屏分享给别人；改名直接输入后回车 / 失焦。</div>
      <div class="sv-list">${rows}</div>
      <div class="sv-actions">
        <button class="lbtn" data-svnew="1">保存当前视图…</button>
        <button class="lbtn" data-svclose="1">关闭</button>
      </div>
    </div>`;
}
export function showSavedViewsManager(): void {
  if (!list.length) loadSavedViews();
  overlayHashClear();
  state.overlayStack = [{ kind: "views" }];
  renderOverlay();
}
document.addEventListener("click", ev => {
  const t = ev.target as HTMLElement;
  const hit = (sel: string): HTMLElement | null => (t && t.closest ? t.closest(sel) as HTMLElement | null : null);
  const apply = hit("[data-svapply]");
  if (apply) {
    const id = apply.dataset.svapply || "";
    state.overlayStack = []; overlayClose();
    if (!openSavedView(id)) toast("视图不存在或已损坏", true);
    return;
  }
  const copy = hit("[data-svcopy]");
  if (copy) {
    const v = list.find(x => x.id === copy.dataset.svcopy);
    if (!v) return;
    const link = location.href.split("#")[0] + viewHashOf(v.spec);
    copyText(link).then(() => toast(`已复制「${v.name}」的分享链接`), () => toast("复制失败", true));
    return;
  }
  const del = hit("[data-svdel]");
  if (del) {
    const idx = list.findIndex(x => x.id === del.dataset.svdel);
    if (idx < 0) return;
    const removed = list[idx];
    list = list.filter(x => x.id !== removed.id);
    persist();
    renderSavedViewsView();
    recordUndo(`已删除视图「${removed.name}」`, "删除视图", () => {
      if (list.some(x => x.id === removed.id)) return;
      list.splice(Math.min(idx, list.length), 0, removed);
      persist();
      if (state.overlayStack.length && state.overlayStack[state.overlayStack.length - 1].kind === "views") renderSavedViewsView();
    });
    return;
  }
  if (hit("[data-svnew]")) {
    state.overlayStack = []; overlayClose();
    promptSaveCurrentView();
    return;
  }
  if (hit("[data-svclose]")) { state.overlayStack = []; overlayClose(); }
});
document.addEventListener("change", ev => {
  const inp = (ev.target as HTMLElement).closest ? (ev.target as HTMLElement).closest("[data-svid]") as HTMLInputElement | null : null;
  if (!inp) return;
  const v = list.find(x => x.id === inp.dataset.svid);
  if (!v) return;
  const name = (inp.value || "").trim().slice(0, 24);
  if (!name) { inp.value = v.name; return; }
  if (name !== v.name) { v.name = name; v.at = Date.now(); persist(); toast(`已重命名为「${name}」`); }
});
