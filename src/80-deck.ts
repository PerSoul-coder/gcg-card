/* 80-deck.ts —— 牌组草稿：增删、份数上限、持久化与分享码生成。 */
import { costText, deckReqMet, reqGapText } from "./30-deps";
import { recordOfId, shareOfId, isCharId } from "./data/records";
import { $ } from "./core/dom";
import { decodeRaw, encodeRaw } from "./10-codec";
import { syncCurrentFromActive, syncTileQty } from "./85-views";
import { addFavs, favs } from "./45-pool";
import { state } from "./data/state";
import { deckAnalysis, replacementTargets } from "./82-doctor";
import { openTermName } from "./90-detail";
import { STORAGE_KEYS, imgIcon, eleIcon, ICON_X, ICON_PLUS, ICON_STAR } from "./core/resources";
import { esc, toast } from "./core/dom";
import { registerLayer, setModalLayer } from "./core/layers";
import { recordUndo } from "./core/undo";
import { bumpPersonal } from "./core/store";

import { historyVersions } from "./data/history";
import { addOwned, isOwned, owned, removeOwned } from "./data/ownership";
import { addMatches, matches } from "./data/matches";
import { nearestDecks, pairsOf, squareDecks, squareMeta } from "./data/community";
import type { Deck, Draft, MatchRecord } from "./types";
import { termEntries } from "./40-concepts";

/* 牌组医生的版本校验目标：空串 = 最新版本；面板下拉切换，只影响医生这一块 */
let anaVer = "";
/** 设置牌组医生的校验版本（面板下拉与测试共用入口）。 */
export function setAnaVer(v: string): void { anaVer = v || ""; }

/* ---------- 牌组：多牌组存储 + 草稿门面 ----------
   decks: [{id, name, chars:[], cards:[[id,count]], updatedAt}]，持久化于 localStorage。
   draft 是"当前活动牌组"的内存门面——draftAdd / draftEncode 等旧接口全部保留，
   底层改为读写活动牌组，任何变更即同步落盘。旧版单草稿（gi-viewer-draft）首次启动自动迁移。 */
const draft: Draft = { chars: [], cards: new Map() };  /* chars: id[]；cards: id→count */
let decks: Deck[] = [];
let activeDeckId: number | null = null;
let deckRenameId: number | null = null;
let deckNoteId: number | null = null;
/* 存储结构单点消毒：loadDecks 的逐条体检与 newDeck/duplicateDeck 的构造都走这里，
   字段增补（note/core…）只改这一个函数。不合格的条目整条丢弃（对齐 favs/recent 口径）。 */
function normalizeDeck(raw: unknown): Deck | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Deck>;
  if (!Number.isFinite(r.id) || !Array.isArray(r.chars) || !Array.isArray(r.cards)) return null;
  const d: Deck = {
    v: 2,
    id: r.id as number,
    name: typeof r.name === "string" && r.name ? r.name : "牌组",
    chars: r.chars.map(Number).filter((n): n is number => Number.isFinite(n)),
    cards: r.cards
      .map(p => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : null))
      .filter((p): p is [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1])),
    updatedAt: Number.isFinite(r.updatedAt) ? r.updatedAt as number : Date.now(),
  };
  if (typeof r.note === "string" && r.note) d.note = r.note;
  if (Array.isArray(r.core)) d.core = r.core.map(Number).filter((n): n is number => Number.isFinite(n));
  if (Array.isArray(r.revisions)) {
    d.revisions = r.revisions.filter(v => v && Number.isFinite(v.at) && Array.isArray(v.chars) && Array.isArray(v.cards))
      .slice(0, 8).map(v => ({
        at: Number(v.at),
        chars: (v.chars || []).map(Number).filter((n): n is number => Number.isFinite(n)),
        cards: (v.cards || []).map(p => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : null))
          .filter((p): p is [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1])),
      }));
  }
  return d;
}
function loadDecks() {
  decks = [];
  activeDeckId = null;
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEYS.decks) || "null");
    if (Array.isArray(d)) {
      for (const x of d as unknown[]) {
        const nd = normalizeDeck(x);
        if (nd) decks.push(nd);
      }
    }
  } catch (e) { decks = []; }
  /* 活动牌组也要恢复：旧实现只存 decks，刷新后永远跳回第一套 */
  try {
    const aid = Number(localStorage.getItem(STORAGE_KEYS.activeDeck) || "");
    if (Number.isFinite(aid) && decks.some(d => d.id === aid)) activeDeckId = aid;
  } catch (e) { /* 忽略损坏的偏好 */ }
}
function saveDecks() {
  try {
    localStorage.setItem(STORAGE_KEYS.decks, JSON.stringify(decks));
    localStorage.setItem(STORAGE_KEYS.activeDeck, activeDeckId == null ? "" : String(activeDeckId));
  } catch (e) {}
  bumpPersonal("decks");
}
function activeDeck() { return decks.find(d => d.id === activeDeckId) || null; }
let deckSeq = 0;
function newDeck(name?: string): Deck {
  /* id 带序号后缀：同一毫秒连建多个牌组也不会碰撞 */
  const d: Deck = { v: 2, id: Date.now() * 1000 + (deckSeq++ % 1000), name: name || `牌组 ${decks.length + 1}`, chars: [], cards: [], updatedAt: Date.now() };
  decks.unshift(d); activeDeckId = d.id; saveDecks(); return d;
}

/* ---------- 牌组的增删改（原先散落在入口的点击处理里） ----------
   这些操作要读写 decks / activeDeckId / deckRenameId 三个模块内部状态，
   放在入口会迫使状态对外暴露；收回到这里，入口只负责分发意图。 */

/** 切换活动牌组，并把内容同步到 draft 门面。 */
export function selectDeck(id) {
  activeDeckId = id;
  syncFromActive();
}

/** 进入重命名态并聚焦输入框。 */
export function beginRenameDeck(id) {
  deckRenameId = id;
  renderDraftPanel();
  const inp = $("draftPanel").querySelector(".dk-rename") as HTMLInputElement | null;
  if (inp) { inp.focus(); inp.select(); }
}

/** 复制牌组：角色数组、卡牌计数、备注与核心牌都是深拷贝，改副本不影响原牌组。 */
export function duplicateDeck(id) {
  const src = decks.find(d => d.id === id);
  if (!src) return false;
  const d = newDeck(src.name + " 副本");
  d.chars = [...src.chars];
  d.cards = src.cards.map(([cardId, c]) => [cardId, c]);
  if (src.note) d.note = src.note;
  if (src.core) d.core = [...src.core];
  saveDecks();
  syncFromActive(); renderDraft(); renderDraftPanel();
  return true;
}

/** 删除牌组；删到空时自动补一个空牌组，避免界面失去活动牌组。可撤销。 */
export function deleteDeckById(id, opts: { silent?: boolean } = {}) {
  const idx = decks.findIndex(d => d.id === id);
  if (idx < 0) return false;
  const removed = decks[idx];
  const prevActive = activeDeckId;
  const wasActive = prevActive === id;
  let autoId: number | null = null;
  decks = decks.filter(d => d.id !== id);
  if (!decks.length) autoId = newDeck().id;
  else if (wasActive) activeDeckId = decks[0].id;
  saveDecks(); syncFromActive(); renderDraft(); renderDraftPanel();
  if (!opts.silent) {
    recordUndo("牌组已删除", "删除牌组", () => {
      if (autoId != null) decks = decks.filter(d => d.id !== autoId);
      if (!decks.some(d => d.id === removed.id)) decks.splice(Math.min(idx, decks.length), 0, removed);
      activeDeckId = wasActive ? removed.id : (prevActive != null && decks.some(d => d.id === prevActive) ? prevActive : decks[0]?.id ?? null);
      saveDecks(); syncFromActive(); renderDraft(); renderDraftPanel();
    });
  }
  return true;
}
/* 活动牌组 → draft 门面；同时把当前展示牌组绑定到活动牌组（source=deck）。 */
function syncFromActive() {
  const a = activeDeck();
  draft.chars = a ? [...a.chars] : [];
  draft.cards = new Map(a ? a.cards.map(([id, c]) => [Number(id), c]) : []);
  state.currentSource = "deck";
  state.currentDeckId = activeDeckId;
  syncCurrentFromActive();
}
/* draft 门面 → 活动牌组并持久化（替代旧 saveDraft 语义）。
   每次真正改内容前留一份快照；连续点加号最多 8 份，够回看最近几次编辑，
   不会把每次输入都写成无限历史。 */
function sameDeckContent(a: Deck, chars: number[], cards: Array<[number, number]>): boolean {
  if (a.chars.length !== chars.length || a.cards.length !== cards.length) return false;
  for (let i = 0; i < chars.length; i++) if (a.chars[i] !== chars[i]) return false;
  for (let i = 0; i < cards.length; i++) if (a.cards[i][0] !== cards[i][0] || a.cards[i][1] !== cards[i][1]) return false;
  return true;
}
function saveDraft() {
  const a = activeDeck();
  if (a) {
    const nextChars = [...draft.chars];
    const nextCards = [...draft.cards].map(([id, c]) => [id, c] as [number, number]);
    if (!sameDeckContent(a, nextChars, nextCards)) {
      const revs = a.revisions ? [...a.revisions] : [];
      revs.unshift({ at: Date.now(), chars: [...a.chars], cards: a.cards.map(([id, c]) => [id, c]) });
      a.revisions = revs.slice(0, 8);
    }
    a.chars = nextChars;
    a.cards = nextCards;
    a.updatedAt = Date.now();
  }
  saveDecks();
  /* 只有当前展示绑定在个人牌组上（或还没有展示牌组）时才同步卡面/列表；
     正在看别人分享码时编辑自己的牌组不覆盖外部分享视图。 */
  if (state.currentSource === "deck" || !state.current) syncCurrentFromActive();
}
/** 牌组内容快照：撤销闭包只恢复指定牌组，不依赖“撤销时谁是活动牌组”。 */
interface DeckContent { chars: number[]; cards: Array<[number, number]> }
function contentOf(d: { chars: number[]; cards: Array<[number, number]> }): DeckContent {
  return { chars: [...d.chars], cards: d.cards.map(([id, c]) => [Number(id), Number(c)] as [number, number]) };
}
function activeContent(): { deckId: number | null; content: DeckContent } | null {
  const d = activeDeck();
  return d ? { deckId: d.id, content: contentOf(d) } : null;
}
/** 把内容写回指定牌组并刷新活动门面 / 展示投影 / 面板（撤销与交换共用）。 */
function applyDeckContent(deckId: number | null, content: DeckContent): boolean {
  const d = deckId == null ? null : decks.find(x => x.id === deckId);
  if (!d) return false;
  d.chars = [...content.chars];
  d.cards = content.cards.map(([id, c]) => [id, c]);
  d.updatedAt = Date.now();
  saveDecks();
  if (activeDeckId === d.id) {
    draft.chars = [...d.chars];
    draft.cards = new Map(d.cards.map(([id, c]) => [Number(id), c]));
    if (state.currentSource === "deck" || !state.current) syncCurrentFromActive();
  }
  renderDraft(); renderDraftPanel();
  return true;
}
function deckErrorSet(list: Array<{ text: string; ids: number[] }>): Set<string> {
  return new Set(list.map(x => x.text));
}
/** 恢复牌组快照：当前内容先作为一条新快照保留，恢复本身也可撤销。 */
export function restoreDeckRevision(id: number, at: number): boolean {
  const d = decks.find(x => x.id === id);
  const rev = d && (d.revisions || []).find(x => x.at === at);
  if (!d || !rev || !rev.chars.length && !rev.cards.length) return false;
  const before = contentOf(d);
  const revs = d.revisions ? [...d.revisions] : [];
  revs.unshift({ at: Date.now(), chars: [...d.chars], cards: d.cards.map(([cid, c]) => [cid, c]) });
  d.revisions = revs.slice(0, 8);
  d.chars = [...rev.chars];
  d.cards = rev.cards.map(([cid, c]) => [cid, c]);
  d.updatedAt = Date.now();
  saveDecks(); syncFromActive(); renderDraft(); renderDraftPanel();
  recordUndo("已恢复到该历史版本", "恢复历史版本", () => { applyDeckContent(id, before); });
  return true;
}
/* 恢复：读 decks；没有则迁移旧版单草稿；仍没有则建一个空牌组 */
function loadDraft() {
  loadDecks();
  let migrated = false;
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEYS.draft) || "null");
    /* 旧版单草稿只在没有任何有内容的牌组时迁移：新版本启动会自动存一个空牌组，
       不能因为这条空占位就把旧用户的草稿丢掉。 */
    const emptyAll = decks.every(x => !x.chars.length && !x.cards.length);
    if (d && Array.isArray(d.chars) && d.cards && typeof d.cards === "object" && (decks.length === 0 || emptyAll)) {
      const m = decks.length ? decks[0] : newDeck("我的牌组");
      if (decks.length) { m.name = "我的牌组"; activeDeckId = m.id; }
      m.chars = d.chars.filter(id => Number.isFinite(id));
      m.cards = Object.entries(d.cards as Record<string, number>)
        .map(([k, v]): [number, number] => [Number(k), Number(v)])
        .filter(([, v]) => Number.isFinite(v) && v > 0);
      m.updatedAt = Date.now();
      migrated = true;
      try { localStorage.removeItem(STORAGE_KEYS.draft); } catch (e) {}
    }
  } catch (e) {}
  if (!decks.length) newDeck();
  else if (!activeDeck()) activeDeckId = decks[0].id;
  if (migrated) saveDecks();
  syncFromActive();
}
/* 数据就绪后清理失效 id（数据版本更新导致旧卡不存在） */
function pruneDraft() {
  draft.chars = draft.chars.filter(id => isCharId(id));
  draft.cards = new Map([...draft.cards].filter(([id, v]) => !!recordOfId(id) && v > 0));
  saveDraft();
}
function draftTotal() { let n = 0; for (const v of draft.cards.values()) n += v; return n; }
/* 同名卡张数上限（唯一判定处）：秘传整套限 1 张，其余同名上限 2 张。
   之前 draftAdd / draftSetCount / deckProblems 各写了一遍同样的三元表达式，
   改一处漏两处时就会出现「管理面板能加到 2、详情只能加 1」这类不一致。 */
const COPY_LIMIT = 2, LEGEND_COPY_LIMIT = 1;
function copyLimit(idOrEnt) {
  const e = typeof idOrEnt === "object" ? idOrEnt : recordOfId(idOrEnt);
  return (e && (e.stats.tagsRaw || []).includes("GCG_TAG_LEGEND")) ? LEGEND_COPY_LIMIT : COPY_LIMIT;
}
function draftAdd(id) {
  let msg = "已加入当前牌组";
  if (isCharId(id)) {
    if (shareOfId(id) == null) { toast("该角色版本不可加入构筑", true); return; }
    if (draft.chars.includes(id)) { toast("该角色已在牌组中"); return; }
    if (draft.chars.length >= 3) { toast("角色槽已满（3 名）", true); return; }
    draft.chars.push(id);
    msg = `已加入角色「${recordOfId(id)?.name || id}」（${draft.chars.length}/3）`;
  } else if (!!recordOfId(id)) {
    if (shareOfId(id) == null) { toast("该版本不可加入构筑", true); return; }
    const e = recordOfId(id);
    if (!e) { toast("该卡牌不在卡池中", true); return; }
    /* 牌组构筑门槛：不满足「才能加入牌组」的条件时拒绝加入（与官方选卡一致），
       并说明缺什么——先提示而不是让用户生成分享码时才发现 */
    const bad = (e ? e.reqs.deck : []).find(r => !deckReqMet(r, draft.chars));
    if (bad) { toast(`「${e.name}」无法加入：${reqGapText(bad, draft.chars)}`, true); return; }
    const cur = draft.cards.get(id) || 0;
    const max = copyLimit(e);
    if (cur >= max) {
      toast(max === 1 ? `「${e.name}」是秘传牌，整套限 1 张` : `「${e.name}」同名卡最多 ${max} 张`, true);
      return;
    }
    if (draftTotal() >= 30) { toast("行动牌已满（30 张）", true); return; }
    const next = cur + 1;
    draft.cards.set(id, next);
    msg = `已加入「${e.name}」×${next}/${max}`;
  } else { toast("该卡牌不可加入牌组", true); return; }
  saveDraft(); renderDraft(); toast(msg);
}
function draftRemoveChar(id) {
  if (!draft.chars.includes(id)) return;
  const snap = activeContent();
  const name = recordOfId(id)?.name || String(id);
  draft.chars = draft.chars.filter(x => x !== id);
  saveDraft(); renderDraft();
  if (snap) recordUndo(`已移出角色「${name}」`, "移出角色", () => { applyDeckContent(snap.deckId, snap.content); });
}
function draftRemoveCard(id) {
  const oldN = draft.cards.get(id) || 0;
  if (!oldN) return;
  const snap = activeContent();
  const name = recordOfId(id)?.name || String(id);
  draft.cards.delete(id);
  saveDraft(); renderDraft();
  if (snap) recordUndo(oldN > 1 ? `已从当前牌组移出「${name}」×${oldN}` : `已从当前牌组移出「${name}」`, "移出卡牌", () => { applyDeckContent(snap.deckId, snap.content); });
}
function draftSetCount(id, d) {
  const cur = draft.cards.get(id) || 0, next = cur + d;
  const e = recordOfId(id);
  const max = copyLimit(e);
  if (next <= 0) draftRemoveCard(id);
  else if (next > max) return;
  else if (d > 0 && draftTotal() >= 30) { toast("行动牌已满（30 张）", true); return; }
  else {
    /* 加量同样过构筑门槛：中途换掉角色后，旧卡不应继续加量 */
    const bad = e ? (e ? e.reqs.deck : []).find(r => !deckReqMet(r, draft.chars)) : null;
    if (bad) { toast(`「${e?.name || id}」无法加入：${reqGapText(bad, draft.chars)}`, true); return; }
    draft.cards.set(id, next), saveDraft(), renderDraft();
  }
}
function draftClear() {
  const snap = activeContent();
  const had = draft.chars.length || draft.cards.size;
  draft.chars = []; draft.cards.clear(); saveDraft(); renderDraft();
  if (had && snap) recordUndo("当前牌组已清空", "清空牌组", () => { applyDeckContent(snap.deckId, snap.content); });
  else toast("当前牌组已清空");
}
/** 把当前解析 / 展示的牌组载入为活动牌组（可撤销：整体内容替换）。 */
function draftLoadCurrent() {
  if (!state.current) { toast("请先解析一个牌组", true); return; }
  const snap = activeContent();
  draft.chars = [...state.current!.charIds];
  draft.cards = new Map(state.current!.order.flatMap(t => state.current!.groups[t].map(x => [x.id, x.count])));
  state.currentSource = "deck";
  state.currentDeckId = activeDeckId;
  saveDraft(); renderDraft(); renderDraftPanel();
  if (snap) recordUndo("已载入当前牌组到活动牌组", "载入当前牌组", () => { applyDeckContent(snap.deckId, snap.content); });
  else toast("已载入当前牌组");
}
/** 规则感知换牌：从当前牌组移除一张 fromId，加入一张 toId（角色或行动牌须同类型）。
 *  保持总张数不变，并拒绝会产生新构筑错误 / 超限的替换；可撤销。 */
export function draftSwapCard(fromId: number, toId: number): boolean {
  fromId = Number(fromId); toId = Number(toId);
  if (fromId === toId) return false;
  const fromRec = recordOfId(fromId), toRec = recordOfId(toId);
  if (!fromRec || !toRec || toRec.share == null) { toast("目标卡不可加入牌组", true); return false; }
  const snap = activeContent();
  if (!snap) return false;
  const baseProblems = deckErrorSet(deckProblems());
  if (isCharId(fromId) || isCharId(toId)) {
    if (!isCharId(fromId) || !isCharId(toId)) { toast("只能同类型替换（角色换角色 / 行动牌换行动牌）", true); return false; }
    if (!draft.chars.includes(fromId)) return false;
    if (draft.chars.includes(toId)) { toast("该角色已在牌组中", true); return false; }
    const nextChars = draft.chars.map(id => id === fromId ? toId : id);
    const nextProblems = deckProblems({ chars: nextChars, cards: new Map(draft.cards) });
    const fresh = nextProblems.find(p => !baseProblems.has(p.text));
    if (fresh) { toast("不能换成该角色：" + fresh.text, true); return false; }
    draft.chars = nextChars;
  } else {
    if (!draft.cards.get(fromId)) return false;
    const max = copyLimit(toRec);
    const curTo = draft.cards.get(toId) || 0;
    if (curTo >= max) { toast(max === 1 ? `「${toRec.name}」是秘传牌，整套限 1 张` : `「${toRec.name}」同名卡最多 ${max} 张`, true); return false; }
    const bad = (toRec.reqs.deck || []).find(r => !deckReqMet(r, draft.chars));
    if (bad) { toast(`「${toRec.name}」无法加入：${reqGapText(bad, draft.chars)}`, true); return false; }
    const nextCards = new Map(draft.cards);
    const fromN = nextCards.get(fromId)!;
    if (fromN <= 1) nextCards.delete(fromId); else nextCards.set(fromId, fromN - 1);
    nextCards.set(toId, curTo + 1);
    const nextProblems = deckProblems({ chars: draft.chars, cards: nextCards });
    const fresh = nextProblems.find(p => !baseProblems.has(p.text));
    if (fresh) { toast("换牌会产生新的构筑问题：" + fresh.text, true); return false; }
    draft.cards.clear();
    for (const [k, v] of nextCards) draft.cards.set(k, v);
  }
  saveDraft(); renderDraft(); renderDraftPanel();
  recordUndo(`已把「${fromRec.name}」换成「${toRec.name}」`, "换牌", () => { applyDeckContent(snap.deckId, snap.content); });
  return true;
}
/* 构筑规则校验：生成分享码的硬性检查，也是管理面板里的实时提示。
   返回结构化条目：text 给人读；ids 是关联卡，供「点击违规定位到卡」用
   （全局计数类问题没有单卡可指，ids 为空 → 界面上不可点）。 */
function deckProblems(d: Draft = draft): Array<{ text: string; ids: number[] }> {
  const errs: Array<{ text: string; ids: number[] }> = [];
  const cardCount = [...d.cards.values()].reduce((a, c) => a + c, 0);
  if (d.chars.length !== 3) errs.push({ text: `需要 3 名角色（当前 ${d.chars.length}）`, ids: [] });
  /* 同一角色不能带两次：草稿添加与社区导入都走这条校验（官方规则如此） */
  if (new Set(d.chars).size !== d.chars.length) {
    const dup = d.chars.filter((id, i) => d.chars.indexOf(id) !== i);
    errs.push({ text: `角色不能重复（${dup.map(id => recordOfId(id)?.name || id).join("、")}）`, ids: dup });
  }
  if (cardCount !== 30) errs.push({ text: `需要 30 张行动牌（当前 ${cardCount}）`, ids: [] });
  const legend = [...d.cards].filter(([id]) => copyLimit(id) === 1);
  const legendCount = legend.reduce((a, [, c]) => a + c, 0);
  if (legendCount > 1) errs.push({ text: `秘传牌整套限 1 张（当前 ${legendCount}）`, ids: legend.map(([id]) => id) });
  const over = [...d.cards].filter(([id, c]) => c > copyLimit(id));
  if (over.length) errs.push({ text: `${over.length} 种卡牌超过同名上限（${over.map(([id]) => recordOfId(id)?.name || id).join("、")}）`, ids: over.map(([id]) => id) });
  /* 牌组限制（才能加入牌组的门槛）：当前 3 名角色是否满足每张卡的构筑依赖。
     同一缺口归并成一条，避免整齐的共鸣套刷出十几行重复提示。 */
  const byReq = new Map();
  for (const [id] of d.cards) {
    const e = recordOfId(id);
    if (!e) continue;
    for (const r of (e ? e.reqs.deck : [])) {
      if (deckReqMet(r, d.chars)) continue;
      const k = r.code + "|" + (r.tag || r.name || "");
      if (!byReq.has(k)) byReq.set(k, { req: r, names: [], ids: [] });
      const g = byReq.get(k);
      g.names.push(e.name);
      if (!g.ids.includes(id)) g.ids.push(id);
    }
  }
  for (const { req, names, ids } of byReq.values())
    errs.push({ text: `${reqGapText(req, d.chars)}——${names.join("、")}`, ids });
  return errs;
}
/* 加入前预检：详情页行动行下方提前说明「点了会发生什么」，避免加完才 toast 报错。
   只做确定性判断，不预测强度；返回 null 表示没有需要提示的阻碍。 */
export function draftAddPreview(id: number, d: Draft = draft): { level: "warn" | "block"; text: string } | null {
  const e = recordOfId(id);
  if (!e || e.share == null) return null;
  if (isCharId(id)) {
    if (d.chars.includes(id)) return null;
    if (d.chars.length >= 3) return { level: "block", text: "角色槽已满（3/3），需先移出一名角色" };
    return null;
  }
  const n = d.cards.get(id) || 0, max = copyLimit(e);
  if (n >= max) return { level: "block", text: max === 1 ? "这是秘传牌，整套限 1 张" : `同名卡已满 ${n}/${max}` };
  const total = [...d.cards.values()].reduce((a, c) => a + c, 0);
  if (total >= 30) return { level: "block", text: "行动牌已满（30/30），需先移出一张" };
  const bad = (e.reqs.deck || []).find(r => !deckReqMet(r, d.chars));
  if (bad) return { level: "block", text: "无法加入：" + reqGapText(bad, d.chars) };
  const countType = (type: string, tag: string) => [...d.cards].reduce((sum, [cid, c]) => {
    const r = recordOfId(cid);
    return sum + (r && (r.typeZh === type || (tag && r.stats.tagsRaw.includes(tag))) ? c : 0);
  }, 0);
  if (e.typeZh === "支援牌" && countType("支援牌", "") >= 4) return { level: "warn", text: "支援区已 4 张，加入后需要替换一张" };
  if (e.stats.tagsRaw.includes("GCG_TAG_WEAPON") && countType("", "GCG_TAG_WEAPON") >= 3) return { level: "warn", text: "武器位已 3 张，加入后需要替换一张" };
  if (e.stats.tagsRaw.includes("GCG_TAG_ARTIFACT") && countType("", "GCG_TAG_ARTIFACT") >= 3) return { level: "warn", text: "圣遗物位已 3 张，加入后需要替换一张" };
  return null;
}

/* 牌组医生（deckAnalysis）已独立到 82-doctor.ts：规则越加越多，不再和存储 / 面板混在一个文件里。 */
/* 生成分享码：格式硬校验（3 角色 + 30 张 + 秘传限 1 + 同名上限）→ 编码 → 解码自校验 */
function draftEncode() {
  const errs = deckProblems();
  if (errs.length) throw new Error(errs[0].text);
  const ids = [...draft.chars, ...[...draft.cards].flatMap(([id, c]) => Array(c).fill(id))];
  const shareIds = ids.map(id => {
    const s = shareOfId(id);
    if (s == null) throw new Error(`「${(recordOfId(id) || recordOfId(id))?.name || id}」无分享 id，不可生成分享码`);
    return s;
  });
  const code = encodeRaw(shareIds);
  if (JSON.stringify(decodeRaw(code)) !== JSON.stringify(shareIds)) throw new Error("编码自校验失败");
  return code;
}

/* ---------- 草稿栏与牌组管理面板 ---------- */
function renderDraft() {
  const bar = $("draftBar");
  /* 栏常驻显示：它是牌组管理器的唯一入口——空牌组时若整条隐藏，用户既看不到
     当前进度，也无从打开管理器新建/切换牌组 */
  bar.style.display = "flex";
  bar.innerHTML = `<span class="dbar-title">${esc(activeDeck()?.name || "牌组草稿")}</span>
      <span class="dbar-count">角色 <b>${draft.chars.length}</b>/3 · 行动牌 <b>${draftTotal()}</b>/30</span>
      <span class="dbar-acts">
        <button id="draftManage">管理 ▾</button>
        <button id="draftGen" class="primary">生成分享码</button>
      </span>`;
  /* 面板可见性与牌组是否为空无关：切换/新建空牌组时管理器应保持打开，
     否则用户点了「新建牌组」面板就消失，无法继续操作 */
  if ($("draftPanel").classList.contains("show")) renderDraftPanel();
  /* 卡库/检索瓦片上的「×n」跟着联动：否则加完第二张，瓦片还显示 ×1（或没有） */
  if (typeof syncTileQty === "function") syncTileQty();
}
function renderDraftPanel() {
  const slot = i => {
    const id = draft.chars[i];
    if (id == null) return `<div class="dslot empty"><span>空角色槽</span></div>`;
    const c = recordOfId(id);
    if (!c) return `<div class="dslot empty"><span>失效角色</span></div>`;
    const el = (c ? c.stats.element : "");
    return `<div class="dslot"><img src="${imgIcon(id)}" loading="lazy" decoding="async" alt="">
      <b>${el ? eleIcon(el) : ""}${esc(c.name)}</b><button data-rmc="${id}" title="移除">${ICON_X}</button></div>`;
  };
  /* 牌组列表：点击切换活动牌组；重命名/复制/删除逐项操作 */
  const deckList = decks.map(d => {
    const n = d.cards.reduce((s, [, c]) => s + c, 0);
    const avatars = d.chars.slice(0, 3).map(id => {
      const c = recordOfId(id);
      return c ? `<img class="dk-av" src="${imgIcon(id)}" alt="" title="${esc(c.name)}" loading="lazy">` : "";
    }).join("");
    const name = deckRenameId === d.id
      ? `<input class="dk-rename" data-dkren-input="${d.id}" value="${esc(d.name)}" maxlength="24">`
      : `<span class="dk-name">${esc(d.name)}</span>`;
    const noteLine = deckNoteId === d.id
      ? `<input class="dk-note" data-dknote-input="${d.id}" value="${esc(d.note || "")}" maxlength="120" placeholder="备注：对局思路 / 起手要素…">`
      : (d.note ? `<small class="dk-note-prev" title="${esc(d.note)}">${esc(d.note)}</small>` : "");
    return `<div class="dk-item${d.id === activeDeckId ? " active" : ""}" data-deck="${d.id}">
      <span class="dk-dot"></span>${avatars}
      <span class="dk-meta">${name}<small>${d.chars.length} 角色 · ${n} 行动牌 · ${new Date(d.updatedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })}</small>${noteLine}</span>
      <span class="dk-acts">
        <button data-dkren="${d.id}" title="重命名">✎</button>
        <button data-dknote="${d.id}" title="备注（对局思路 / 起手要素）">备注</button>
        <button data-dkcpy="${d.id}" title="复制为新牌组">⧉</button>
        <button data-dkdel="${d.id}" title="删除"${decks.length <= 1 ? " disabled" : ""}>${ICON_X}</button>
      </span></div>`;
  }).join("");
  const byType = {};
  for (const [id, count] of draft.cards) {
    const e = recordOfId(id);
    if (!e) continue;
    (byType[e.typeZh] ??= []).push({ id, count, name: e.name, cost: costText(e.stats.cost), el: (e ? e.stats.element : "") });
  }
  const order = ["装备牌", "支援牌", "事件牌"].filter(t => byType[t])
    .concat(Object.keys(byType).filter(t => !["装备牌", "支援牌", "事件牌"].includes(t)));
  const problems = deckProblems();
  const analysis = deckAnalysis(draft, anaVer);
  /* 三级提示：错误（按所选版本不合法）/ 警告（规则上会落空）/ 建议（容量与经济）。
     规则名能对上术语表才可点（打开概念页）；关联卡给「定位」 */
  const LV_ZH = { err: "错误", warn: "警告", info: "建议" };
  const issueHtml = i => `<div class="ana-item ${i.level}">
      <span class="ana-lv">${LV_ZH[i.level]}</span>
      <span class="ana-txt">${esc(i.text)}${i.rule && termEntries(i.rule).length ? `<button class="ana-rule" data-term="${esc(i.rule)}" title="查看「${esc(i.rule)}」的规则释义">${esc(i.rule)} ↗</button>` : ""}</span>
      ${i.ids.length ? `<button class="ana-go" data-vgoto="${i.ids.join(",")}" title="定位：打开第一张关联卡">定位</button>` : ""}
      ${i.ver ? `<span class="ana-tag">${esc(i.ver)}</span>` : ""}</div>`;
  const issues = analysis.issues.map(issueHtml).join("");
  /* 规则感知换牌建议：把「医生指出问题」接成「可以直接换哪张」。
     仅在通过硬规则 / 警告检查的候选上给出，绝不建议会造成新问题的替换。 */
  const swaps = replacementTargets(draft, { ver: anaVer, limitTargets: 3, limitCandidates: 3 });
  const swapHtml = swaps.length ? `<details class="ana-sug" open>
      <summary>换牌建议 <small>试算规则后的候选 · 换上不新增错误 / 警告</small></summary>
      ${swaps.map(t => `<div class="sug-target">
        <div class="sug-head"><b>${t.reason.startsWith("缺卡") ? "缺卡" : "问题"}「${esc(t.name)}」</b><small>${esc(t.reason)}</small></div>
        ${t.candidates.map(c => `<div class="sug-row">
          <button class="sug-name" data-vgoto="${c.id}" title="查看详情">${esc(c.name)}</button>
          <span class="sug-meta">${esc(c.meta)}</span>
          <span class="sug-why">${esc(c.why)}</span>
          <button class="lbtn sug-swap" data-sugfrom="${t.removeId}" data-sugto="${c.id}" title="把一张「${esc(t.name)}」换成「${esc(c.name)}」（可撤销）">换入</button>
        </div>`).join("")}
      </div>`).join("")}
      <div class="ana-hint">只按规则、费用、标签、效果摘要与拥有状态排序，不是强度评分；点「换入」可撤销。</div>
    </details>` : "";
  const stats = analysis.stats;
  const fxParts = [stats.maxHit ? `峰值伤害 ${stats.maxHit}` : "", stats.heals ? `治疗牌 ${stats.heals}` : "", stats.shields ? `护盾牌 ${stats.shields}` : ""].filter(Boolean);
  const anaStats = `平均 ${stats.avgDice.toFixed(2)} 骰 · 0 骰 ${stats.zeroCost} 张 · 战斗行动 ${stats.combatActions}/${stats.cardCount} · 支援 ${stats.support} · 武器 ${stats.weapons} · 圣遗物 ${stats.artifacts}${fxParts.length ? " · " + fxParts.join(" · ") : ""}`;
  /* 社区参照：把「样本热度」从详情页的孤立百分比，接成当前牌组能执行的下一步。
     只按角色与行动牌重合度排序，文案明确不是胜率；点击整行载入为可编辑副本。 */
  const sims = nearestDecks(draft.chars, [...draft.cards.keys()], 3);
  const simMeta = squareMeta();
  const simHtml = sims.length ? `<div class="ana-sim">
      <div class="ana-sim-head">社区参照 <small>角色 40% · 行动牌 60% 重合度${simMeta ? ` · ${simMeta.n} 套样本` : ""}</small></div>
      ${sims.map(n => {
        const pct = Math.round(n.score * 100);
        return `<div class="ana-sim-row">
          <button class="ana-sim-load" data-simload="${n.idx}" title="载入为新牌组副本：${esc(n.deck.t || "未命名")}">
            <b>${esc(n.deck.t || "未命名牌组")}</b><small>${esc(n.deck.u || "匿名")}</small>
          </button>
          <span class="ana-sim-score" title="相近度 ${pct}%：角色 ${n.charHits} 名、行动牌 ${n.cardHits} 张重合">${pct}%</span>
        </div>`;
      }).join("")}
      <div class="ana-hint">相近度不是胜率；点标题载入为副本，可继续在医生里对照调整。</div>
    </div>` : "";
  /* 版本校验下拉：36 个版本倒序，缺省按最新 */
  const vers = historyVersions();
  const verSel = vers.length
    ? `<select class="ana-versel" data-anaver title="按指定历史版本校验：该版本里是否已有这些牌">${["", ...vers.slice().reverse()].map(v => `<option value="${esc(v)}"${anaVer === v ? " selected" : ""}>${v ? "按 " + esc(v) + " 校验" : "按最新版本校验"}</option>`).join("")}</select>` : "";
  /* 缺卡清单：只在标记过「我的拥有」后才有意义（没标记过不 nag，只给一个入口） */
  const miss = analysis.missing;
  const ownAll = `<button class="lbtn" data-ana-own="1" title="把这套牌组里的全部角色与卡牌标记为已拥有">这套牌我都拥有</button>`;
  let missHtml = "";
  if (!owned.size) {
    missHtml = `<div class="ana-hint">${ICON_STAR} 在卡牌详情里点「拥有」标记游戏里已拿到的牌，这里会按获取方式列出还缺哪些牌。${ownAll}</div>`;
  } else if (!miss.length) {
    missHtml = `<div class="ana-ok">按「我的拥有」标记：这套牌组的牌都已拥有。</div>`;
  } else {
    const byKind = new Map<string, typeof miss>();
    for (const m of miss) (byKind.get(m.kind) || byKind.set(m.kind, []).get(m.kind)!).push(m);
    const groups = [...byKind.entries()].sort((a, b) => b[1].length - a[1].length);
    missHtml = `<details class="ana-miss"${miss.length <= 6 ? " open" : ""}><summary>缺卡清单 <b>${miss.length}</b> 种<span>${groups.map(([k, l]) => `${k} ${l.length}`).join(" · ")}</span></summary>
      ${groups.map(([k, l]) => `<div class="miss-kind"><b>${esc(k)}</b>${l.map(m => `<button class="miss-row" data-vgoto="${m.id}" title="查看获取方式与详情">
        <span class="miss-name">${esc(m.name)}${m.count > 1 ? `<i>×${m.count}</i>` : ""}</span><span class="miss-text">${esc(m.text || "获取方式未知")}</span></button>`).join("")}</div>`).join("")}
      <div class="miss-act">${ownAll}</div></details>`;
  }
  $("draftPanel").innerHTML = `
    <div class="dp-head"><b>牌组管理</b>
      <span class="dp-acts">
        <button id="draftNew">${ICON_PLUS} 新建牌组</button>
        <button id="draftLoad">载入当前牌组</button>
        <button id="draftClose">收起</button></span></div>
    <div class="dk-list">${deckList}</div>
    <div class="dp-head dp-sub"><b>正在编辑：${esc(activeDeck()?.name || "")}</b>
      <span class="dp-acts"><button id="draftClear">清空</button></span></div>
    ${(() => {
      const revs = activeDeck()?.revisions || [];
      if (!revs.length) return "";
      return `<details class="dk-revs"><summary>历史版本 <small>${revs.length}</small></summary>
        ${revs.map(r => `<div class="dk-rev-row"><span>${new Date(r.at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })}</span><small>${r.chars.length} 角色 · ${r.cards.reduce((a, [, n]) => a + n, 0)} 张</small><button class="lbtn" data-dkrev="${r.at}" title="恢复这次保存前的内容">恢复</button></div>`).join("")}
      </details>`;
    })()}
    <div class="dp-chars">${[0, 1, 2].map(slot).join("")}</div>
    ${order.map(t => `<div class="dp-type">${t}</div>` + byType[t].map(x => `
      <div class="dp-row"><span class="dp-name">${x.el ? eleIcon(x.el) : ""}${esc(x.name)}${owned.size && !isOwned(x.id) ? `<i class="dp-miss" title="尚未拥有（见下方缺卡清单）">缺</i>` : ""}</span><span class="dp-cost">${esc(x.cost || "—")}</span>
        <span class="dp-cnt"><button data-dec="${x.id}" title="减少一张">−</button><b>×${x.count}</b><button data-inc="${x.id}"${x.count >= copyLimit(x.id) ? " disabled" : ""} title="${x.count >= copyLimit(x.id) ? (copyLimit(x.id) === 1 ? "秘传牌整套限 1 张" : "同名卡上限 " + copyLimit(x.id) + " 张") : "再加一张"}">${ICON_PLUS}</button></span>
        <button class="dp-rm" data-rm="${x.id}" title="移除">${ICON_X}</button></div>`).join("")).join("") || `<div style="color:var(--dim);padding:10px 4px">行动牌为空——在卡库或检索中点击「＋」加入</div>`}
    <div class="dk-val${problems.length ? " err" : " ok"}">${problems.length
      ? problems.map(p => `<button class="val-item" data-vgoto="${p.ids.join(",")}"${p.ids.length ? ` title="点击定位（打开关联卡）"` : " disabled"}>⚠ ${esc(p.text)}</button>`).join("")
      : "✓ 符合构筑规则，可生成分享码"}</div>
    <div class="dk-ana">
      <div class="ana-head"><div class="dp-type">牌组医生</div>${verSel}</div>
      <div class="ana-stats">${esc(anaStats)}</div>
      ${issues || `<div class="ana-ok">按${anaVer ? esc(anaVer) : "最新版本"}未发现落空或超限的构筑问题。</div>`}
      ${swapHtml}
      ${missHtml}
      ${simHtml}
    </div>`;
}
/* 重命名提交：Enter / 失焦均提交，Esc 取消 */
function commitDeckRename(inp) {
  const id = Number(inp.dataset.dkrenInput);
  const d = decks.find(x => x.id === id);
  const v = (inp.value || "").trim();
  if (d && v) d.name = v.slice(0, 24);
  deckRenameId = null;
  saveDecks(); renderDraft(); renderDraftPanel();
}
/** 进入备注编辑态并聚焦输入框（交互契约与重命名完全同构）。 */
export function beginEditNote(id) {
  deckNoteId = id;
  renderDraftPanel();
  const inp = $("draftPanel").querySelector(".dk-note") as HTMLInputElement | null;
  if (inp) { inp.focus(); inp.select(); }
}
/** 备注提交：清空 = 删除备注字段（不落空串）。 */
function commitDeckNote(inp) {
  const id = Number(inp.dataset.dknoteInput);
  const d = decks.find(x => x.id === id);
  const v = (inp.value || "").trim();
  if (d) { if (v) d.note = v.slice(0, 120); else delete d.note; }
  deckNoteId = null;
  saveDecks(); renderDraft(); renderDraftPanel();
}
$("draftPanel").addEventListener("keydown", ev => {
  const noteInp = (ev.target as HTMLElement).closest("[data-dknote-input]") as HTMLInputElement | null;
  if (noteInp) {
    if (ev.key === "Enter") { commitDeckNote(noteInp); noteInp.blur(); }
    else if (ev.key === "Escape") { deckNoteId = null; renderDraftPanel(); ev.stopPropagation(); }
    return;
  }
  const inp = (ev.target as HTMLElement).closest("[data-dkren-input]") as HTMLInputElement | null;
  if (!inp) return;
  if (ev.key === "Enter") { commitDeckRename(inp); inp.blur(); }
  else if (ev.key === "Escape") {
    deckRenameId = null; renderDraftPanel();
    ev.stopPropagation();   /* 只取消重命名，不要连带关掉整个管理面板 */
  }
});
$("draftPanel").addEventListener("focusout", ev => {
  const t = ev.target as HTMLElement;
  const noteInp = t.closest ? t.closest("[data-dknote-input]") : null;
  if (noteInp) { commitDeckNote(noteInp); return; }
  const inp = t.closest ? t.closest("[data-dkren-input]") : null;
  if (inp) commitDeckRename(inp);
});
/* 牌组医生：版本校验下拉 / 「这套牌我都拥有」 */
$("draftPanel").addEventListener("change", ev => {
  const sel = (ev.target as HTMLElement).closest("[data-anaver]") as HTMLSelectElement | null;
  if (!sel) return;
  anaVer = sel.value || "";
  renderDraftPanel();
});
$("draftPanel").addEventListener("click", ev => {
  const termBtn = (ev.target as HTMLElement).closest(".ana-rule[data-term]") as HTMLElement | null;
  if (termBtn) {
    ev.stopPropagation();
    openTermName(termBtn.dataset.term || "");
    return;
  }
  if (!(ev.target as HTMLElement).closest("[data-ana-own]")) return;
  ev.stopPropagation();
  const ids = [...draft.cards.keys(), ...draft.chars];
  const newIds = ids.filter(id => !isOwned(id) && recordOfId(id)?.share != null);
  const n = ids.length ? addOwned(ids) : 0;
  renderDraftPanel();
  if (newIds.length) recordUndo(`已标记 ${n} 张为已拥有`, "标记整套牌为已拥有", () => { removeOwned(newIds); renderDraftPanel(); });
  else toast(ids.length ? "这套牌组的牌已全部标记为已拥有" : "当前牌组是空的，没有可标记的牌", !ids.length);
});
/* 换牌建议：「换入」把一张问题 / 缺卡换成候选（draftSwapCard 内部校验 + 可撤销） */
$("draftPanel").addEventListener("click", ev => {
  const btn = (ev.target as HTMLElement).closest("[data-sugto]") as HTMLElement | null;
  if (!btn) return;
  ev.stopPropagation();
  draftSwapCard(Number(btn.dataset.sugfrom), Number(btn.dataset.sugto));
});

/* ---------- 核心牌标记（属于活动牌组的构筑事实） ----------
   核心牌 = 这套牌的构筑依赖（少张数的解牌 / 唯一装备…），概览条列出
   「仅 1 张」提醒，导出与分享图随之携带。 */
export function toggleCore(id) {
  const d = activeDeck();
  if (!d) return false;
  const core = d.core ? [...d.core] : [];
  const i = core.indexOf(id);
  if (i >= 0) core.splice(i, 1); else core.push(id);
  if (core.length) d.core = core; else delete d.core;
  saveDecks();
  return i < 0;
}
export const isCore = (id) => !!activeDeck()?.core?.includes(id);
/* 备注按钮 → 编辑态（含阻止冒泡：不触发牌组切换） */
$("draftPanel").addEventListener("click", ev => {
  const b = (ev.target as HTMLElement).closest("[data-dknote]") as HTMLElement | null;
  if (!b) return;
  ev.stopPropagation();
  beginEditNote(Number(b.dataset.dknote));
});
/* 社区参照 → 载入为副本：与资料库「载入」共用 importDeckAs 的校验与提示 */
$("draftPanel").addEventListener("click", ev => {
  const btn = (ev.target as HTMLElement).closest("[data-simload]") as HTMLElement | null;
  if (!btn) return;
  ev.stopPropagation();
  const src = squareDecks()[Number(btn.dataset.simload)];
  if (!src) { toast("这套样本对不上当前数据，无法载入", true); return; }
  const deck = importDeckAs(src.t || "社区参照", src.c, pairsOf(src.a));
  if (deck) { renderDraftPanel(); toast(`已载入社区参照「${deck.name}」为副本`); }
});
/* 历史版本恢复：当前内容会先留一份快照，操作可再撤销 */
$("draftPanel").addEventListener("click", ev => {
  const btn = (ev.target as HTMLElement).closest("[data-dkrev]") as HTMLElement | null;
  if (!btn) return;
  ev.stopPropagation();
  const d = activeDeck();
  if (!d) return;
  if (restoreDeckRevision(d.id, Number(btn.dataset.dkrev))) { /* recordUndo 已给提示 */ }
  else toast("这个历史版本已失效", true);
});
/* 点击牌组项切换活动牌组（点在按钮/输入框上不切换） */
document.addEventListener("click", ev => {
  const item = (ev.target as HTMLElement).closest("[data-deck]");
  if (!item || (ev.target as HTMLElement).closest("button") || (ev.target as HTMLElement).closest("input")) return;
  setActiveDeckById(Number(item.dataset.deck));
});
/** 设为当前牌组：点击行与上下文菜单（93-contextmenu）共用的唯一入口。 */
export function setActiveDeckById(id: number): void {
  if (!decks.some(x => x.id === id) || id === activeDeckId) return;
  activeDeckId = id;
  saveDecks();
  syncFromActive(); renderDraft(); renderDraftPanel();
}

/* ---------- 牌组管理面板：开合集中在这里 ----------
   面板是可滚动的 60dvh 浮层，打开期间必须锁住文档滚动，否则在面板里滑到底
   滚动链会传给页面（表现为「滑动被背景捕捉」）。类名 + 层登记 + 锁同步
   收在 setModalLayer 一个函数里成对完成，开合点不可能漏掉任何一件。 */
const draftPanelEl = () => $("draftPanel");
const draftPanelOpen = () => !!(draftPanelEl() && draftPanelEl().classList.contains("show"));
export function openDraftPanel(): void {
  setModalLayer("draftPanel", draftPanelEl(), true, { order: 46, close: closeDraftPanel });
}
export function closeDraftPanel(): void {
  setModalLayer("draftPanel", draftPanelEl(), false, { order: 46, close: closeDraftPanel });
}
export function toggleDraftPanel(): void {
  if (draftPanelOpen()) closeDraftPanel(); else openDraftPanel();
}
/* 启动即登记：层表从引导起就完整（Esc 在首次开合前也认识这层）。
   open/close 里的 setModalLayer 以同一 spec 幂等覆盖，二者不冲突。 */
registerLayer({ id: "draftPanel", isOpen: draftPanelOpen, close: closeDraftPanel, order: 46, modal: true });

/* ---------- 备份与恢复 ----------
   localStorage 按 origin 隔离：从本地文件迁到托管站点（或换设备）时牌组不会跟
   过去——备份/恢复就是迁移路径。备份是自描述 JSON（牌组 + 收藏 + 拥有标记 + 对局记录）；
   恢复逐条走 normalizeDeck 同一单点消毒，id 相同视为同一套牌、updatedAt 新者胜，
   只增改不删除（非破坏性合并，无需预确认）。v1 备份（只有 decks/favs）照常可恢复。 */
const BACKUP_FORMAT = "gi-decks-backup";
interface DecksBackup { format: string; version: 2; exportedAt: string; decks: Deck[]; favs: number[]; owned: number[]; matches: MatchRecord[] }
function exportDecksBackup(): DecksBackup {
  return {
    format: BACKUP_FORMAT, version: 2, exportedAt: new Date().toISOString(),
    decks: decks.map(d => ({ ...d, chars: [...d.chars], cards: d.cards.map(p => [p[0], p[1]] as [number, number]), ...(d.core ? { core: [...d.core] } : {}) })),
    favs: [...favs],
    owned: [...owned],
    matches: matches.map(m => ({ ...m, chars: [...m.chars], opp: [...m.opp] })),
  };
}
function mergeDecksBackup(raw: unknown): { added: number; updated: number; kept: number; favsAdded: number; ownedAdded: number; matchesAdded: number; invalid: number } {
  const stat = { added: 0, updated: 0, kept: 0, favsAdded: 0, ownedAdded: 0, matchesAdded: 0, invalid: 0 };
  if (!raw || typeof raw !== "object") throw new Error("备份文件格式不对");
  const b = raw as Partial<DecksBackup>;
  if (b.format !== BACKUP_FORMAT || !Array.isArray(b.decks)) throw new Error("备份文件格式不对（期望 gi-decks-backup）");
  for (const x of b.decks) {
    const nd = normalizeDeck(x);
    if (!nd) { stat.invalid++; continue; }
    const cur = decks.find(d => d.id === nd.id);
    if (!cur) { decks.unshift(nd); stat.added++; }
    else if ((nd.updatedAt || 0) > (cur.updatedAt || 0)) { Object.assign(cur, nd); stat.updated++; }
    else stat.kept++;
  }
  if (Array.isArray(b.favs)) stat.favsAdded = addFavs(b.favs);
  if (Array.isArray(b.owned)) stat.ownedAdded = addOwned(b.owned);
  if (Array.isArray(b.matches)) stat.matchesAdded = addMatches(b.matches);
  saveDecks(); syncFromActive(); renderDraft();
  return stat;
}
/* ---------- 导入现成牌组（社区样本 / 经典参考）----------
 * 社区分享的牌组本身已经合法，不逐张过门槛；但数据版本可能不同——任何一张对不上
 * 当前数据（下架 / 不存在）就整包拒绝并说明，而不是导入一套缺牌的残局。 */
export function importDeckAs(name: string, chars: number[], cards: Array<[number, number]>): Deck | null {
  const ids = [...chars, ...cards.map(([id]) => id)];
  if (ids.some(id => shareOfId(id) == null)) { toast("这套牌组里有当前数据里不存在的牌，无法导入", true); return null; }
  const d = newDeck((name || "").trim().slice(0, 24) || "导入牌组");
  d.chars = chars.map(Number);
  d.cards = cards.map(([id, n]) => [Number(id), Math.max(1, Number(n) || 1)]);
  saveDecks(); syncFromActive(); renderDraft();
  const errs = deckProblems();
  if (errs.length) toast(`已导入，但有 ${errs.length} 条构筑校验未通过（见牌组管理）`, true);
  return d;
}
export { draft, decks, activeDeckId, deckRenameId, deckNoteId, loadDecks, saveDecks, activeDeck, deckSeq, newDeck, normalizeDeck, syncFromActive, saveDraft, loadDraft, pruneDraft, draftTotal, COPY_LIMIT, LEGEND_COPY_LIMIT, copyLimit, draftAdd, draftRemoveChar, draftRemoveCard, draftSetCount, draftClear, draftLoadCurrent, deckProblems, draftEncode, renderDraft, renderDraftPanel, commitDeckRename, exportDecksBackup, mergeDecksBackup };
