/* 82-doctor.ts —— 牌组医生：确定性规则下的构筑分析。
 *
 * 定位：在硬校验（3 角色 / 30 张 / 秘传限 1 / 同名上限 / 构筑门槛，见 80-deck 的 deckProblems）
 * 之外，找出「规则上合法、但对局里会落空」的构筑问题。每条提示都必须能指向一条确定的
 * 规则或数据事实——不做「强度评分」，也不假装能预测胜率。
 *
 * 三级：
 *   err  —— 只用于「按指定版本校验」时不合法（该版本还没有这些牌）；
 *   warn —— 规则上会导致某张牌打不出 / 落空（武器没人能装、元素幻变队伍不符、打出前提不满足）；
 *   info  —— 容量与经济性提示（支援区上限、平均费用、特定元素骰来源）。
 * 每条带 rule（可跳到概念页的规则名，存在才可点）与 ids（关联卡，点击定位）。
 *
 * 与 80-deck 的关系：这里读 draft 门面与同名上限（唯一判定处），80-deck 渲染面板时调用
 * deckAnalysis。两者互相引用，但都只在调用时取用对方的函数，模块求值期没有依赖。 */
import { draft } from "./80-deck";
import { recordOfId } from "./data/records";
import { owned } from "./data/ownership";
import { deckAvailability, historyOf, latestHistoryVersion, versionCmp } from "./data/history";
import { ELE_ZH, WEAPON_ZH } from "./core/resources";
import type { Deck, DeckAnalysis, DeckIssue, Draft, GcgRecord } from "./types";

const ELE_CHAR_TO_CODE: Record<string, string> = {
  冰: "CRYO", 水: "HYDRO", 火: "PYRO", 雷: "ELECTRO", 风: "ANEMO", 岩: "GEO", 草: "DENDRO",
};
const EVOLUTION_RE = /元素幻变：([冰水炎火雷风岩草]?)(?:元素)([冰水炎火雷风岩草]?)(?:元素)/;
/* 元素幻变的牌面文本以“元素幻变：冰元素雷元素”开头；直接读文本，不猜卡名后缀。 */
function evolutionPairOf(e: { desc?: { effect?: string } }): string[] {
  const m = EVOLUTION_RE.exec(String(e.desc?.effect || "").replace(/炎/g, "火"));
  if (!m) return [];
  const a = ELE_CHAR_TO_CODE[m[1]], b = ELE_CHAR_TO_CODE[m[2]];
  return a && b ? [a, b] : [];
}
const weaponTagOf = (r: GcgRecord): string => r.stats.tagsRaw.find(t => /^GCG_TAG_WEAPON_(?!NONE$).+/.test(t)) || "";
const costType = (c: { type?: string } | null): string => (c && c.type) || "";

/** 牌组医生：返回问题（err / warn / info）、经济性读数与缺卡清单。
 *  ver 为空 = 按最新版本；给定历史版本时追加「该版本是否可用」的检查。 */
export function deckAnalysis(d: Draft = draft, ver = ""): DeckAnalysis {
  const issues: DeckIssue[] = [];
  const chars = d.chars.map(id => recordOfId(id)).filter((c): c is GcgRecord => !!c && !c.flags.enemy);
  const teamEls = [...new Set(chars.map(c => c.stats.element).filter(Boolean))];
  const cardList = [...d.cards];
  const total = cardList.reduce((a, [, c]) => a + c, 0);
  let dice = 0, zero = 0, combat = 0, support = 0, weapons = 0, artifacts = 0;
  let maxHit = 0, heals = 0, shields = 0;
  let evo: string[] = [];
  const offElement = new Map<string, string[]>();
  const orphanWeapons = new Map<string, string[]>();
  for (const [id, count] of cardList) {
    const e = recordOfId(id);
    if (!e || e.kind !== "card") continue;
    dice += (e.stats.dice || 0) * count;
    if ((e.stats.dice || 0) === 0) zero += count;
    if (e.stats.tagsRaw.includes("GCG_TAG_SLOWLY")) combat += count;
    if (e.typeZh === "支援牌") support += count;
    if (e.stats.tagsRaw.includes("GCG_TAG_WEAPON")) weapons += count;
    if (e.stats.tagsRaw.includes("GCG_TAG_ARTIFACT")) artifacts += count;
    if (e.fx) {
      maxHit = Math.max(maxHit, e.fx.d || 0);
      if (e.fx.h) heals += count;
      if (e.fx.s) shields += count;
    }
    const pair = evolutionPairOf(e);
    if (pair.length) evo = [...new Set([...evo, ...pair])];
    /* 武器牌：队伍里至少要有一名对应武器类型的角色，否则这张牌整局都装不出去 */
    const wt = e.stats.tagsRaw.includes("GCG_TAG_WEAPON") ? weaponTagOf(e) : "";
    if (wt && !chars.some(c => c.stats.tagsRaw.includes(wt))) {
      const list = orphanWeapons.get(wt) || [];
      list.push(e.name);
      orphanWeapons.set(wt, list);
    }
    /* 特定元素骰：费用里写死的元素骰，队伍里得有能产出它的角色（否则只能靠万能骰 / 转换） */
    for (const c of e.stats.cost) {
      const t = costType(c).replace(/^GCG_COST_DICE_/, "");
      if (!ELE_ZH[t] || teamEls.includes(t)) continue;
      const list = offElement.get(t) || [];
      if (!list.includes(e.name)) list.push(e.name);
      offElement.set(t, list);
    }
  }

  /* ---- warn：会让牌落空的规则 ---- */
  if (evo.length) {
    const teamOk = teamEls.length === 2 && evo.length === 2 && teamEls.every(x => evo.includes(x)) && evo.every(x => teamEls.includes(x));
    if (!teamOk) issues.push({
      level: "warn",
      text: `「元素幻变」要求队伍只含 ${evo.map(x => ELE_ZH[x] || x).join(" / ")} 两种元素（当前 ${teamEls.map(x => ELE_ZH[x] || x).join(" / ") || "无"}）`,
      ids: cardList.filter(([id]) => evolutionPairOf(recordOfId(id) || {}).length).map(([id]) => id),
      rule: "元素幻变",
    });
  }
  for (const [wt, names] of orphanWeapons) {
    const zh = WEAPON_ZH[wt.replace("GCG_TAG_WEAPON_", "")] || wt;
    issues.push({
      level: "warn",
      text: `${names.map(n => `「${n}」`).join("、")}只能装备给${zh}角色，队伍里没有${zh}角色——整局都装不出去`,
      ids: cardList.filter(([id]) => names.includes(recordOfId(id)?.name || "")).map(([id]) => id),
      rule: "武器",
    });
  }
  /* 打出前提：牌面写明「我方有角色已装备「X」或「Y」时，才能打出」——牌组里得先有这类牌 */
  for (const [id] of cardList) {
    const e = recordOfId(id);
    const m = e && /我方有角色已装备([^，。]+?)时，才能打出/.exec(e.desc.effect);
    if (!m) continue;
    /* 不用 String.matchAll（ES2020，Chrome 73+）：老内核上整段医生会直接抛错 */
    const need: string[] = [];
    const re = /「([^」]+)」/g;
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(m[1]))) need.push(mm[1]);
    const has = need.some(tag => cardList.some(([cid]) => {
      const c = recordOfId(cid);
      return !!c && (c.typeZh === tag || (c.stats.tags || []).includes(tag));
    }));
    if (!has) issues.push({
      level: "warn",
      text: `「${e.name}」需要我方有角色已装备${need.map(t => `「${t}」`).join("或")}才能打出，牌组里没有这类牌`,
      ids: [id], rule: need[0] || "",
    });
  }

  /* ---- info：容量与经济 ---- */
  if (support > 4) issues.push({ level: "info", text: `支援牌 ${support} 张；场上支援区最多 4，注意峰值与弃置顺序`, ids: [], rule: "支援区" });
  if (weapons > 3) issues.push({ level: "info", text: `武器牌 ${weapons} 张；每个角色最多装备 1 把武器（三名角色共 3 个位置）`, ids: [], rule: "武器" });
  if (artifacts > 3) issues.push({ level: "info", text: `圣遗物 ${artifacts} 张；每个角色最多装备 1 个圣遗物（三名角色共 3 个位置）`, ids: [], rule: "圣遗物" });
  for (const [el, names] of offElement) {
    issues.push({
      level: "info",
      text: `${names.length} 种牌需要${ELE_ZH[el]}元素骰，但队伍没有${ELE_ZH[el]}元素角色（只能靠万能骰或元素转换）`,
      ids: cardList.filter(([id]) => names.includes(recordOfId(id)?.name || "")).map(([id]) => id),
      rule: "元素骰",
    });
  }
  if (total) {
    const avg = dice / total;
    if (avg >= 2.2) issues.push({ level: "info", text: `行动牌平均 ${avg.toFixed(2)} 骰；0 骰牌 ${zero} 张。8 骰/回合下高费牌会挤压技能预算`, ids: [], rule: "元素骰" });
    else if (avg < 1.2) issues.push({ level: "info", text: `行动牌平均 ${avg.toFixed(2)} 骰、0 骰牌 ${zero} 张：曲线很轻，注意把骰子花在哪里（高费技能 / 二次行动）`, ids: [], rule: "元素骰" });
  }

  /* ---- 缺卡清单：只在用户确实标记过「我的拥有」时才提示（没标记过不 nag） ---- */
  const missing: DeckAnalysis["missing"] = [];
  if (owned.size) {
    const kindCount: Record<string, number> = {};
    for (const [id, count] of cardList) {
      const e = recordOfId(id);
      if (!e || owned.has(id)) continue;
      const kind = e.obtainKind || "其他";
      kindCount[kind] = (kindCount[kind] || 0) + count;
      missing.push({ id, name: e.name, count, kind, text: (e.obtain || []).join("；") });
    }
    for (const id of d.chars) {
      const c = recordOfId(id);
      if (!c || owned.has(id)) continue;
      const kind = c.obtainKind || "其他";
      kindCount[kind] = (kindCount[kind] || 0) + 1;
      missing.push({ id, name: c.name, count: 1, kind, text: (c.obtain || []).join("；") });
    }
    if (missing.length) {
      const parts = Object.entries(kindCount).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`);
      issues.push({ level: "info", text: `按「我的拥有」标记：还缺 ${missing.length} 种牌（${parts.join(" · ")}）`, ids: missing.map(m => m.id), rule: "" });
    }
  }

  /* ---- 版本合法性：按指定历史版本校验 ---- */
  if (ver && versionCmp(ver, latestHistoryVersion()) < 0) {
    const deck: Deck = { id: 0, name: "", chars: [...d.chars], cards: cardList, updatedAt: 0 };
    const gone = deckAvailability(deck, ver);
    if (gone.length) issues.push({ level: "err", text: `按 ${ver} 校验：${gone.length} 张牌在该版本尚未加入（${gone.slice(0, 4).map(g => g.name).join("、")}${gone.length > 4 ? "…" : ""}）`, ids: gone.map(g => g.id), ver });
    const changed = cardList.filter(([id]) => historyOf(id).some(c => versionCmp(c.v, ver) > 0 && (c.fields.description || c.fields.playCost)));
    if (changed.length) issues.push({ level: "info", text: `按 ${ver} 校验：${changed.length} 种牌的效果或费用与当时不同（详情页用「时间机器」查看旧版）`, ids: changed.map(([id]) => id), ver });
  }

  return {
    issues,
    missing,
    stats: { avgDice: total ? dice / total : 0, zeroCost: zero, cardCount: total, combatActions: combat, fastActions: total - combat, support, weapons, artifacts, evolution: evo, maxHit, heals, shields },
  };
}
