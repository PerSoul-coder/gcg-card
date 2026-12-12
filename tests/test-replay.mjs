/* 对局回放（gi-tcg gameLog）解析的回归测试：
 *   · revive 能还原 { $ } 引用 / $$ 定义占位 / 普通数组对象；
 *   · 每个暂停点提取回合、阶段、双方出战角色、生命、骰子、手牌；
 *   · 差量事件：受伤 / 回复 / 倒下 / 切换 / 宣布结束 / 获胜 / 进入新回合；
 *   · 坏数据（缺 store / log、不是 JSON 对象）给出明确错误而不是崩。
 *
 * replay.ts 是一个独立入口（不进主应用包），测试用 esbuild 单独打成 CJS 再载入；
 * 它在顶层只访问 window.addEventListener（DOMContentLoaded 回调不会触发），
 * 因此这里给出最小的 window / document stub。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "dist/.cache");
fs.mkdirSync(CACHE, { recursive: true });
const OUT = path.join(CACHE, "replay-test.cjs");
const r = spawnSync(
  process.execPath,
  [path.join(ROOT, "node_modules/esbuild/bin/esbuild"), path.join(ROOT, "src/replay.ts"),
    "--bundle", "--format=cjs", "--target=es2022", "--charset=utf8", `--outfile=${OUT}`],
  { cwd: ROOT, encoding: "utf8" },
);
if (r.status !== 0) throw new Error("构建回放测试包失败：\n" + (r.stderr || r.stdout || ""));

/* 最小浏览器 stub：回调不触发，仅满足顶层注册 */
globalThis.window = { addEventListener() {}, __GCG_NAMES: { chars: { 1101: "甘雨", 1102: "凯亚" }, entities: { 330001: "起手牌" } } };
globalThis.document = { getElementById() { return null; }, addEventListener() {} };
/* CJS 产物用 createRequire 载入（本测试文件自己是 ESM） */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { stepsOf, eventsOf, DICE_ZH } = require(OUT);

let fails = 0;
const assert = (cond, msg) => {
  if (cond) console.log("  ok:", msg);
  else { console.error("  FAIL:", msg); fails++; }
};

/* ---------- 构造日志 ---------- */
/* gi-tcg 的序列化：store 里放被引用的对象，{ $: n } 指向它，$$ 是「去数据包查定义」。
   下面刻意混用直接对象与引用，两条路径都走到。 */
const char = (id, hp, energy = 0, alive = true) => ({
  definition: { $$: "characters", id },
  variables: { health: hp, maxHealth: 10, energy, maxEnergy: 2, alive: alive ? 1 : 0 },
});
const player = (who, chars, activeId, extra = {}) => ({
  who, characters: chars, activeCharacterId: activeId,
  dice: [1, 1, 2, 8], hands: [{ definition: { $$: "entities", id: 330001 } }],
  supports: [], summons: [], combatStatuses: [], declaredEnd: false, hasDefeated: false, ...extra,
});
const st1 = {
  roundNumber: 1, currentTurn: 0, phase: "initActives", winner: null,
  players: [player(0, [char(1101, 10), char(1102, 10)], 1101), player(1, [char(1101, 10)], 1101, { hands: [] })],
};
const p2 = player(1, [char(1101, 10, 1)], 1101, { declaredEnd: true });  /* 对手充能 +1、宣布结束 */
const st2 = {
  roundNumber: 2, currentTurn: 1, phase: "action", winner: null,
  players: [
    player(0, [char(1101, 7), char(1102, 10)], 1102),         /* 甘雨受伤 3；切到凯亚 */
    p2,
  ],
};
/* 引用链：log 里的 s 指向 store[1]（st2 本体），st2.players[1] 再指向 store[2]（玩家 2）。
   真实日志里数组长度 ≥2 一律被编号缓存，这里刻意保留这条二级引用。 */
const st2Ref = { ...st2, players: [st2.players[0], { $: 2 }] };
const log = { v: "0.8.x-test", store: [null, st2Ref, p2], log: [ { s: st1, e: [], r: true }, { s: { $: 1 }, e: [], r: false } ] };

const { steps, version } = stepsOf(log);
assert(version === "0.8.x-test", "版本号透传");
assert(steps.length === 2, "两个暂停点都还原");
assert(steps[0].round === 1 && steps[0].phase === "initActives" && steps[0].players[0].chars.length === 2, "第 1 步：回合/阶段/角色数");
assert(steps[1].round === 2 && steps[1].players[1].chars.length === 1, "第 2 步经 { $ } 引用还原（含玩家 2 的二级引用）");
assert(steps[1].players[0].activeId === 1102 && steps[1].players[1].declaredEnd === true, "出战角色切换与「宣布结束」状态");
assert(steps[1].players[1].chars[0].energy === 1, "充能数值还原");

/* ---------- 差量事件 ---------- */
const ev0 = eventsOf(null, steps[0]);
assert(ev0.some(e => e.text.includes("开局")) && ev0.some(e => e.text.includes("甘雨")), "首步：开局摘要含角色名（来自名字表）");
const ev1 = eventsOf(steps[0], steps[1]);
assert(ev1.some(e => e.cls === "round" && e.text.includes("第 2 回合")), "事件：进入新回合");
assert(ev1.some(e => e.cls === "dmg" && e.text.includes("甘雨") && e.text.includes("受到 3 伤害")), "事件：受伤数值");
assert(ev1.some(e => e.cls === "switch" && e.text.includes("切换到") && e.text.includes("凯亚")), "事件：切换角色");
assert(ev1.some(e => e.cls === "end" && e.text.includes("宣布结束")), "事件：宣布结束回合");
assert(ev1.some(e => e.cls === "heal" && e.text.includes("充能 +1")), "事件：充能");
assert(ev1.some(e => e.text.includes("抽牌")), "事件：抽牌（手牌数变化）");

/* 倒下与胜者 */
const st3 = {
  roundNumber: 3, currentTurn: 0, phase: "gameEnd", winner: 0,
  players: [
    player(0, [char(1101, 0, 0, false), char(1102, 4)], 1102),
    player(1, [char(1101, 0, 0, false)], 1101, { hasDefeated: true }),
  ],
};
const ev2 = eventsOf(steps[1], stepsOf({ store: [], log: [{ s: st3 }] }).steps[0]);
assert(ev2.some(e => e.cls === "die" && e.text.includes("甘雨") && e.text.includes("倒下")), "事件：角色倒下");
assert(ev2.some(e => e.cls === "win" && e.text.includes("玩家 1 获胜")), "事件：对局结束与胜者");

/* 无变化步骤也给一行说明（不能让面板空白得像坏了） */
const evSame = eventsOf(steps[1], steps[1]);
assert(evSame.length === 1 && evSame[0].text.includes("无可见变化"), "同状态：给出「无可见变化」说明");

/* ---------- 坏数据 ---------- */
let threw = false;
try { stepsOf({ log: [] }); } catch (e) { threw = (e.message || "").includes("store"); }
assert(threw, "缺 store：报「不是 gi-tcg gameLog」");
threw = false;
try { stepsOf([1, 2, 3]); } catch (e) { threw = true; }
assert(threw, "非对象输入：抛错而不是静默");
assert(stepsOf({ store: [], log: [] }).steps.length === 0, "空日志：0 个步骤（不炸）");

/* 骰子标签表：1~8 全覆盖，值来自 proto（1 冰 … 8 万能） */
assert(DICE_ZH[1].label === "冰" && DICE_ZH[7].label === "草" && DICE_ZH[8].label === "万能", "骰子类型映射（proto 枚举）");

console.log(fails ? `\n存在失败项（${fails}）` : "\n全部通过");
process.exit(fails ? 1 : 0);
