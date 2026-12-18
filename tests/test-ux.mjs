/* 交互底座回归：个人数据版本广播 / 缓存、全局撤销、活动牌组投影同步、规则感知换牌、动态指令。
 * 这些能力横跨多个模块；断言都打在公开函数与状态上，不依赖真实浏览器渲染。 */
import { createTest } from "./_env.mjs";

const t = createTest();
const { assert } = t;

const harness = `
return (async () => {
  await ensureData();
  loadDraft(); loadFavs(); loadOwned(); loadMatches();
  clearUndo();

  /* ===== 1. 个人数据版本 / 广播 / 缓存 ===== */
  const revDecks = personalRev("decks"), revOwned = personalRev("owned"), revFavs = personalRev("favs");
  const seen = [];
  const off = subscribePersonal(c => seen.push(c.scope));
  const nd = newDeck("同步测试牌组");
  assert(personalRev("decks") > revDecks && seen.includes("decks"), "store：新牌组写入触发 decks 版本与广播");
  assert(JSON.parse(localStorage.getItem("gi-viewer-decks") || "[]").some(d => d.id === nd.id), "新牌组立即落盘（刷新不丢）");
  assert(Number(localStorage.getItem("gi-viewer-active-deck")) === nd.id, "活动牌组 id 持久化");
  const dupOk = duplicateDeck(nd.id);
  const dupDeck = activeDeck();
  assert(dupOk && dupDeck && dupDeck.id !== nd.id, "复制牌组创建副本并设为活动");
  assert(JSON.parse(localStorage.getItem("gi-viewer-decks") || "[]").some(d => d.id === dupDeck.id), "副本立即落盘（修复刷新丢失）");
  setActiveDeckById(nd.id);
  const wantActive = activeDeckId;
  loadDecks();
  assert(activeDeckId === wantActive, "loadDecks 恢复上次活动牌组选择");
  syncFromActive();

  let computes = 0;
  const memoVal = () => memoPersonal("ux.test.memo", ["owned"], () => ++computes);
  const v1 = memoVal(), v2 = memoVal();
  toggleOwned(1101);
  const v3 = memoVal();
  assert(v1 === 1 && v2 === 1 && v3 === 2 && personalRev("owned") > revOwned && seen.includes("owned"),
    "memoPersonal 同版本命中、依赖域变化后失效；拥有变化触发广播");
  toggleFav(1101);
  assert(personalRev("favs") > revFavs && seen.includes("favs"), "store：收藏变化广播");
  off();
  clearOwned();
  if (isFav(1101)) toggleFav(1101);

  /* ===== 2. 撤销栈：后进先出 / 旧提示不能越过新操作 ===== */
  clearUndo();
  const ran = [];
  const recA = pushUndo("A", () => ran.push("A"));
  const recB = pushUndo("B", () => ran.push("B"));
  assert(!undoRecord(recA), "撤销非栈顶记录被拒绝（避免覆盖后续操作）");
  const u1 = undoLast(), u2 = undoLast();
  assert(u1 && u2 && ran.join(",") === "B,A", "undoLast 后进先出执行");
  assert(undoLast() === null, "空撤销栈返回 null");
  assert(recB && recA && recB.id !== recA.id, "撤销记录有独立 id");

  /* ===== 3. 投影一致 + 活动牌组实时同步 ===== */
  await decodeAndRender(SAMPLE, { noHash: true, noHistory: true });
  assert(state.currentSource === "share" && state.current && state.current.chars.length === 3, "分享码解析成功并标记来源 share");
  const projected = projectDeck(state.current.charIds, state.current.cardIds, state.current.code);
  assert(projected.order.join("|") === state.current.order.join("|") &&
    projected.cardIds.length === state.current.cardIds.length &&
    projected.groups[projected.order[0]].length === state.current.groups[state.current.order[0]].length,
    "projectDeck 与分享码解析投影一致");
  const shareIdsBefore = state.current.cardIds.slice();

  clearUndo();
  draftLoadCurrent();
  assert(state.currentSource === "deck" && state.currentDeckId === activeDeckId && draftTotal() === 30,
    "载入当前牌组：视图绑定活动牌组且展示完整");
  const firstCard = draft.cards.keys().next().value;
  const firstCount = draft.cards.get(firstCard) || 0;
  draftRemoveCard(firstCard);
  assert(!state.current || !state.current.cardIds.includes(firstCard), "编辑活动牌组后卡面 / 列表投影即时同步（移除即消失）");
  const undone = undoLast();
  assert(!!undone && (draft.cards.get(firstCard) || 0) === firstCount && state.current && state.current.cardIds.length === 30,
    "移出卡牌可撤销并恢复展示投影");

  /* 查看外部分享码时编辑个人草稿，不覆盖外部分享视图 */
  await decodeAndRender(SAMPLE, { noHash: true, noHistory: true });
  const shareCode = state.current.code;
  draftRemoveCard(firstCard);
  assert(state.current && state.current.code === shareCode && state.current.cardIds.join(",") === shareIdsBefore.join(","),
    "source=share 时编辑个人牌组不覆盖外部分享视图");
  undoLast();

  /* 切换 / 新建 / 导入牌组后，展示投影跟随活动牌组 */
  const second = newDeck("第二套");
  syncFromActive();
  draft.chars = [1101, 1102, 1103];
  draft.cards = new Map([[1104, 2]]);
  saveDraft();
  assert(state.currentSource === "deck" && state.current && state.current.charIds.length === 3 && state.current.cardIds.length === 2,
    "新建并编辑活动牌组后展示投影跟随（不再停在上一套牌组）");
  draftClear();
  assert(draft.chars.length === 0 && draft.cards.size === 0, "清空牌组生效");
  const clearUndoRec = undoLast();
  assert(!!clearUndoRec && draft.chars.length === 3 && (draft.cards.get(1104) || 0) === 2, "清空牌组可撤销恢复");
  const secondId = activeDeckId;
  deleteDeckById(secondId);
  assert(!decks.some(d => d.id === secondId), "删除牌组生效");
  const delRec = undoLast();
  assert(!!delRec && decks.some(d => d.id === secondId) && activeDeckId === secondId && draft.chars.length === 3,
    "删除牌组可撤销恢复（含活动牌组与内容）");

  /* ===== 4. 规则感知换牌候选 ===== */
  clearUndo();
  await decodeAndRender(SAMPLE, { noHash: true, noHistory: true });
  draftLoadCurrent();
  clearOwned();
  const fromId = draft.cards.keys().next().value;
  const cands = replacementCandidates(fromId, draft, { limit: 3 });
  assert(cands.length > 0, "换牌候选：给定牌组中的行动牌存在规则合法候选（" + cands.length + " 个）");
  assert(cands.every(c => c.id !== fromId && recordOfId(c.id) && recordOfId(c.id).share != null && c.name && c.meta),
    "换牌候选：可构筑、排除自身、带读数与名称");
  const beforeCards = JSON.stringify([...draft.cards]);
  const beforeProblems = deckProblems().map(p => p.text).sort().join("|");
  const swapped = draftSwapCard(fromId, cands[0].id);
  assert(swapped, "换入候选成功：可用 swap 应用");
  assert(draftTotal() === 30 && (draft.cards.get(cands[0].id) || 0) >= 1, "换牌后行动牌总数保持 30");
  assert(deckProblems().map(p => p.text).sort().join("|") === beforeProblems, "换牌后不新增构筑硬错误");
  assert(JSON.stringify([...draft.cards]) !== beforeCards, "换牌确实改变牌组内容");
  const swapUndo = undoLast();
  assert(!!swapUndo && JSON.stringify([...draft.cards]) === beforeCards, "换牌可撤销恢复原牌组");
  assert(draftSwapCard(fromId, fromId) === false, "同卡替换被拒绝");

  /* 拥有状态参与候选排序并可从缺卡目标生成建议 */
  const ownedPick = pool.find(x => x.kind === "card" && x.share != null && x.id !== fromId);
  addOwned([ownedPick.id]);
  const cs2 = replacementCandidates(fromId, draft, { limit: 8 });
  assert(cs2.every(c => c.owned === isOwned(c.id)), "换牌候选带正确拥有标记");
  const targets = replacementTargets(draft, { ver: "", limitTargets: 3, limitCandidates: 2 });
  assert(Array.isArray(targets) && targets.length >= 1 && targets.every(t => t.candidates.length >= 1 && t.candidates.length <= 2),
    "换牌目标：由医生问题 / 缺卡生成候选列表");
  assert(targets.every(t => recordOfId(t.removeId) && t.candidates.every(c => c.id !== t.removeId)),
    "换牌目标：候选合法且不回换自身");
  clearOwned();

  /* ===== 5. 动态指令源 ===== */
  let dynN = 0;
  setPaletteActions(() => [{ group: "当前", label: "动态动作 " + (++dynN), hint: "测试", run: () => {} }]);
  const a1 = paletteActionsFor("", 5), a2 = paletteActionsFor("", 5);
  assert(a1.length === 1 && a1[0].label === "动态动作 1" && a2[0].label === "动态动作 2",
    "setPaletteActions 接受函数：每次查询实时求值（上下文动作可随状态变化）");
  setPaletteActions([]);

  /* 收尾 */
  clearOwned(); clearUndo();
})();
`;

await t.run(harness);
t.finish();
