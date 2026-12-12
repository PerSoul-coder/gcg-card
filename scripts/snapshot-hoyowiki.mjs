#!/usr/bin/env node
/* HoYoWiki（观测枢）七圣召唤条目快照 —— 构建期一次性读取，产物随数据集内联。
 *
 *   node scripts/snapshot-hoyowiki.mjs [--force] [--menu=17,18,19,46]
 *
 * 用途（只取事实性元数据）：
 *   · 获取方式原文（比 genshin-db 的 source 覆盖更全，措辞更完整）；
 *   · 官方牌面变体的名称与图片地址（普通 / 影幻 / 璀璨——图片仍由官方托管，只展示）；
 *   · 筛选属性（元素 / 阵营 / 类型 / 标签 / 费用）与「相关卡牌 / 使用角色 / 天赋牌」关联。
 * 不取：故事与攻略正文、技能描述（本项目已有 piovium 的结构化技能数据）。
 *
 * 接口（2026-12 实测，站点前端包里的真实路由；非公开 API，仅做低频构建期快照）：
 *   POST /hoyowiki/genshin/wapi/get_entry_page_list?lang=zh-cn
 *        {"filters":[],"menu_id":"18","page_num":1,"page_size":30,"use_es":"true"}
 *   GET  /hoyowiki/genshin/wapi/entry_page?lang=zh-cn&entry_page_id=<id>
 *        → data.page.modules[].components[]，component_id 为 baseInfo / talent / tcg / gallery_character…
 * 菜单：17 角色牌 / 18 行动牌 / 19 魔物牌 / 46 牌盒（父菜单 16 七圣召唤）。
 *
 * 条目与本项目记录按「名称」在数据集构建期对齐，这里的 name 保持原始中文名不改写。
 * 原始响应缓存在 gi-data/_cache/hoyowiki/（不入库）；产物先写临时文件、成功后原子替换。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "gi-data/_cache/hoyowiki");
const OUT_DIR = path.join(ROOT, "gi-data/community");
const OUT = path.join(OUT_DIR, "hoyowiki.json");

const argv = process.argv.slice(2);
const FORCE = argv.includes("--force");
const DELAY_MS = (() => {
  const a = argv.find(x => x.startsWith("--delay="));
  const n = a ? Number(a.split("=")[1]) : NaN;
  return Number.isFinite(n) && n >= 100 ? n : 300;
})();
const menuArg = argv.find(x => x.startsWith("--menu="));
const MENUS = (menuArg ? menuArg.slice(7) : "17,18,19,46").split(",").filter(x => ["17", "18", "19", "46"].includes(x));
const CATEGORY = { 17: "角色牌", 18: "行动牌", 19: "魔物牌", 46: "牌盒" };

const BASE = "https://sg-wiki-api.hoyolab.com/hoyowiki/genshin/wapi";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Referer": "https://wiki.hoyolab.com/",
  "Origin": "https://wiki.hoyolab.com",
  "x-rpc-language": "zh-cn",
  "Content-Type": "application/json",
};

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let requests = 0;
let lastAt = 0;
/* 风控是硬停：不重试、不换头绕过——宁可放弃这份可选快照。 */
async function call(file, url, body) {
  const cachePath = path.join(CACHE, file);
  if (!FORCE && fs.existsSync(cachePath)) {
    try { return JSON.parse(fs.readFileSync(cachePath, "utf8")); } catch (e) { /* 缓存损坏 → 重抓 */ }
  }
  const wait = lastAt + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAt = Date.now();
  requests++;
  const res = await fetch(url, { method: body ? "POST" : "GET", headers: HEADERS, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 403 || res.status === 429) throw new Error(`接口拒绝访问（HTTP ${res.status}），疑似风控，已停止`);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new Error(`响应不是 JSON（HTTP ${res.status}）：${text.slice(0, 80)}`); }
  if (json.retcode !== 0) throw new Error(`接口返回 retcode=${json.retcode}（${json.message}）`);
  fs.writeFileSync(cachePath, JSON.stringify(json));
  return json;
}

/* ---------- 文本清洗 ---------- */
const NAMED = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", middot: "·", hellip: "…", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’" };
const decodeEntities = s => String(s || "")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, k) => (k.toLowerCase() in NAMED ? NAMED[k.toLowerCase()] : m));
const plain = s => decodeEntities(String(s || "")
  .replace(/<br\s*\/?>/gi, "\n")
  .replace(/<\/p>\s*<p[^>]*>/gi, "\n")
  .replace(/<[^>]+>/g, ""))
  .replace(/[\p{Cf}\p{Cc}]/gu, " ")
  .split("\n").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean)
  .join("\n");

/* 结构化关联值：$[{…},{…}]$ */
function parseLinks(raw) {
  const m = /^\$\[([\s\S]*)\]\$$/.exec(String(raw || "").trim());
  if (!m) return null;
  try {
    const arr = JSON.parse("[" + m[1] + "]");
    return (Array.isArray(arr) ? arr : []).map(x => ({ name: String(x.name || ""), ep: String(x.ep_id || ""), menu: String(x._menuId || x.menuId || "") })).filter(x => x.name);
  } catch (e) { return null; }
}

/* baseInfo：逐条解析为「纯文本行」或「结构化关联」 */
function readBaseInfo(d) {
  const info = {};
  const links = {};
  for (const row of (d && Array.isArray(d.list) ? d.list : [])) {
    const key = plain(row.key);
    if (!key || !Array.isArray(row.value)) continue;
    const first = row.value[0];
    const lk = parseLinks(first);
    if (lk) { if (lk.length) links[key] = lk; continue; }
    const txt = plain(row.value.join("\n")).slice(0, 400);
    if (txt && txt !== "-") info[key] = txt;
  }
  return { info, links };
}

(async () => {
  const startedAt = new Date();
  const entries = [];
  for (const menu of MENUS) {
    const totalSeen = new Set();
    for (let page = 1; ; page++) {
      const list = await call(`list-${menu}-p${page}.json`, `${BASE}/get_entry_page_list?lang=zh-cn`, {
        filters: [], menu_id: menu, page_num: page, page_size: 30, use_es: "true",
      });
      const rows = (list.data && list.data.list) || [];
      for (const r of rows) {
        const id = String(r.entry_page_id || "");
        if (!id || totalSeen.has(id)) continue;
        totalSeen.add(id);
        const filter = {};
        for (const [k, v] of Object.entries(r.filter_values || {})) {
          const vals = (v && Array.isArray(v.values) ? v.values : []).map(plain).filter(x => x && x !== "-");
          if (vals.length) filter[k.replace(/^card_(character|action|monster)_/, "")] = vals.join(" / ");
        }
        entries.push({ entryId: id, name: plain(r.name), menu, category: CATEGORY[menu], filter });
      }
      if (!rows.length || rows.length < 30 || page >= 40) break;
    }
    console.log(`  菜单 ${menu}（${CATEGORY[menu]}）：${totalSeen.size} 条`);
  }

  /* 详情 */
  const compSeen = {};
  let withObtain = 0, withVariants = 0, withLinks = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const j = await call(`entry-${e.entryId}.json`, `${BASE}/entry_page?lang=zh-cn&entry_page_id=${e.entryId}`);
    const p = (j.data && j.data.page) || {};
    if (!p.name) { e.missing = true; continue; }
    e.info = {};
    e.links = {};
    e.variants = [];
    for (const m of p.modules || []) {
      for (const c of m.components || []) {
        compSeen[c.component_id] = (compSeen[c.component_id] || 0) + 1;
        let d = c.data;
        if (typeof d !== "object") { try { d = JSON.parse(d); } catch (err) { d = null; } }
        if (!d || typeof d !== "object") continue;
        if (c.component_id === "baseInfo") {
          const { info, links } = readBaseInfo(d);
          Object.assign(e.info, info);
          Object.assign(e.links, links);
        } else if (c.component_id === "tcg") {
          for (const im of d.header_imgs || []) {
            const url = String(im.img_url || "");
            if (!/^https?:\/\//.test(url)) continue;
            e.variants.push({ label: plain(im.img_desc) || "普通牌面", url });
          }
        } else if (c.component_id === "gallery_character") {
          /* 画廊里的「头像」：魔物牌多数没有牌面条目，只有这一张官方图 */
          for (const im of d.list || []) {
            if (plain(im.key) === "头像" && /^https?:\/\//.test(String(im.img || ""))) { e.avatar = String(im.img); break; }
          }
        }
      }
    }
    /* 获取方式的键名随条目模板而异：角色牌写「入手方式 / 获取方式」，行动牌写
       「获取途径 / 获取方式」，魔物牌与牌盒写「来源 / 获取方式」——按语义集合匹配。 */
    const obtainKey = Object.keys(e.info).find(k => /获取方式|获取途径|入手方式|来源/.test(k));
    e.obtain = obtainKey ? e.info[obtainKey] : "";
    if (e.obtain) withObtain++;
    if (e.variants.length > 1) withVariants++;
    if (Object.keys(e.links).length) withLinks++;
    if ((i + 1) % 100 === 0) console.log(`  详情 ${i + 1}/${entries.length}…`);
  }

  const out = {
    snapshotAt: startedAt.toISOString(),
    source: "https://wiki.hoyolab.com/genshin/zh/entry/",
    entries: entries.filter(e => !e.missing).map(e => ({
      entryId: e.entryId, name: e.name, menu: e.menu, category: e.category,
      filter: e.filter,
      obtain: e.obtain || undefined,
      avatar: e.avatar || undefined,
      variants: e.variants.length > 1 ? e.variants : undefined,
      info: Object.keys(e.info).length ? e.info : undefined,
      links: Object.keys(e.links).length ? e.links : undefined,
    })),
    components: compSeen,
    notes: [
      "官方观测枢条目的事实性元数据快照（获取方式 / 牌面变体地址 / 属性与关联）；图片仍由官方托管，应用内只展示。",
      "与本项目记录按名称在数据集构建期对齐；条目里没有独立的平衡调整模块，调整史以 piovium 版本差分为准。",
    ],
  };
  const tmp = OUT + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, OUT);
  console.log(`观测枢快照完成：${out.entries.length} 条（本次请求 ${requests} 次）`);
  console.log(`  有获取方式 ${withObtain} · 有牌面变体 ${withVariants} · 有关联 ${withLinks}`);
  console.log(`  组件分布：${JSON.stringify(compSeen)}`);
  console.log(`  输出 ${path.relative(ROOT, OUT)}（${(fs.statSync(OUT).size / 1024).toFixed(1)} KB）`);
})().catch(e => {
  console.error("快照失败：" + e.message);
  process.exit(1);
});
