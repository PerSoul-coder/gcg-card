#!/usr/bin/env node
/* 官方「卡牌广场」牌组样本快照 —— 构建期一次性采样，产物随数据集内联。
 *
 *   node scripts/snapshot-cardsquare.mjs                 读缓存 / 补抓，最多 50 页
 *   node scripts/snapshot-cardsquare.mjs --pages=80      放宽页数上限（每页 20 套）
 *   node scripts/snapshot-cardsquare.mjs --force        忽略缓存重新抓取
 *
 * 为什么要快照：官方没有公开的胜率 / 天梯接口，牌组广场是唯一能反映「大家实际在
 * 用什么牌」的公开样本。它只能回答「出现得多不多」，回答不了「强不强」——
 * 数据集里与界面上都按「样本热度，非胜率」口径呈现，并带上样本量与快照日期。
 *
 * 只存结构化字段：分享码、角色 / 行动牌 id 与份数、标题、作者昵称（署名用）、
 * 点赞 / 浏览 / 收藏、创建时间、是否在匹配池。不存正文、视频、图片与账号 id。
 * 需要下架某套牌组：把它的分享码写进 gi-data/community/exclude.json 后重跑
 * build:dataset 即可（快照产物本身不用重抓）。
 *
 * 接口（2026-12 实测，非公开 API，仅做低频构建期快照）：
 *   POST /event/cardsquare/actions?lang=zh-cn            行动牌目录（307）
 *   GET  /event/cardsquare/common_conf?lang=zh-cn         筛选项（元素 / 类型 / 标签 / 费用）
 *   POST /event/cardsquare/index?lang=zh-cn               牌组信息流，游标翻页：
 *        {"query":{"limit":20,"offset":0,...},"next_page_token":"<上一页返回值>"}
 *        offset / sort_type 实测都不改变顺序（固定为推荐序），翻页只认 next_page_token。
 *
 * 原始响应缓存在 gi-data/_cache/cardsquare/（不入库），重新运行只补缺失的页；
 * 派生产物先写临时文件、全部成功后再原子替换，失败不会覆盖已有快照。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "gi-data/_cache/cardsquare");
const OUT_DIR = path.join(ROOT, "gi-data/community");
const OUT = path.join(OUT_DIR, "cardsquare.json");

const argv = process.argv.slice(2);
const num = (k, d) => {
  const a = argv.find(x => x.startsWith(`--${k}=`));
  const n = a ? Number(a.split("=")[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : d;
};
const FORCE = argv.includes("--force");
const MAX_PAGES = num("pages", 50);
const DELAY_MS = num("delay", 400);

const BASE = "https://api-takumi.mihoyo.com/event/cardsquare";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Referer": "https://act.mihoyo.com/",
  "Origin": "https://act.mihoyo.com",
  "x-rpc-language": "zh-cn",
  "x-rpc-client_type": "4",
  "Content-Type": "application/json",
};

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let requests = 0;
let lastAt = 0;
/* 风控是硬停：不重试、不换头绕过——宁可这一次快照少几页。 */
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

/* 标题 / 昵称清洗：去首尾空白、折叠空白，并剥掉不可见的格式字符（零宽、双向控制、
   软连字符等 —— 实测有标题整串由 U+202B/U+202C 组成，照原样入库只会渲染成「空白标题」
   或把界面上的相邻文字顺序打乱）。 */
const clip = (s, n) => String(s || "")
  .replace(/[\p{Cf}\p{Cc}]/gu, " ")
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, n);

(async () => {
  const startedAt = new Date();
  const rolesJ = await call("roles.json", `${BASE}/roles?lang=zh-cn`);
  const actionsJ = await call("actions.json", `${BASE}/actions?lang=zh-cn`, {});
  const confJ = await call("common_conf.json", `${BASE}/common_conf?lang=zh-cn`);

  const roles = (rolesJ.data.roles || []).map(r => ({
    id: Number(r.basic.item_id), name: String(r.basic.name || ""),
    element: r.element ?? null, hp: r.hp ?? null,
  })).filter(r => Number.isFinite(r.id) && r.name);
  const cards = (actionsJ.data.actions || []).map(a => ({
    id: Number(a.basic.item_id), name: String(a.basic.name || ""),
    type: a.card_type ?? null, cost: a.skill_value ?? null, energy: a.energy_cost ?? null, max: a.basic.max_cnt ?? null,
  })).filter(c => Number.isFinite(c.id) && c.name);
  if (roles.length < 100 || cards.length < 200) throw new Error(`目录规模异常：角色 ${roles.length} / 行动牌 ${cards.length}`);

  /* 信息流：游标翻页。每页原始响应单独落缓存，重跑只补缺页。 */
  const decks = [];
  const seenCode = new Map();
  let token = "";
  let pages = 0;
  for (; pages < MAX_PAGES; pages++) {
    const page = await call(`feed-p${String(pages).padStart(3, "0")}.json`, `${BASE}/index?lang=zh-cn`, {
      query: { region: "", version: "", limit: 20, offset: pages * 20, sort_type: "like", use_es: "true" },
      ...(token ? { next_page_token: token } : {}),
    });
    const list = (page.data && page.data.list) || [];
    if (!list.length) break;
    for (const d of list) {
      if (!d || d.is_deleted || d.is_block || !Array.isArray(d.role_cards) || !Array.isArray(d.action_cards)) continue;
      const chars = d.role_cards.map(r => Number(r.basic && r.basic.item_id));
      const count = new Map();
      for (const a of d.action_cards) {
        const id = Number(a.basic && a.basic.item_id);
        if (!Number.isFinite(id)) { count.set(NaN, 1); break; }
        count.set(id, (count.get(id) || 0) + 1);
      }
      const cardsArr = [...count].map(([id, n]) => [id, n]);
      if ([...count.keys()].some(id => !Number.isFinite(id))) continue;   /* 结构化内容残缺的帖子不要 */
      /* 同一套牌组可能被多次转发：以「角色 + 行动牌」内容去重，保留点赞最高的一条 */
      const sig = JSON.stringify([chars, cardsArr.sort((a, b) => a[0] - b[0])]);
      const rec = {
        code: String(d.card_code || ""),
        title: clip(d.title, 40),
        author: clip(d.nickname, 20),
        at: Number(d.created_at) || 0,
        likes: Number(d.like_cnt) || 0,
        views: Number(d.view_cnt) || 0,
        favs: Number(d.favour_cnt) || 0,
        inPool: !!d.is_in_match_pool,
        chars,
        cards: cardsArr,
      };
      const prev = seenCode.get(sig);
      if (prev) { if (rec.likes > prev.likes) Object.assign(prev, rec); continue; }
      seenCode.set(sig, rec);
      decks.push(rec);
    }
    token = String((page.data && page.data.next_page_token) || "");
    if (!token) { pages++; break; }
  }

  const sum30 = decks.filter(d => d.cards.reduce((a, [, n]) => a + n, 0) === 30).length;
  const out = {
    snapshotAt: startedAt.toISOString(),
    source: `${BASE}/`,
    catalog: { roles, cards, conf: confJ.data || {} },
    decks,
    notes: [
      "官方牌组广场信息流（推荐序）的构建期快照；只能反映出现频率，不含胜率。",
      "仅存结构化字段：分享码 / 角色 / 行动牌 / 标题 / 作者昵称 / 互动数 / 时间；不含正文、视频、图片与账号 id。",
    ],
  };
  const tmp = OUT + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, OUT);
  const by = Object.fromEntries([["角色", roles.length], ["行动牌", cards.length]]);
  console.log(`卡牌广场快照完成：目录 ${JSON.stringify(by)} · 牌组 ${decks.length} 套（${pages} 页，本次请求 ${requests} 次）`);
  console.log(`  行动牌合计 30 张：${sum30}/${decks.length} · 在匹配池：${decks.filter(d => d.inPool).length}`);
  const span = decks.map(d => d.at).filter(Boolean).sort((a, b) => a - b);
  if (span.length) console.log(`  创建时间跨度：${new Date(span[0] * 1000).toISOString().slice(0, 10)} ~ ${new Date(span.at(-1) * 1000).toISOString().slice(0, 10)}`);
  console.log(`  输出 ${path.relative(ROOT, OUT)}（${(fs.statSync(OUT).size / 1024).toFixed(1)} KB）`);
})().catch(e => {
  console.error("快照失败：" + e.message);
  process.exit(1);
});
