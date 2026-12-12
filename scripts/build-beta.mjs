#!/usr/bin/env node
/* beta 前瞻构建：piovium beta 通道 vs latest，输出轻量差异包。
 *
 *   node scripts/build-beta.mjs --raw=C:/cache/beta
 *   node scripts/build-beta.mjs --fetch
 *
 * 只输出“新增卡摘要 + 已有卡字段改动”，不把 beta 卡放进正式卡池。
 * 默认关闭，由运行时设置开启；不参与构筑/分享码。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://static-data.piovium.org/api/v5";
const argv = process.argv.slice(2);
const argOf = (k, d) => { const p = argv.find(a => a.startsWith(`--${k}=`)); return p ? p.slice(k.length + 3) : d; };
const DO_FETCH = argv.includes("--fetch");
const RAW_DIR = path.resolve(argOf("raw", path.join(ROOT, "gi-data/beta-raw")));
const OUT = path.resolve(argOf("out", path.join(ROOT, "gi-data/beta.json")));

const readJson = p => JSON.parse(fs.readFileSync(p, "utf8"));
const dataOf = j => (Array.isArray(j) ? j : (j && j.data) || []);
const stable = v => JSON.stringify(v ?? null);
const TYPE_ZH = {
  GCG_CARD_MODIFY: "装备牌", GCG_CARD_EVENT: "事件牌", GCG_CARD_ASSIST: "支援牌",
  GCG_CARD_STATE: "状态", GCG_CARD_SUMMON: "召唤物", GCG_CARD_ONSTAGE: "队伍状态",
  GCG_CARD_ATTACHMENT: "附加状态",
};
const elemOf = tags => (tags || []).find(t => /^GCG_TAG_ELEMENT_/.test(t))?.replace("GCG_TAG_ELEMENT_", "") || "";
const FIELDS = ["name", "description", "playingDescription", "playCost", "hp", "maxEnergy", "tags", "sinceVersion"];
const verTuple = s => { const m = /^v(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(s || "")); return m ? [+m[1], +m[2], +(m[3] || 0)] : [0, 0, 0]; };

async function fetchTo(name, url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  const j = await r.json();
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.writeFileSync(path.join(RAW_DIR, `${name}.json`), JSON.stringify(j), "utf8");
  return j;
}
async function readOrFetch(name) {
  const p = path.join(RAW_DIR, `${name}.json`);
  if (fs.existsSync(p) && fs.statSync(p).size > 0) return readJson(p);
  if (!DO_FETCH) throw new Error(`缺少 ${p}；请加 --fetch`);
  const [v, cat] = name.split("-");
  return fetchTo(name, `${API}/data/${v}/${cat === "chars" ? "CHS/characters" : "CHS/entities"}`);
}

const toBetaRecord = (x, kind) => ({
  key: `${kind === "char" ? "char" : "card"}:${x.id}`,
  id: Number(x.id),
  kind,
  name: String(x.name || ""),
  typeRaw: x.type || (kind === "char" ? "GCG_CARD_CHARACTER" : ""),
  typeZh: kind === "char" ? "角色牌" : (TYPE_ZH[x.type] || "卡牌"),
  element: elemOf(x.tags),
  hp: kind === "char" ? (x.hp ?? null) : null,
  energy: kind === "char" ? (x.maxEnergy ?? null) : 0,
  share: x.shareId ?? null,
  effect: String(x.description || ""),
  story: String(x.storyText || ""),
  art: !!x.cardFace,
  tags: x.tags || [],
  playCost: x.playCost || [],
  sinceVersion: x.sinceVersion || "",
});

async function main() {
  const latestChars = dataOf(await readOrFetch("latest-chars"));
  const latestEnts = dataOf(await readOrFetch("latest-entities"));
  const betaChars = dataOf(await readOrFetch("beta-chars"));
  const betaEnts = dataOf(await readOrFetch("beta-entities"));
  const latest = new Map([...latestChars, ...latestEnts].map(x => [Number(x.id), x]));
  const added = [], changed = [];
  for (const [list, kind] of [[betaChars, "char"], [betaEnts, "card"]]) {
    for (const x of list) {
      const old = latest.get(Number(x.id));
      if (!old) { added.push(toBetaRecord(x, kind)); continue; }
      const fields = {};
      for (const f of FIELDS) if (stable(old[f]) !== stable(x[f])) fields[f] = [old[f] ?? null, x[f] ?? null];
      if (Object.keys(fields).length) changed.push({ id: String(x.id), name: String(x.name || ""), fields });
    }
  }
  const version = [...betaChars, ...betaEnts].map(x => x.sinceVersion).filter(Boolean).sort((a, b) => {
    const x = verTuple(a), y = verTuple(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  }).at(-1) || "beta";
  const payload = { version, generatedAt: new Date().toISOString(), added, changed };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUT, json, "utf8");
  const gz = zlib.gzipSync(Buffer.from(json));
  console.log(`beta ${version}：新增 ${added.length} / 改动 ${changed.length} / ${(json.length / 1024).toFixed(1)} KB → gz ${(gz.length / 1024).toFixed(1)} KB`);
  console.log("输出", OUT);
}

main().catch(e => { console.error(e); process.exit(1); });
