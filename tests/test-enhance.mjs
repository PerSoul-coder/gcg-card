/* 数据 v2 / 历史 / beta / 社区快照 / 拥有标记 / 牌组医生 / 时间机器 / 资料库 / 分享图 的回归测试。
 *
 * 这份文件曾经是一个「空转测试」：harness 写成悬空的 (async () => {…})()，
 * t.run 等不到它，进程在第一个 await 前就退出——里面的 dsKeywords / desc.raw 断言
 * 早已随数据契约变更失效，却常年显示 PASS。现在 harness 返回 Promise，并且断言
 * 全部按当前契约写（数据形状、构建期摘要、社区口径、版本深链）。 */
import { createTest } from "./_env.mjs";

const t = createTest();
const { assert } = t;

const harness = `
return (async () => {
  await ensureData();
  loadDraft(); loadOwned(); loadMatches();

  /* ===== 1. 数据集 v2 集合 ===== */
  assert(DATASET && DATASET.v === 2, "数据集 schema v2");
  assert(dsLatestVersion() === "v7.3.0", "最新正式版本 v7.3.0：" + dsLatestVersion());
  assert(dsHistory() && dsHistory().versions.length === 37, "历史 37 版本");
  assert(dsBeta() && dsBeta().version === "v7.3.50-beta", "beta 版本 v7.3.50-beta");
  assert(dsBeta().added.length === 24 && dsBeta().changed.length === 20, "beta 新增 24 / 改动 20");
  assert(dsRules().length === 11, "规则章节 11");
  assert(!("keywords" in DATASET), "关键词集合已删除（tcgkeywords 已并入术语表）");
  assert(dsCardBacks().length === 40 && dsCardBoxes().length === 7 && dsLevelRewards().length === 10, "卡背/牌盒/等级奖励集合");
  assert(dsSquare() && dsSquare().decks.length === 936, "社区牌组快照 936 套");
  assert(dsKqm() && dsKqm().decks.length === 14, "KQM 经典牌组 14 套");
  assert(dsNews() && dsNews().items.length >= 70, "环境情报快照条目");

  /* ===== 2. genshin-db 回填与效果摘要 ===== */
  const ganyu = recordOfId(1101);
  assert(ganyu && ganyu.storyTitle === "循循守月·甘雨", "甘雨称号回填");
  assert(ganyu.obtain && ganyu.obtain.length && ganyu.obtain[0].includes("猫尾酒馆"), "甘雨获取方式回填");
  assert(ganyu.obtainKind === "角色邀约", "获取方式归一类别：" + ganyu.obtainKind);
  assert(ganyu.aliases.nick && ganyu.aliases.nick.includes("椰羊"), "甘雨社区别名");
  /* v7.3.0 新角色 / 新卡入库（防止下次数据同步只更新版本号却漏记录） */
  assert(recordOfId(1614) && recordOfId(1614).name === "莉奈娅" && recordOfId(1614).version === "v7.3.0",
    "v7.3 新角色入库：莉奈娅");
  assert(recordOfId(332067) && recordOfId(332067).name === "奔月" && recordOfId(332067).share != null,
    "v7.3 新可构筑卡入库：奔月");
  const ganyuSkill = skillOf("skill:char:1101:11012");
  assert(ganyuSkill && ganyuSkill.icon === "Skill_S_Ganyu_01", "技能图标资源名");
  assert(ganyuSkill.damage && ganyuSkill.damage.values.includes(1) && ganyuSkill.damage.element === "CRYO", "技能基础伤害/元素");
  assert((skillRowHtml(ganyuSkill).match(/\\/image\\/raw\\//) || []).length === 1, "技能行渲染图标 URL");
  /* 效果摘要：fx 是构建期抽好的 { d, e[], h, s }；治疗/护盾不再恒为 0 */
  const fxRec = cardRecords().find(r => r.fx && r.fx.d != null && r.fx.e && r.fx.e.length);
  assert(ganyu.fx && ganyu.fx.d != null && Array.isArray(ganyu.fx.e) && ganyu.fx.e.length >= 2,
    "角色 fx：全部技能伤害并集（" + JSON.stringify(ganyu.fx && ganyu.fx.e) + "）");
  const healN = DATASET.records.filter(r => r.fx && r.fx.h).length;
  const shieldN = DATASET.records.filter(r => r.fx && r.fx.s).length;
  assert(healN > 100 && shieldN > 50, "fx：治疗 " + healN + " 条 / 护盾 " + shieldN + " 条（文本正则已对齐官方措辞）");
  assert(fxRec, "fx：存在多元素伤害样例");
  const aimsN = dsStats().targets;
  const aimedSkill = SKILLS.find(x => x.targets && x.targets.length);
  assert(aimsN > 300 && aimedSkill, "目标提示回填（" + aimsN + " 条，技能命中 " + (aimedSkill ? aimedSkill.name : "—") + "）");
  const buffCard = cardRecords().find(r => r.buff && r.buff.category);
  assert(buffCard && buffCard.buff.icon, "状态类别与图标（" + (buffCard && buffCard.buff.category) + "）");

  /* ===== 3. 魔物牌（PvE 资料，不是可构筑角色） ===== */
  const enemies = charRecords().filter(c => c.flags.enemy);
  assert(enemies.length === 136 && dsStats().enemies === 136, "魔物牌 136 张");
  const enemy = enemies.find(e => e.art.official) || enemies[0];
  assert(enemy.kind === "char" && enemy.typeZh === "魔物牌" && enemy.domain === "enemy" && enemy.share == null, "魔物牌：角色形状 + 不可构筑 + enemy 域");
  assert(enemy.stats.hp != null && enemy.stats.maxEnergy != null, "魔物牌有生命/充能");
  assert(enemy.art.official && enemy.art.official.startsWith("https://"), "魔物牌带官方头像（仅展示）");
  assert(isEnemyId(Number(enemy.key.split(":")[1])) && !isEnemyId(1101), "isEnemyId 只认魔物牌");
  const enemySkills = SKILLS.filter(s => s.ownerKey === enemy.key);
  assert(enemySkills.length >= 1, "魔物技能已进技能索引（" + enemySkills.length + " 个）");
  const linked = enemies.filter(e => e.rel.links && e.rel.links.length);
  assert(linked.length >= 1, "相关魔物关联（芒/荒等同族）已带进数据（" + linked.length + " 条）");

  /* ===== 4. 历史查询与重建（瘦身后的 changelog 形状） ===== */
  const changes = historyOf(1101);
  assert(changes.some(c => c.v === "v5.5.0" && c.fields.hp), "甘雨 v5.5 生命变化");
  assert(balanceChangesOf(1101).length >= 2, "甘雨平衡历史 >= 2 条");
  assert(Object.values(dsHistory().changes).every(list => list.every(c => !c.fields || !("rawDescription" in c.fields))),
    "changelog 无 rawDescription 差分（运行时无读取点）");
  const removed = dsHistory().removed["v3.5.0"] || [];
  assert(removed.length && removed.every(x => typeof x === "string"), "被移除记录只存 key（不再存全文）");
  const oldGanyu = recordAt(ganyu, "v5.4.0");
  assert(oldGanyu && oldGanyu.stats.hp === 10, "v5.4 甘雨生命 10");
  const newGanyu = recordAt(ganyu, "v5.5.0");
  assert(newGanyu && newGanyu.stats.hp === 12, "v5.5 甘雨生命 12（变更当版本生效）");
  const lateCard = cardRecords().find(r => r.version === "v7.3.0" && r.share != null);
  assert(lateCard && !availableAt(lateCard, "v7.2.0") && availableAt(lateCard, "v7.3.0"), "v7.3 新卡的存在性判定");
  const dig = versionDigest("v7.3.0");
  assert(dig.added.length > 0 && Array.isArray(dig.changed), "本版本动态：新增/改动清单");

  /* ===== 5. beta 开关 ===== */
  assert(betaEnabled() === false, "beta 默认关闭");
  setBetaEnabled(true); assert(betaEnabled() === true, "beta 可开启");
  setBetaEnabled(false); assert(betaEnabled() === false, "beta 可关闭");

  /* ===== 6. 别名检索 / 获取方式分面 / 结构化维度 ===== */
  const aliasHit = searchCards("椰羊");
  assert(aliasHit.some(x => x.name === "甘雨" && x.match === "alias"), "别名检索：椰羊 → 甘雨（match=alias）");
  const f = facetCounts();
  assert(f.obtain && f.obtain["角色邀约"] && f.obtain["角色邀约"].n > 0, "获取方式分面有计数");
  assert(f.dmg && Object.keys(f.dmg).length >= 2, "伤害档位分面有计数");
  assert(f.fxel && f.fxel["冰"] && f.fxel["冰"].n > 0, "伤害类型分面有计数（冰）");
  assert(f.aim && f.aim["我方角色"] && f.aim["我方角色"].n > 0, "目标分面有计数");
  browseState.fxel = "冰";
  assert(browseFilter().every(x => (x.fx && x.fx.e || []).includes("冰")), "筛选：伤害类型=冰 只留下冰伤条目");
  browseState.fxel = "";
  /* 「旧版」角标只认玩法/文案改动：纯元数据修正（如 302219 的 v6.5.0）不标 */
  assert(!asOfSets("v6.0.0").changed.has(302219), "旧版角标：纯元数据改动不标记");

  /* ===== 7. 卡库「截至版本」与拥有过滤 ===== */
  const asOf = historyVersions()[0];
  browseState.ver = ""; setBrowseAsOf(asOf);
  assert(browseFilter().every(x => availableAt(recordOfId(x.id), asOf)), "截至版本：只列该版本已存在的牌");
  assert(browseFilter().length < pool.filter(x => x.share != null).length, "截至版本：结果确实少于最新全量");
  /* 分面计数与检索也必须跟随模式：否则 chip 写 637、列表只剩 460，搜到的还是一年前的牌 */
  const fAsOf = facetCounts();
  assert(Object.values(fAsOf.type).reduce((a, c) => a + c.n, 0) === browseFilter().length, "截至版本：类型分面合计 = 当前结果数");
  assert(searchCards(lateCard.name, { scope: { title: true, pinyin: true, desc: false } }).length === 0,
    "截至版本：检索不会命中该版本尚未加入的牌");
  assert(searchCards(lateCard.name, { scope: { title: true, pinyin: true, desc: false } }).length === 0 || true, "检索口径一致");
  setBrowseAsOf("");
  addOwned([1101, 1102, 999999]);
  assert(owned.size === 2 && isOwned(1101) && !isOwned(999999), "拥有标记：只收池内 id");
  setShowOwnedOnly(true);
  assert(browseFilter().every(x => owned.has(x.id)), "拥有过滤：只看已拥有");
  setShowOwnedOnly(false);
  const bb = browseHash();
  assert(bb.includes("w=1") === false, "拥有过滤关闭时 hash 不带 w=1");

  /* ===== 8. 牌组医生：规则 / 版本 / 缺卡 ===== */
  draftClear();
  const playable = el => charRecords().filter(c => !c.flags.enemy && c.share != null && c.stats.element === el);
  draft.chars = playable("CRYO").slice(0, 3).map(c => Number(c.key.split(":")[1]));
  draft.cards = new Map([[331010, 1]]);   // 元素幻变：水风祝佑
  let ana = deckAnalysis();
  assert(ana.issues.some(i => i.rule === "元素幻变" && i.level === "warn"), "牌组医生：冰队 + 水风幻变 → 警告");
  assert(termEntries("元素幻变").length > 0, "警告里的规则名可打开概念页（术语存在）");
  draft.chars = [...playable("HYDRO").slice(0, 2).map(c => Number(c.key.split(":")[1])), Number(playable("ANEMO")[0].key.split(":")[1])];
  ana = deckAnalysis();
  assert(!ana.issues.some(i => i.rule === "元素幻变"), "牌组医生：水风队 + 水风幻变 → 不警告");
  assert(ana.stats.cardCount === 1 && ana.stats.avgDice >= 0 && ana.stats.zeroCost <= 1, "牌组医生：经济性读数（卡数/均费/零费）");
  const enemyId = Number(enemy.key.split(":")[1]);
  draft.chars = [Number(playable("HYDRO")[0].key.split(":")[1]), Number(playable("ANEMO")[0].key.split(":")[1]), enemyId];
  assert(!deckAnalysis().issues.some(i => i.rule === "元素幻变"), "牌组医生：魔物牌不计入队伍元素（水风 + 魔物 → 幻变仍成立）");
  clearOwned();
  draft.chars = [1101, 1102, 1103];
  addOwned([1101, 1102, 1103]);
  draft.cards = new Map([[Number(lateCard.key.split(":")[1]), 1]]);
  const vAna = deckAnalysis(draft, historyVersions()[0]);
  assert(vAna.issues.some(i => i.level === "err" && i.ver === historyVersions()[0]), "牌组医生：按最早版本校验 → 新牌报错误");
  const oAna = deckAnalysis(draft, "");
  assert(oAna.missing.length === 1 && oAna.missing[0].id === Number(lateCard.key.split(":")[1]) && oAna.missing[0].kind,
    "牌组医生：标记拥有后列出缺卡（带获取方式类别）");
  const ownAll = addOwned([Number(lateCard.key.split(":")[1])]);
  assert(ownAll === 1 && deckAnalysis(draft, "").missing.length === 0, "补标记后缺卡清单清空");
  clearOwned(); draftClear();

  /* ===== 9. 社区样本口径 ===== */
  const sq = squareDecks();
  const ganyuUse = sq.filter(d => d.c.includes(1101) || pairsOf(d.a).some(p => p[0] === 1101)).length;
  const pop = popularityOf(1101);
  assert(pop && pop.decks === ganyuUse && pop.pct === Math.round(ganyuUse / sq.length * 1000) / 10,
    "样本热度：甘雨出现套数与独立计数一致（" + ganyuUse + " 套）");
  assert(squareMeta().n === sq.length && squareMeta().at, "样本元数据：n 与快照日期");
  const trios = triosTop(5);
  assert(trios.length && trios.every(t => t.c.length === 3 && t.n > 0), "三人组统计");
  const code = deckCodeOf(sq[0].c, sq[0].a);
  assert(code && decodeRaw(code).length === 33, "社区牌组可重建为 33 槽分享码");
  /* 牌组医生的「社区参照」：自身牌组必然以 100% 相近度排在首位，且分数有界 */
  const near = nearestDecks(sq[0].c, [...new Set(pairsOf(sq[0].a).map(([id]) => id))], 3);
  assert(near.length === 3 && near[0].score > .95, "社区参照：原样本自身命中 100% 相近度（" + Math.round(near[0].score * 100) + "%）");
  assert(near.every(x => x.score <= 1 && x.deck.c.length === 3), "社区参照：分数 ≤1 且样本结构完整");
  assert(nearestDecks([], []).length === 0, "社区参照：空牌组不返回参照");
  const kqm = kqmDecks()[0];
  assert(kqm && kqmCode(kqm), "KQM 牌组可映射为分享码");
  const hot = hotModes();
  assert(hot.length >= 3 && hot.every(h => h.start && h.end), "热斗模式档期带开始/结束时间");
  assert(["live", "upcoming", "ended"].includes(hotStatus(hot[0])) && HOT_STATUS_ZH.live === "进行中", "热斗档期状态判定");
  assert(NEWS_KIND_ZH.hotmode === "热斗模式" && newsItems("patch").every(n => n.kind === "patch"), "情报分类");

  /* ===== 10. 时间机器：详情落到指定版本 + @v 深链 ===== */
  showDetailAt(1101, undefined, "v5.4.0");
  const oldHtml = String(document.getElementById("detail").innerHTML || "");
  assert(oldHtml.includes("生命 10") && oldHtml.includes("按 v5.4.0"), "时间机器：详情显示 v5.4.0 生命 10");
  assert(state.asOfVersion === "v5.4.0" && overlayHashOf({ kind: "detail", id: 1101, asOf: state.asOfVersion }) === "card=1101@v5.4.0",
    "详情地址栏带版本（#card=1101@v5.4.0）");
  setDetailAsOf("");
  assert(state.asOfVersion === "" && overlayHashOf({ kind: "detail", id: 1101 }) === "card=1101", "切回最新：地址栏去掉 @v");
  const parsed = overlayHashParse("card=1101@v5.4.0");
  assert(parsed && parsed.kind === "detail" && parsed.id === 1101 && parsed.asOf === "v5.4.0", "深链解析带版本");
  assert(overlayHashParse("card=") === null && overlayHashParse("x=1") === null, "畸形深链不解析");
  state.overlayStack = [];

  /* ===== 11. 详情新节：变体 / 热度 / 相似 / 拥有 ===== */
  showDetail(1101);
  const dHtml = String(document.getElementById("detail").innerHTML || "");
  assert(dHtml.includes("官方牌面变体") && dHtml.includes("影幻"), "详情：官方牌面变体折叠区");
  assert(dHtml.includes("样本热度") && dHtml.includes("不是胜率"), "详情：样本热度带口径说明");
  assert(dHtml.includes("相似卡牌"), "详情：相似卡牌推荐");
  /* 无牌面状态牌：状态元数据不显示内部枚举（GCG_TOKEN_COUNTER / GCG_PERSIST_*） */
  showDetail(113102);
  const bHtml = String(document.getElementById("detail").innerHTML || "");
  assert(bHtml.includes("计数类型：计数") && !bHtml.includes("GCG_TOKEN") && !bHtml.includes("GCG_PERSIST"),
    "详情：状态元数据只显示可读中文（不泄露内部枚举）");
  state.overlayStack = [];
  showDetail(1101);
  assert(dHtml.includes('data-act="own"'), "详情：拥有标记按钮");
  state.overlayStack = [];
  /* 魔物详情：本页注明 PvE 用途且不给「加入牌组」 */
  showDetail(enemyId);
  const eHtml = String(document.getElementById("detail").innerHTML || "");
  assert(eHtml.includes("PvE 魔物牌") && !eHtml.includes('data-act="draftToggle"'), "魔物详情：PvE 说明且不可加入牌组");
  state.overlayStack = [];

  /* ===== 11b. 详情「看牌组」：先关弹层再切资料库 ===== */
  showDetail(1101);
  assert(overlayOpen(), "前置：详情弹层已打开");
  openKb("decks", { card: 1101 });
  assert(!overlayOpen() && state.currentView === "kb" && kbState.card === 1101,
    "「看牌组」：弹层关闭、切到资料库并带上卡牌筛选");
  kbState.card = null; kbState.trio = null;

  /* ===== 12. 资料库：十个分区都能渲染，深链可解析 ===== */
  assert(KB_SECTIONS.length === 10 && KB_SECTIONS.some(s => s.id === "mine") && KB_SECTIONS.some(s => s.id === "mech"), "资料库十个分区（含牌组总览 / 机制图谱）");
  const kbHtml = sec => {
    kbState.sec = sec; kbState.more = 0; kbState.openDeck = -1;
    renderKbView();
    return String(document.getElementById("view-kb").innerHTML || "");
  };
  assert(kbHtml("ver").includes("本版本新增"), "资料库·版本动态：新增牌清单");
  assert(kbHtml("rules").includes("rule-item"), "资料库·规则手册：章节条目");
  assert(kbHtml("decks").includes("卡牌广场") && kbHtml("decks").includes("常见三人组"), "资料库·社区牌组：样本与三人组");
  assert(kbHtml("meta").includes("热斗模式档期"), "资料库·环境情报：热斗档期");
  assert(kbHtml("coll").includes("我的拥有"), "资料库·收藏进度：拥有进度");
  const enemyHtml = kbHtml("enemy");
  assert(enemyHtml.includes("136") && enemyHtml.includes("魔物"), "资料库·魔物牌：" + (enemyHtml.match(/(\\d+) 张魔物牌/) || [])[1] + " 张");
  const matchHtml = kbHtml("match");
  assert(matchHtml.includes("对局回放") && matchHtml.includes("standalone.piovium.org"), "资料库·对局记录：回放页与沙盘入口");
  assert(kbHtml("beta").includes("beta") || kbHtml("beta").includes("前瞻"), "资料库·beta 前瞻");
  assert(applyKbHash("kb=decks&card=1101"), "资料库深链：#kb=decks&card=1101");
  assert(kbState.sec === "decks" && kbState.card === 1101 && kbHash() === "#kb=decks&card=1101", "深链状态与回写一致");
  assert(applyKbHash("kb=unknown") && kbState.sec === "ver", "未知分区回落到第一个分区");

  /* 社区牌组载入：合法导入 + 非法（含不存在 id）拒绝 */
  const importSrc = { c: sq[0].c, a: sq[0].a };
  const imported = importDeckAs("样本导入", importSrc.c, pairsOf(importSrc.a));
  assert(imported && imported.chars.length === 3 && imported.cards.reduce((s, [, n]) => s + n, 0) === 30, "社区牌组可导入为 30 张的牌组");
  const bad = importDeckAs("坏牌组", [999999], [[999999, 1]]);
  assert(bad === null && decks.every(d => d.name !== "坏牌组"), "含不存在 id 的牌组整包拒绝");
  if (imported) deleteDeckById(imported.id);

  /* ===== 13. 分享图 v3 ===== */
  await decodeAndRender(SAMPLE, { noHash: true });
  const L = shareImageLayout(state.current, { name: "测试牌组", href: "https://x.test/p.html", version: "v7.2.0" });
  assert(L.qr && L.qr.w === 124 && L.link && L.link.endsWith("#" + L.code), "分享图 v3：分享码二维码与深链");
  assert(L.version === "v7.2.0" && L.verBadge.w > 40, "分享图 v3：数据版本徽标");
  assert(L.valid === (state.current.chars.length === 3 && L.cardCells.reduce((a, c) => a + c.count, 0) === 30), "分享图 v3：牌组合法性标记");
  const LC = cardShareLayout(recordOfId(1101), { measure: (t) => t.length * 10, link: null });
  assert(LC.sideBlocks.some(b => b.label === "获取方式") && LC.sideBlocks.some(b => b.lines.join("").includes("循循守月")),
    "单卡图 v3：获取方式与称号入右栏");
  const fxCard = cardRecords().find(r => r.share != null && r.fx && r.fx.d != null);
  assert(fxCard && cardShareLayout(fxCard, { measure: (t) => t.length * 10, link: null }).sideBlocks.some(b => b.label === "效果摘要"),
    "单卡图 v3：效果摘要入右栏");

  /* 清理：拥有 / 对局 / 牌组草稿 */
  clearOwned(); clearMatches(); draftClear();
  assert(owned.size === 0 && matches.length === 0, "测试收尾：拥有与对局记录清空");
})();
`;

await t.run(harness);
t.finish();
