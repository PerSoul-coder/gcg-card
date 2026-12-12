#!/usr/bin/env node
/* KQM 策展牌组快照 —— 构建期读取，产物随数据集内联。
 *
 *   node scripts/snapshot-kqm.mjs [--force]
 *
 * 来源：KQM-git/genshin-tcg-deck-list（Apache-2.0；2024-03 起未再更新，牌组停留在
 * 3.x / 4.0 版本）。在本项目里只作「经典参考牌组」，并在界面上标明它的版本年代——
 * 它不代表当前环境。每套牌组的 last_updated_version 可配合时间机器回看当时牌面。
 *
 * 仓库里每套牌组是 content/decks/<slug>.md，YAML 头里有：
 *   deck_code（KQM 自己的紧凑码：'!!' + 3 个角色的 2 位码 + 每张行动牌一个 '.XX'）
 *   name / tags / description / good_against / bad_against / video_url / last_updated_version
 * 2 位码 → 英文卡名的对照表是 content/cardcodes.csv。英文卡名 → 本项目记录的映射
 * 在 build-dataset 里按记录的 englishName 完成，这里只存英文名与结构。
 *
 * 只取结构化字段与一句简介（≤160 字符）与视频链接；正文攻略不入库，界面外链原帖。
 * 原始文件缓存在 gi-data/_cache/kqm/（不入库）。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "gi-data/_cache/kqm");
const OUT_DIR = path.join(ROOT, "gi-data/community");
const OUT = path.join(OUT_DIR, "kqm.json");
const FORCE = process.argv.includes("--force");

const OWNER = "KQM-git", REPO = "genshin-tcg-deck-list";
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const UA = "gcg-card-snapshot (build-time; +https://github.com/PerSoul-coder/gcg-card)";

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getText(file, url) {
  const p = path.join(CACHE, file);
  if (!FORCE && fs.existsSync(p)) return fs.readFileSync(p, "utf8");
  await sleep(250);
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/vnd.github.raw" } });
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
  const text = await res.text();
  fs.writeFileSync(p, text, "utf8");
  return text;
}

/* 极简 YAML 头解析：只认这个仓库实际用到的形状（单行值、字符串列表、列表的列表）。 */
function parseFrontmatter(md) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!m) return null;
  const out = {};
  let key = null;
  for (const raw of m[1].split(/\r?\n/)) {
    if (/^\s*#/.test(raw) || !raw.trim()) continue;
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(raw);
    if (kv && !/^\s/.test(raw)) {
      key = kv[1];
      const v = kv[2].trim();
      out[key] = v === "" ? [] : v.replace(/^['"]|['"]$/g, "");
      continue;
    }
    const li = /^(\s*)-\s*(.*)$/.exec(raw);
    if (li && key) {
      const item = li[2].trim().replace(/^['"]|['"]$/g, "");
      const list = out[key];
      if (li[1].length >= 4 && Array.isArray(list) && list.length && Array.isArray(list[list.length - 1])) {
        if (item) list[list.length - 1].push(item);
      } else if (li[1].length >= 4 && Array.isArray(list)) {
        list.push(item ? [item] : []);
      } else if (item) list.push(item);
    }
  }
  return out;
}

function parseCsv(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(",");
    if (i < 0) continue;
    const code = line.slice(0, i).trim().toUpperCase();
    const name = line.slice(i + 1).trim().replace(/^"|"$/g, "");
    if (code && name) map.set(code, name);
  }
  return map;
}

const unescape = s => s.replace(/\\"/g, '"').replace(/\\'/g, "'");

(async () => {
  const tree = JSON.parse(await getText("tree.json", `${API}/git/trees/master?recursive=1`));
  const files = tree.tree.filter(t => t.type === "blob" && /^content\/decks\/[^/]+\.md$/.test(t.path)).map(t => t.path).sort();
  const csv = parseCsv(await getText("cardcodes.csv", `${API}/contents/content/cardcodes.csv`));
  const commit = tree.sha;

  const decks = [];
  const unknownCodes = new Set();
  for (const f of files) {
    const md = await getText(path.basename(f), `${API}/contents/${f}`);
    const fm = parseFrontmatter(md);
    if (!fm || !fm.deck_code) { console.log(`  ⚠ ${f}：没有 deck_code，跳过`); continue; }
    /* 解码规则照搬仓库 pages/deck-viewer.vue：去掉 !! 与 = 后，按「可选的点 + 2 位码」
       切 token；前 3 个是角色，其余带点的 ×2、不带点的 ×1（连写的码没有点，是 ×1）。 */
    const tokens = String(fm.deck_code).replace(/[!=?]/g, "").match(/\.?.{2}/g) || [];
    const nameOf = tok => csv.get(tok.replace(".", "").toUpperCase()) || "";
    const chars = tokens.slice(0, 3).map(nameOf);
    const counts = new Map();
    for (const tok of tokens.slice(3)) {
      const name = nameOf(tok);
      if (!name) { unknownCodes.add(tok); continue; }
      counts.set(name, (counts.get(name) || 0) + (tok.includes(".") ? 2 : 1));
    }
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    decks.push({
      name: unescape(String(fm.name || path.basename(f, ".md"))),
      slug: path.basename(f, ".md"),
      version: String(fm.last_updated_version || ""),
      tags: (fm.tags || []).map(String),
      chars,
      cards: [...counts].map(([name, n]) => [name, n]),
      total,
      note: unescape(String(fm.description || "")).replace(/\s+/g, " ").trim().slice(0, 160),
      video: String(fm.video_url || ""),
      goodAgainst: [].concat(...(Array.isArray(fm.good_against) ? fm.good_against : [])),
      badAgainst: [].concat(...(Array.isArray(fm.bad_against) ? fm.bad_against : [])),
    });
  }

  const out = {
    snapshotAt: new Date().toISOString(),
    repo: `${OWNER}/${REPO}`,
    url: `https://github.com/${OWNER}/${REPO}`,
    license: "Apache-2.0",
    commit,
    decks,
    notes: [
      "KQM 策展牌组：2024-03 后未再更新，版本停留在 3.x / 4.0，只作经典参考，不代表当前环境。",
      "英文卡名 → 本项目记录的映射在数据集构建期完成；未匹配的牌组不进入数据集。",
    ],
  };
  const tmp = OUT + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, OUT);
  console.log(`KQM 牌组快照完成：${decks.length} 套（commit ${commit.slice(0, 8)}）`);
  console.log(`  版本分布：${JSON.stringify(decks.reduce((a, d) => (a[d.version || "?"] = (a[d.version || "?"] || 0) + 1, a), {}))}`);
  console.log(`  行动牌合计：${decks.map(d => d.total).join(" / ")}`);
  if (unknownCodes.size) console.log(`  ⚠ 码表缺失的卡牌码：${[...unknownCodes].join(", ")}`);
})().catch(e => {
  console.error("快照失败：" + e.message);
  process.exit(1);
});
