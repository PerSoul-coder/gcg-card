/* 能力层回归：SearchProvider 注册表 / 命名视图 spec / 缺卡总账。
 * 这些能力不依赖浏览器 DOM 的具体样式，测的是「注册、合并、序列化、应用」的契约。 */
import { createTest } from "./_env.mjs";

const t = createTest();
const { assert } = t;

const harness = `
return (async () => {
  await ensureData();

  /* ===== 1. SearchProvider：优先级 / 去重 / 空态 / 单 provider 容错 ===== */
  clearSearchProviders();
  let ran = "";
  const hit = (key, label, group) => ({ key, group, label, run: () => { ran = label; } });
  registerSearchProvider({
    id: "a", group: "测试", priority: 1,
    search: q => [hit("same", "A:" + q, "测试")],
    empty: () => [hit("empty:a", "空 A", "测试")],
  });
  registerSearchProvider({
    id: "b", group: "测试", priority: 2,
    search: q => [hit("same", "B:" + q, "测试"), hit("b2", "B2", "测试")],
    empty: () => [hit("empty:b", "空 B", "测试")],
  });
  registerSearchProvider({ id: "bad", group: "测试", priority: 3, search: () => { throw new Error("provider boom"); } });
  const hitList = searchAllProviders("x", { limitPer: 5, total: 10 });
  assert(hitList.length === 2 && hitList[0].label === "A:x" && hitList[1].label === "B2", "provider 按优先级合并 + key 去重 + 跳过异常 provider");
  hitList[0].run();
  assert(ran === "A:x", "SearchItem.run 指向原 provider 的动作");
  const empty = searchAllProviders("", { limitPer: 5, total: 10 });
  assert(empty.length === 2 && empty.map(x => x.label).join("|") === "空 A|空 B", "空态只聚合带 empty() 的 provider");
  clearSearchProviders();
  assert(searchAllProviders("x").length === 0, "注销后 provider 清空");

  /* ===== 2. SavedView：capture → apply 往返 / URL 编码 ===== */
  setShowFavsOnly(true);
  setShowOwnedOnly(false);
  setBrowseAsOf("v5.0.0");
  browseState.el = "CRYO";
  browseState.sort = "cost";
  browseState.dir = -1;
  searchState.q = "测试词";
  const spec = captureViewSpec();
  assert(spec.f === true && spec.a === "v5.0.0" && spec.filters.el === "CRYO" && spec.q === "测试词", "captureViewSpec 收集模式 / 时间机器 / 维度 / 检索词");
  setShowFavsOnly(false);
  setBrowseAsOf("");
  browseState.el = "";
  browseState.sort = "name";
  browseState.dir = 1;
  searchState.q = "";
  assert(applyViewSpec(spec) && showFavsOnly === true && browseAsOf === "v5.0.0" && browseState.el === "CRYO" && browseState.sort === "cost" && browseState.dir === -1 && searchState.q === "测试词",
    "applyViewSpec 恢复全部可分享状态");
  const vh = viewHash();
  const parsed = parseViewHash(vh);
  assert(parsed && parsed.filters.el === "CRYO" && parsed.a === "v5.0.0" && parsed.q === "测试词", "#v= 编解码往返");
  assert(parseViewHash("#v=%7B%zz") === null, "坏 #v= 链接返回 null 而不是抛错");

  /* ===== 3. 命名视图 CRUD ===== */
  loadSavedViews();
  const before = savedViews().length;
  const saved = saveCurrentView("测试视图");
  assert(saved && savedViews().some(v => v.id === saved.id && v.name === "测试视图"), "保存命名视图");
  const again = saveCurrentView("另一个名字");
  assert(again && again.id === saved.id && again.name === "另一个名字", "相同 spec 保存会更新原名而不是重复");
  assert(deleteSavedView(saved.id) && !savedViews().some(v => v.id === saved.id), "删除命名视图");
  assert(savedViews().length === before, "视图 CRUD 收尾");

  /* ===== 4. 缺卡总账：至少能对空拥有状态返回空数组 ===== */
  clearOwned();
  assert(Array.isArray(missingLedger()) && missingLedger().length === 0, "未标记拥有时缺卡总账为空（不 nag）");
  clearOwned();
  setShowFavsOnly(false); setBrowseAsOf(""); searchState.q = ""; browseState.el = ""; browseState.sort = "name"; browseState.dir = 1;
})();
`;

await t.run(harness);
t.finish();
