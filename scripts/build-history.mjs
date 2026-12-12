#!/usr/bin/env node
/* 历史版本构建：piovium static-data 36 个正式版本 → 调整史 changelog。
 *
 *   node scripts/build-history.mjs --raw=C:/cache/history   # 用已下载快照
 *   node scripts/build-history.mjs --fetch                 # 直接拉取全部版本
 *
 * 输出 gi-data/history/changelog.json（构建期派生，随 dataset.gz 内联）。
 * 正常 npm run build 不访问网络；本脚本只在需要更新历史时手动运行。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://static-data.piovium.org/api/v5";
const argv = process.argv.slice(2);
const argOf = (k, d) => {
  const p = argv.find(a => a.startsWith(`--${k}=`));
  return p ? p.slice(k.length + 3) : d;
};
const DO_FETCH = argv.includes("--fetch");
const RAW_DIR = path.resolve(argOf("raw", path.join(ROOT, "gi-data/history/raw")));
const OUT = path.resolve(argOf("out", path.join(ROOT, "gi-data/history/changelog.json")));

const readJson = p => JSON.parse(fs.readFileSync(p, "utf8"));
const dataOf = j => (Array.isArray(j) ? j : (j && j.data) || []);
const stable = v => JSON.stringify(v ?? null);

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json();
}

async function ensureRaw(version) {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  for (const cat of ["characters", "entities", "keywords"]) {
    const p = path.join(RAW_DIR, `${version}-${cat}.json`);
    if (fs.existsSync(p) && fs.statSync(p).size > 0) continue;
    const j = await fetchJson(`${API}/data/${version}/CHS/${cat}`);
    fs.writeFileSync(p, JSON.stringify(j), "utf8");
  }
}

function flatten(chars, ents) {
  const m = new Map();
  for (const c of chars || []) m.set(`char:${c.id}`, c);
  for (const e of ents || []) m.set(`card:${e.id}`, e);
  return m;
}

/* rawDescription（带 color / sprite 标记的原始文本）不入 diff：运行时只渲染 description，
 * 旧值留着既没有读取点，又占掉 changelog 近三成体积。 */
const FIELDS = ["name", "description", "playingDescription", "playCost", "hp", "maxEnergy", "tags", "shareId", "sinceVersion", "cardFace", "relatedCharacterId"];
const BALANCE_FIELDS = new Set(["name", "description", "playCost", "hp", "maxEnergy", "tags"]);
const TEXT_FIELDS = new Set(["description", "playingDescription"]);
const SKILL_FIELDS = ["name", "description", "playCost", "type", "hidden"];

function diffRecord(a, b) {
  const fields = {};
  let kind = "metadata";
  for (const f of FIELDS) {
    if (stable(a?.[f]) === stable(b?.[f])) continue;
    fields[f] = [a?.[f] ?? null, b?.[f] ?? null];
    if (BALANCE_FIELDS.has(f)) kind = "balance";
    else if (TEXT_FIELDS.has(f) && kind === "metadata") kind = "text";
  }
  const as = new Map((a?.skills || []).map(s => [s.id, s]));
  const bs = new Map((b?.skills || []).map(s => [s.id, s]));
  const skills = [];
  for (const [id, sb] of bs) {
    const sa = as.get(id);
      if (!sa) { skills.push({ id, added: { name: sb.name, description: sb.description, playCost: sb.playCost } }); kind = "balance"; continue; }
    const changed = {};
    for (const f of SKILL_FIELDS) if (stable(sa[f]) !== stable(sb[f])) changed[f] = [sa[f] ?? null, sb[f] ?? null];
    if (Object.keys(changed).length) {
      skills.push({ id, changed });
      if (Object.keys(changed).some(f => ["name", "description", "playCost"].includes(f))) kind = "balance";
    }
  }
  for (const [id, sa] of as) if (!bs.has(id)) { skills.push({ id, removed: { name: sa.name, description: sa.description, playCost: sa.playCost } }); kind = "balance"; }
  if (!Object.keys(fields).length && !skills.length) return null;
  return { kind, fields, ...(skills.length ? { skills } : {}) };
}

async function main() {
  const meta = await fetchJson(`${API}/metadata`).catch(() => null);
  let versions;
  if (meta && Array.isArray(meta.availableVersions)) {
    versions = meta.availableVersions.filter(v => /^v\d+\./.test(v) && !/-/.test(v));
  } else {
    versions = fs.readdirSync(RAW_DIR)
      .filter(f => /^v\d+\.\d+\.\d+-characters\.json$/.test(f))
      .map(f => f.replace("-characters.json", ""))
      .sort((a, b) => {
        const x = a.match(/^v(\d+)\.(\d+)\.(\d+)/), y = b.match(/^v(\d+)\.(\d+)\.(\d+)/);
        return (+x[1] - +y[1]) || (+x[2] - +y[2]) || (+x[3] - +y[3]);
      });
  }
  if (DO_FETCH) for (const v of versions) { await ensureRaw(v); console.log("  fetched", v); }

  const changelog = { versions: [], latestVersion: versions.at(-1) || "", generatedAt: new Date().toISOString(), changes: {}, added: {}, removed: {} };
  let prev = null;
  for (const v of versions) {
    const cp = path.join(RAW_DIR, `${v}-characters.json`);
    const ep = path.join(RAW_DIR, `${v}-entities.json`);
    if (!fs.existsSync(cp) || !fs.existsSync(ep)) { console.warn("  skip missing", v); continue; }
    const chars = dataOf(readJson(cp)), ents = dataOf(readJson(ep));
    const cur = flatten(chars, ents);
    const added = [], removed = [];
    if (prev) {
      for (const k of cur.keys()) if (!prev.has(k)) added.push(k);
      /* 被移除的记录只留 key：运行时只用它判断「某版本里这张牌还在不在」（history.availableAt） */
      for (const k of prev.keys()) if (!cur.has(k)) removed.push(k);
      for (const [k, rec] of cur) {
        const old = prev.get(k);
        if (!old) continue;
        const d = diffRecord(old, rec);
        if (!d) continue;
        const id = k.split(":")[1];
        (changelog.changes[id] ||= []).push({ v, ...d });
      }
      if (added.length) changelog.added[v] = added;
      if (removed.length) changelog.removed[v] = removed;
    }
    changelog.versions.push(v);
    prev = cur;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(changelog), "utf8");
  const gz = (await import("node:zlib")).gzipSync(Buffer.from(JSON.stringify(changelog)));
  console.log(`历史 ${changelog.versions.length} 版本 / 变化记录 ${Object.keys(changelog.changes).length} / ${(JSON.stringify(changelog).length / 1024).toFixed(1)} KB → gz ${(gz.length / 1024).toFixed(1)} KB`);
  console.log("输出", OUT);
}

main().catch(e => { console.error(e); process.exit(1); });
