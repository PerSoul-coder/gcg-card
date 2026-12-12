/* replay.ts —— 对局回放查看器（独立静态页，不进单文件版）。
 *
 * 输入是 gi-tcg 模拟器（piovium/genius-invokation，AGPL-3.0）导出的 gameLog.json：
 *   { v: 核心版本, store: [...], log: [{ s: {$: n}, e: [], r: bool }] }
 * store 是一张序列化 DAG：对象/数组被编号缓存，{ $: n } 是引用，{ $$: "characters"|"entities",
 * id } 是「去数据包查定义」的占位。这里只做只读还原：把引用解开，从每个暂停点取出
 * 回合 / 阶段 / 双方出战角色与生命 / 骰子 / 手牌 / 支援区 / 召唤物，再与上一步做差
 * 得到「这一步掉了多少血、谁倒下、切换了谁」。
 *
 * 边界：不重放模拟器内部事件（e 目前恒为空）、不渲染技能动画、不校验规则合法性——
 * 它是一个「看回放」的工具，不是第二个引擎。名字表来自构建期生成的 replay-names.js
 * （id → 中文名），缺失时退回 #id；页面不联网。
 *
 * 这样拆分的理由：回放只服务少数深度用户，把它的代码与依赖塞进单文件会让所有人
 * 为它付出体积；独立页按需打开即可。 */
interface Dyn { [k: string]: unknown }
interface SerLog { v?: string; store: unknown[]; log: Array<{ s: unknown; e?: unknown[]; r?: boolean }> }
interface CharSnap { id: number; hp: number; maxHp: number; energy: number; maxEnergy: number; alive: boolean }
interface PlayerSnap {
  who: number;
  chars: CharSnap[];
  activeId: number | null;
  dice: number[];
  hand: number[];
  supports: number[];
  summons: number[];
  combat: number[];
  declaredEnd: boolean;
  defeated: boolean;
}
interface Step {
  i: number; round: number; turn: number; phase: string; winner: number | null;
  resume: boolean; players: [PlayerSnap, PlayerSnap];
}

/* ---------- 名字表（构建期生成；缺失时按 id 显示） ---------- */
interface Names { chars?: Record<string, string>; entities?: Record<string, string>; version?: string }
const NAMES: Names = (window as unknown as { __GCG_NAMES?: Names }).__GCG_NAMES || {};
const nameOf = (mk: { $def?: string; id?: number } | null | undefined): string => {
  if (!mk || mk.id == null) return "？";
  const tab = mk.$def === "characters" ? NAMES.chars : NAMES.entities;
  return (tab && tab[mk.id]) || (mk.$def === "characters" ? `角色 #${mk.id}` : `牌 #${mk.id}`);
};

/* ---------- 还原序列化 DAG ----------
   缓存按 store 下标：同一个节点只还原一次（GameState 是不可变 DAG，无环）。
   Map/Set 还原成数组（回放只需要顺序遍历，不需要键语义）。 */
function revive(store: unknown[], v: unknown, cache = new Map<number, unknown>()): unknown {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(x => revive(store, x, cache));
  const o = v as Dyn;
  if (typeof o.$ === "number") {
    const n = o.$;
    if (cache.has(n)) return cache.get(n);
    const target = store[n];
    cache.set(n, null);                       /* 占位防重入（正常 DAG 用不到，防御坏数据） */
    const out = revive(store, target, cache);
    cache.set(n, out);
    return out;
  }
  if (typeof o.__type === "string") {
    const key = o.__type === "map" ? "entries" : "values";
    const list = Array.isArray(o[key]) ? o[key] as unknown[] : [];
    return list.map(x => (o.__type === "map" && Array.isArray(x) ? revive(store, x[1], cache) : revive(store, x, cache)));
  }
  if (typeof o.$$ === "string" && typeof o.id === "number") return { $def: o.$$, id: o.id };
  const out: Dyn = {};
  for (const k of Object.keys(o)) out[k] = revive(store, o[k], cache);
  return out;
}
const asObj = (v: unknown): Dyn => (v && typeof v === "object" && !Array.isArray(v) ? v as Dyn : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

/* 实体数组（手牌 / 支援区 / 召唤物 / 出战状态）→ 定义 id 序列。 */
const idsOf = (list: unknown): number[] => asArr(list).map(e => {
  const o = asObj(e);
  const def = asObj(o.definition);
  return typeof def.id === "number" ? def.id : 0;
}).filter(n => n > 0);

/* ---------- 日志 → 步骤 ---------- */
function stepsOf(raw: unknown): { steps: Step[]; version: string } {
  if (!raw || typeof raw !== "object") throw new Error("不是 JSON 对象");
  const log = raw as Partial<SerLog>;
  if (!Array.isArray(log.store) || !Array.isArray(log.log)) throw new Error("缺少 store / log 数组（不是 gi-tcg gameLog）");
  const steps: Step[] = [];
  log.log.forEach((entry, i) => {
    const cache = new Map<number, unknown>();
    const st = asObj(revive(log.store as unknown[], entry && entry.s, cache));
    const players = asArr(st.players);
    if (players.length < 2) return;
    const snap = (p: unknown, idx: number): PlayerSnap => {
      const o = asObj(p);
      const chars = asArr(o.characters).map(c => {
        const co = asObj(c), vars = asObj(co.variables), def = asObj(co.definition);
        return {
          id: typeof def.id === "number" ? def.id : 0,
          hp: num(vars.health), maxHp: num(vars.maxHealth, num(vars.health, 1)), energy: num(vars.energy),
          maxEnergy: num(vars.maxEnergy), alive: num(vars.alive, 1) !== 0,
        };
      });
      const activeId = typeof o.activeCharacterId === "number" ? o.activeCharacterId : null;
      return {
        who: num(o.who, idx), chars, activeId,
        dice: asArr(o.dice).map(d => num(d)),
        hand: idsOf(o.hands), supports: idsOf(o.supports), summons: idsOf(o.summons), combat: idsOf(o.combatStatuses),
        declaredEnd: !!o.declaredEnd, defeated: !!o.hasDefeated,
      };
    };
    steps.push({
      i, round: num(st.roundNumber, 1), turn: num(st.currentTurn), phase: String(st.phase || ""),
      winner: typeof st.winner === "number" ? st.winner : null,
      resume: !!(entry && entry.r),
      players: [snap(players[0], 0), snap(players[1], 1)],
    });
  });
  return { steps, version: String(log.v || "未知") };
}

/* ---------- 差量：这一步发生了什么 ---------- */
interface Event { text: string; cls: "dmg" | "heal" | "die" | "switch" | "end" | "round" | "win" }
function eventsOf(prev: Step | null, cur: Step): Event[] {
  const out: Event[] = [];
  if (!prev) {
    out.push({ text: `开局：第 ${cur.round} 回合（${PHASE_ZH[cur.phase] || cur.phase}）`, cls: "round" });
    for (const p of cur.players) for (const c of p.chars) {
      out.push({ text: `玩家 ${p.who + 1} · ${nameOf({ $def: "characters", id: c.id })} 生命 ${c.hp}/${c.maxHp}`, cls: "switch" });
    }
    return out;
  }
  if (cur.round !== prev.round) out.push({ text: `进入第 ${cur.round} 回合`, cls: "round" });
  else if (cur.turn !== prev.turn) out.push({ text: `轮到玩家 ${cur.turn + 1} 行动`, cls: "switch" });
  for (let pi = 0; pi < 2; pi++) {
    const a = prev.players[pi], b = cur.players[pi];
    /* 按角色 id 对齐（同一玩家阵中顺序稳定；即使顺序变化也不串位） */
    const byId = new Map(a.chars.map(c => [c.id, c]));
    for (const c of b.chars) {
      const old = byId.get(c.id);
      const nm = nameOf({ $def: "characters", id: c.id });
      if (old) {
        const diff = c.hp - old.hp;
        if (diff < 0) out.push({ text: `玩家 ${b.who + 1} · ${nm} 受到 ${-diff} 伤害（${c.hp}/${c.maxHp}）`, cls: "dmg" });
        else if (diff > 0) out.push({ text: `玩家 ${b.who + 1} · ${nm} 回复 ${diff} 生命（${c.hp}/${c.maxHp}）`, cls: "heal" });
        if (c.alive && !old.alive) out.push({ text: `玩家 ${b.who + 1} · ${nm} 复活`, cls: "heal" });
        if (old.alive && !c.alive) out.push({ text: `玩家 ${b.who + 1} · ${nm} 倒下`, cls: "die" });
        if (c.energy > old.energy) out.push({ text: `玩家 ${b.who + 1} · ${nm} 充能 +${c.energy - old.energy}`, cls: "heal" });
      }
      if (c.id === b.activeId && c.id !== a.activeId) out.push({ text: `玩家 ${b.who + 1} 切换到 ${nm}`, cls: "switch" });
    }
    if (!a.declaredEnd && b.declaredEnd) out.push({ text: `玩家 ${b.who + 1} 宣布结束回合`, cls: "end" });
    const gained = b.hand.length - a.hand.length;
    if (gained > 0) out.push({ text: `玩家 ${b.who + 1} 抽牌 +${gained}（手牌 ${b.hand.length}）`, cls: "heal" });
  }
  if (cur.winner != null && cur.winner !== prev.winner) out.push({ text: `对局结束：玩家 ${cur.winner + 1} 获胜`, cls: "win" });
  if (!out.length) out.push({ text: "（状态推进无可见变化）", cls: "switch" });
  return out;
}
const PHASE_ZH: Record<string, string> = {
  initActives: "选出战角色", initHands: "初始手牌", roll: "投掷阶段", action: "行动阶段", end: "结束阶段", gameEnd: "对局结束",
};
const DICE_ZH: Record<number, { label: string; color: string }> = {
  0: { label: "?", color: "var(--faint)" },
  1: { label: "冰", color: "var(--cryo)" }, 2: { label: "水", color: "var(--hydro)" }, 3: { label: "火", color: "var(--pyro)" },
  4: { label: "雷", color: "var(--electro)" }, 5: { label: "风", color: "var(--anemo)" }, 6: { label: "岩", color: "var(--geo)" },
  7: { label: "草", color: "var(--dendro)" }, 8: { label: "万能", color: "var(--gold)" },
};

/* ---------- 渲染 ---------- */
const $ = (id: string): HTMLElement | null => document.getElementById(id);
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
let STEPS: Step[] = [];
let at = 0;
let timer = 0;

function hpBar(c: CharSnap): string {
  const pct = c.maxHp > 0 ? Math.max(0, Math.min(100, c.hp / c.maxHp * 100)) : 0;
  return `<span class="hpbar${c.hp <= 0 ? " dead" : ""}" aria-label="生命 ${c.hp}/${c.maxHp}"><i style="width:${pct.toFixed(1)}%"></i></span>`;
}
function charRow(p: PlayerSnap): string {
  const active = p.chars.find(c => c.id === p.activeId) || null;
  const bench = p.chars.filter(c => c !== active);
  return `<div class="pchars">
    ${active ? charCard(active, true) : `<div class="pchar active empty">出战角色未知</div>`}
    <div class="bench">${bench.map(c => charCard(c, false)).join("")}</div></div>`;
}
function charCard(c: CharSnap, active: boolean): string {
  const nm = nameOf({ $def: "characters", id: c.id });
  return `<div class="pchar${active ? " active" : ""}${c.alive ? "" : " dead"}">
    <div class="pc-name">${esc(nm)}${active ? `<span class="pc-tag">出战</span>` : ""}</div>
    ${hpBar(c)}
    <div class="pc-meta"><span>♥ ${c.hp}/${c.maxHp}</span><span>⚡ ${c.energy}/${c.maxEnergy}</span></div>
  </div>`;
}
function diceHtml(dice: number[]): string {
  if (!dice.length) return `<span class="dim">无骰子</span>`;
  const by = new Map<number, number>();
  for (const d of dice) by.set(d, (by.get(d) || 0) + 1);
  return `<span class="dice">${[...by.entries()].map(([d, n]) => {
    const t = DICE_ZH[d] || { label: String(d), color: "var(--faint)" };
    return `<span class="die" style="--dc:${t.color}" title="${t.label}元素骰 ×${n}">${t.label}<b>${n}</b></span>`;
  }).join("")}</span>`;
}
function zoneHtml(list: number[], empty = "—"): string {
  if (!list.length) return `<span class="dim">${empty}</span>`;
  const by = new Map<number, number>();
  for (const id of list) by.set(id, (by.get(id) || 0) + 1);
  return [...by.entries()].map(([id, n]) => `<span class="pill" title="${esc(nameOf({ $def: "entities", id }))}">${esc(nameOf({ $def: "entities", id }))}${n > 1 ? ` ×${n}` : ""}</span>`).join("");
}
function playerPanel(p: PlayerSnap): string {
  return `<div class="ppanel${p.defeated ? " defeated" : ""}">
    <div class="phead"><b>玩家 ${p.who + 1}</b><span class="dim">手牌 ${p.hand.length}${p.declaredEnd ? " · 已宣布结束" : ""}${p.defeated ? " · 已被击败" : ""}</span></div>
    ${charRow(p)}
    <div class="pzone"><small>骰子</small>${diceHtml(p.dice)}</div>
    <div class="pzone"><small>支援区</small>${zoneHtml(p.supports)}</div>
    <div class="pzone"><small>召唤物</small>${zoneHtml(p.summons)}</div>
    <div class="pzone"><small>出战状态</small>${zoneHtml(p.combat)}</div>
    <div class="pzone"><small>手牌</small>${zoneHtml(p.hand, "空手牌")}</div>
  </div>`;
}
function summaryOf(steps: Step[]): string {
  if (!steps.length) return "";
  const last = steps[steps.length - 1];
  const rounds = Math.max(...steps.map(s => s.round), 0);
  const dmg = [0, 0], heal = [0, 0], deaths = [0, 0];
  for (let i = 1; i < steps.length; i++) {
    for (let p = 0; p < 2; p++) {
      const prev = new Map(steps[i - 1].players[p].chars.map(c => [c.id, c]));
      for (const c of steps[i].players[p].chars) {
        const old = prev.get(c.id);
        if (!old) continue;
        if (c.hp < old.hp) dmg[p] += old.hp - c.hp;
        if (c.hp > old.hp) heal[p] += c.hp - old.hp;
        if (old.alive && !c.alive) deaths[p]++;
      }
    }
  }
  return `<div class="summary">
    <span>核心版本 <b>${esc(LOG_VER)}</b></span><span>暂停点 <b>${steps.length}</b></span><span>回合 <b>${rounds}</b></span>
    <span>玩家 1：承伤 <b>${dmg[0]}</b> · 回复 <b>${heal[0]}</b> · 倒下 <b>${deaths[0]}</b></span>
    <span>玩家 2：承伤 <b>${dmg[1]}</b> · 回复 <b>${heal[1]}</b> · 倒下 <b>${deaths[1]}</b></span>
    <span>${last.winner != null ? `胜者：<b>玩家 ${last.winner + 1}</b>` : "对局未结束（日志到中途）"}</span>
    <span>本页只还原日志里的状态快照，不重放技能动画；名字来自构建期名字表。</span>
  </div>`;
}
let LOG_VER = "";
function render(): void {
  const st = STEPS[at];
  const board = $("board"), ev = $("events"), bar = $("timeline") as HTMLInputElement | null, lab = $("stepLabel");
  if (!st || !board || !ev) return;
  board.innerHTML = `<div class="roundhead"><span class="rbadge">第 ${st.round} 回合</span><span class="phase">${esc(PHASE_ZH[st.phase] || st.phase)}</span><span class="dim">当前行动：玩家 ${st.turn + 1}${st.winner != null ? ` · 对局结束，玩家 ${st.winner + 1} 胜` : ""}${st.resume ? "" : " · 不可恢复点"}</span></div>
    <div class="players">${playerPanel(st.players[1])}${playerPanel(st.players[0])}</div>`;
  const prev = at > 0 ? STEPS[at - 1] : null;
  ev.innerHTML = eventsOf(prev, st).map(e => `<div class="ev ${e.cls}">${esc(e.text)}</div>`).join("");
  if (bar) { bar.max = String(Math.max(1, STEPS.length - 1)); bar.value = String(at); }
  if (lab) lab.textContent = `${at + 1} / ${STEPS.length}`;
  const pv = $("prev") as HTMLButtonElement | null, nx = $("next") as HTMLButtonElement | null;
  if (pv) pv.disabled = at <= 0;
  if (nx) nx.disabled = at >= STEPS.length - 1;
}
function go(n: number): void {
  at = Math.max(0, Math.min(STEPS.length - 1, n));
  render();
}
function stopPlay(): void {
  if (timer) { clearInterval(timer); timer = 0; }
  const b = $("play"); if (b) b.textContent = "▶ 连播";
}
function togglePlay(): void {
  if (timer) { stopPlay(); return; }
  if (at >= STEPS.length - 1) at = 0;
  const b = $("play"); if (b) b.textContent = "⏸ 暂停";
  timer = window.setInterval(() => {
    if (at >= STEPS.length - 1) { stopPlay(); return; }
    go(at + 1);
  }, 700);
}
function load(raw: unknown): void {
  try {
    stopPlay();
    const r = stepsOf(raw);
    if (!r.steps.length) throw new Error("日志里没有可用的暂停点");
    STEPS = r.steps; LOG_VER = r.version; at = 0;
    ($("intro") as HTMLElement).style.display = "none";
    ($("viewer") as HTMLElement).style.display = "block";
    ($("summary") as HTMLElement).innerHTML = summaryOf(STEPS);
    render();
  } catch (e) {
    const box = $("err");
    if (box) { box.style.display = "block"; box.textContent = "读取失败：" + (e as Error).message; }
  }
}
async function readFile(f: File): Promise<void> {
  const text = await f.text();
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { throw new Error("不是合法 JSON"); }
  load(raw);
}

/* ---------- 事件 ---------- */
function failWith(e: unknown): void {
  const b = $("err");
  if (b) { b.style.display = "block"; b.textContent = "读取失败：" + (e instanceof Error ? e.message : String(e)); }
}
window.addEventListener("DOMContentLoaded", () => {
  const input = $("file") as HTMLInputElement | null;
  if (input) input.addEventListener("change", () => {
    const f = input.files && input.files[0];
    if (!f) return;
    readFile(f).catch(failWith).finally(() => { try { input.value = ""; } catch (e) {} });
  });
  const drop = $("intro");
  if (drop) {
    drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("drag"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
    drop.addEventListener("drop", e => {
      e.preventDefault(); drop.classList.remove("drag");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readFile(f).catch(failWith);
    });
  }
  $("prev")?.addEventListener("click", () => { stopPlay(); go(at - 1); });
  $("next")?.addEventListener("click", () => { stopPlay(); go(at + 1); });
  $("play")?.addEventListener("click", togglePlay);
  $("timeline")?.addEventListener("input", e => { stopPlay(); go(Number((e.target as HTMLInputElement).value)); });
  document.addEventListener("keydown", e => {
    if (!STEPS.length) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); stopPlay(); go(at - 1); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") { e.preventDefault(); stopPlay(); go(at + 1); }
    else if (e.key === "Home") { stopPlay(); go(0); }
    else if (e.key === "End") { stopPlay(); go(STEPS.length - 1); }
  });
});
/* 纯函数出口：测试与「控制台手动喂日志」都从这里取 */
export { stepsOf, eventsOf, PHASE_ZH, DICE_ZH };

/* 测试与调试入口（页面里也暴露一份，便于控制台手动喂日志验证） */
(window as unknown as { gcgReplay?: unknown }).gcgReplay = { stepsOf, eventsOf, load, go, get steps() { return STEPS; }, get at() { return at; } };
