/* 56-palette.ts —— 全局搜索与指令面板（Ctrl/Cmd+K）。
 *
 * 定位：应用里的「统一能力入口」。此前功能越加越多，入口散在页头图标、页签、
 * 牌组工具菜单和资料库分区里；用户得先知道功能存在，才找得到它。这个面板用
 * 同一套检索与键盘交互，把「找东西」和「做事」放在一起：
 *
 *   · 查卡 / 角色 / 概念 / 技能 —— 直接复用 70-search 的两阶段排序（中文、拼音、
 *     首字母、俗称、英文、描述），结果进入详情 / 概念 / 技能页的唯一路由；
 *   · 页面与工具动作 —— 由 99-main 注册（setPaletteActions），新增功能只需加一条，
 *     不再往页头继续堆图标；
 *   · 最近查看 —— 空查询时给出继续浏览的入口。
 *
 * 约束：纯前端、无新数据、不改变既有路由。面板是独立模态层（order 70），
 * Esc 由 core/layers 统一逐层关闭；打开期间文档滚动锁与详情弹层共用同一套机制。 */
import { $, esc } from "./core/dom";
import { setModalLayer } from "./core/layers";
import { ICON_SEARCH } from "./core/resources";
import { MATCH_ZH, resultTypeLabel, searchCards } from "./70-search";
import { pool } from "./45-pool";
import { openTermName, showDetail } from "./90-detail";
import { recentCards } from "./46-recent";
import { recordOfId } from "./data/records";

export interface PaletteAction {
  group: string;
  label: string;
  /** 行尾说明：动作会发生什么 */
  hint?: string;
  /** 额外检索词：拼音 / 同义词 / 功能别名 */
  keywords?: string;
  run: () => void;
}

interface PaletteItem {
  group: string;
  label: string;
  sub?: string;
  kind?: string;
  run: () => void;
}

let actions: PaletteAction[] = [];
let open = false;
let items: PaletteItem[] = [];
let active = 0;
let lastFocus: HTMLElement | null = null;
let inited = false;

/** 注册动作（由入口装配；后注册覆盖先注册，便于测试隔离）。 */
export function setPaletteActions(list: PaletteAction[]): void {
  actions = list.slice();
}
export const paletteOpen = (): boolean => open;

const norm = (s: string): string => String(s || "").toLowerCase().replace(/\s+/g, "");

/** 动作匹配：标签 / 说明 / 别名字串包含查询（整串匹配，避免单字乱命中）。 */
export function paletteActionsFor(q: string, limit = 8): PaletteAction[] {
  const k = norm(q);
  if (!k) return actions.slice(0, limit);
  return actions.filter(a => norm(a.label + a.hint + (a.keywords || "")).includes(k)).slice(0, limit);
}

function commandItem(a: PaletteAction): PaletteItem {
  /* 分组标题已经说明这是「指令」；每行再挂一枚「指令」chip 只是重复噪音。 */
  return { group: a.group, label: a.label, sub: a.hint, run: a.run };
}

function recentItems(): PaletteItem[] {
  const out: PaletteItem[] = [];
  for (const id of recentCards().slice(0, 6)) {
    const r = recordOfId(id);
    if (!r) continue;
    const kind = r.flags.enemy ? "魔物牌" : r.kind === "char" ? "角色" : r.typeZh || "卡牌";
    out.push({ group: "继续浏览", label: r.name, sub: r.version || "", kind, run: () => showDetail(id) });
  }
  return out;
}

function searchItems(q: string): PaletteItem[] {
  /* 全局面板不继承卡库的筛选 / 检索范围：显式传完整 pool 与全字段 scope，
     否则用户在卡库里筛过「火 / 事件牌」后，Ctrl+K 搜别的牌会查无结果。 */
  const hits = searchCards(q, {
    corpus: pool,
    scope: { title: true, pinyin: true, desc: true },
    limit: 14,
  });
  return hits.map(h => {
    const sub = h.alias ? `俗称：${h.alias}` : h.match && MATCH_ZH[h.match] ? MATCH_ZH[h.match] : (h.ver || "");
    const kind = resultTypeLabel(h);
    return {
      group: "卡牌与概念",
      label: h.name,
      sub,
      kind,
      run: () => {
        if ((h.kind === "char" || h.kind === "card") && h.id != null) showDetail(h.id);
        else openTermName(h.name);
      },
    };
  });
}

function buildItems(q: string): PaletteItem[] {
  const parts: PaletteItem[] = [];
  const cmd = paletteActionsFor(q, q ? 6 : 14).map(commandItem);
  parts.push(...cmd);
  if (q) parts.push(...searchItems(q));
  else parts.push(...recentItems());
  return parts;
}

function render(): void {
  const list = $("palList");
  if (!list) return;
  if (!items.length) {
    list.innerHTML = `<div class="pal-empty">没有匹配项。试试卡名、拼音首字母，或输入「资料库」「牌组」「主题」。</div>`;
    return;
  }
  let out = "";
  let group = "";
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.group !== group) {
      group = it.group;
      out += `<div class="pal-group">${esc(group)}</div>`;
    }
    out += `<button class="pal-item${i === active ? " active" : ""}" data-pal="${i}" role="option" aria-selected="${i === active}">`
      + `<span class="pal-dot"></span><span class="pal-label">${esc(it.label)}</span>`
      + (it.kind ? `<span class="pal-kind">${esc(it.kind)}</span>` : "")
      + (it.sub ? `<span class="pal-sub">${esc(it.sub)}</span>` : "")
      + `</button>`;
  }
  list.innerHTML = out;
  /* 键盘移动后把当前项滚进可视区；列表最多几十项，全量重绘足够便宜 */
  const cur = list.querySelector ? list.querySelector(".pal-item.active") as HTMLElement | null : null;
  if (cur && cur.scrollIntoView) { try { cur.scrollIntoView({ block: "nearest" }); } catch (e) {} }
}

function refresh(): void {
  const inp = $<HTMLInputElement>("palInput");
  items = buildItems(inp ? inp.value.trim() : "");
  active = 0;
  render();
}

function runItem(i: number): void {
  const it = items[i];
  if (!it) return;
  closePalette();
  it.run();
}

function move(d: number): void {
  if (!items.length) return;
  active = (active + d + items.length) % items.length;
  render();
}

function init(): void {
  if (inited) return;
  inited = true;
  const el = $("palette");
  if (!el || !el.addEventListener) return;
  const icon = $("palIcon");
  if (icon) icon.innerHTML = ICON_SEARCH;
  el.addEventListener("click", ev => {
    const t = ev.target as HTMLElement;
    if (t.closest && t.closest("[data-pal-close]")) { closePalette(); return; }
    const item = t.closest ? t.closest("[data-pal]") as HTMLElement | null : null;
    if (item) runItem(Number(item.dataset.pal));
  });
  const inp = $<HTMLInputElement>("palInput");
  if (!inp || !inp.addEventListener) return;
  inp.addEventListener("input", refresh);
  inp.addEventListener("keydown", ev => {
    if (ev.key === "ArrowDown") { ev.preventDefault(); move(1); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); move(-1); }
    else if (ev.key === "Enter") { ev.preventDefault(); runItem(active); }
  });
}

/** 打开面板；已打开时只更新查询并把焦点放回输入框。 */
export function openPalette(q = ""): void {
  init();
  const el = $("palette");
  if (!el) return;
  const inp = $<HTMLInputElement>("palInput");
  if (open) {
    if (inp) { inp.value = q; inp.select(); }
    refresh();
    return;
  }
  open = true;
  lastFocus = document.activeElement as HTMLElement | null;
  el.setAttribute("aria-hidden", "false");
  setModalLayer("palette", el, true, { order: 70, close: closePalette });
  if (inp) inp.value = q;
  refresh();
  if (inp && inp.focus) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 0);
}

export function closePalette(): void {
  if (!open) return;
  open = false;
  const el = $("palette");
  if (el) {
    el.setAttribute("aria-hidden", "true");
    setModalLayer("palette", el, false, { order: 70, close: closePalette });
  }
  const f = lastFocus;
  lastFocus = null;
  if (f && f.focus) { try { f.focus(); } catch (e) {} }
}
