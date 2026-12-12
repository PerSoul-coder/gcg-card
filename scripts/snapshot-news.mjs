#!/usr/bin/env node
/* 米游社「七圣召唤」相关公告 / 热斗模式 / 版本说明 快照 —— 构建期读取，产物随数据集内联。
 *
 *   node scripts/snapshot-news.mjs [--force] [--limit=240]
 *
 * 米游社没有独立的七圣召唤版块，相关内容散在官方公告（版块 28）、酒馆（26）、
 * 攻略（43）等处。这里用站内匿名搜索按关键词收集帖子标题，再逐帖读详情以取得
 * 官方标识、版块名、互动数与正文摘要。只存：帖子 id / 标题 / 发布时间 / 版块 /
 * 是否官方 / ≤140 字摘要 / 帖子链接；官方「热斗模式」公告另外抽取档期与规则条目
 * （〓特殊规则〓下的 ● 行，各 ≤120 字）——它们是短小的事实性说明，正文全文不入库，
 * 界面一律外链原帖。
 *
 * 接口（2026-12 实测，匿名可读，不需要 DS / Cookie）：
 *   GET https://bbs-api.miyoushe.com/post/wapi/searchPosts?gids=2&keyword=<词>&size=20[&last_id=<游标>]
 *   GET https://bbs-api.miyoushe.com/post/wapi/getPostFull?gids=2&post_id=<id>&read=1
 *        → data.post.{post, user, forum, topics, stat, is_official_master}
 *
 * 不伪造签名、不绕过风控；403/429 或异常 retcode 直接停止。原始响应缓存在
 * gi-data/_cache/miyoushe/（不入库）；产物先写临时文件、成功后原子替换。 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "gi-data/_cache/miyoushe");
const OUT_DIR = path.join(ROOT, "gi-data/community");
const OUT = path.join(OUT_DIR, "news.json");

const argv = process.argv.slice(2);
const FORCE = argv.includes("--force");
const num = (k, d) => {
  const a = argv.find(x => x.startsWith(`--${k}=`));
  const n = a ? Number(a.split("=")[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : d;
};
const LIMIT = num("limit", 240);
const DELAY_MS = num("delay", 300);

/* 关键词按信息价值排序：前两组直接命中最关心的内容（热斗档期、版本调整说明）。 */
const KEYWORDS = [
  "七圣召唤 热斗模式", "热斗模式", "七圣召唤 更新说明", "七圣召唤 调整", "七圣召唤 牌组",
  "七圣召唤 邀约", "七圣召唤 挑战", "七圣召唤 赛事", "七圣召唤 活动", "七圣召唤",
];
const TITLE_RE = /七圣召唤|热斗模式|牌组|角色牌|行动牌|召唤牌/;
const BASE = "https://bbs-api.miyoushe.com/post/wapi";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Referer": "https://www.miyoushe.com/",
  "x-rpc-language": "zh-cn",
  "x-rpc-client_type": "4",
};

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let requests = 0;
let lastAt = 0;
async function call(file, url) {
  const cachePath = path.join(CACHE, file);
  if (!FORCE && fs.existsSync(cachePath)) {
    try { return JSON.parse(fs.readFileSync(cachePath, "utf8")); } catch (e) { /* 缓存损坏 → 重抓 */ }
  }
  const wait = lastAt + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAt = Date.now();
  requests++;
  const res = await fetch(url, { headers: HEADERS });
  if (res.status === 403 || res.status === 429) throw new Error(`接口拒绝访问（HTTP ${res.status}），疑似风控，已停止`);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new Error(`响应不是 JSON（HTTP ${res.status}）：${text.slice(0, 80)}`); }
  if (json.retcode !== 0) throw new Error(`接口返回 retcode=${json.retcode}（${json.message}）`);
  fs.writeFileSync(cachePath, JSON.stringify(json));
  return json;
}
/* 正文 → 纯文本：换行标签转行、去标签、解实体、去不可见字符、折叠空白；
   同时去掉图片占位与米游社表情代码（_(星谷米游姬-得意) 一类），它们在摘要里只是噪音。 */
const plain = s => String(s || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n").replace(/<\/div>\s*<div[^>]*>/gi, "\n")
  .replace(/<img[^>]*>/gi, "")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[\p{Cf}\p{Cc}]/gu, " ")
  .replace(/\[图片\]/g, " ").replace(/_\([^)]*\)/g, " ")
  .split("\n").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean);
const isOfficial = m => !!((m.user && m.user.certification && Number(m.user.certification.type) === 1) || m.is_official_master);
/* 非官方帖只收「攻略 / 硬核」版块里像牌组攻略的：酒馆闲聊（求助、吐槽）对工具没有信息量。 */
const GUIDE_RE = /牌组|卡组|攻略|配队|推荐|教学|思路|套牌|构筑|讲解/;

(async () => {
  const startedAt = new Date();
  /* 搜索结果的外层是包装对象 {post, user, forum, stat, is_official_master, …}，帖子本体在 .post 下 */
  const wrap = p => (p && p.post ? p : { post: p || {} });
  /* 1) 搜索：按关键词各取两页（缓存文件按关键词序号命名——中文关键词不能直接当文件名） */
  const found = new Map();
  for (let k = 0; k < KEYWORDS.length; k++) {
    const kw = KEYWORDS[k];
    let lastId = "";
    for (let page = 0; page < 2; page++) {
      const j = await call(`search-k${k}-p${page}.json`, `${BASE}/searchPosts?gids=2&keyword=${encodeURIComponent(kw)}&size=20${lastId ? "&last_id=" + lastId : ""}`);
      const d = j.data || {};
      const posts = d.posts || [];
      for (const raw of posts) {
        const p = wrap(raw);
        const post = p.post || {};
        const title = plain(post.subject).join(" ");
        if (!TITLE_RE.test(title) || !post.post_id) continue;
        found.set(String(post.post_id), {
          id: String(post.post_id), title: title.slice(0, 80), at: Number(post.created_at) || 0,
          forumId: Number(post.f_forum_id) || 0, content: String(post.content || ""), meta: p, official: isOfficial(p),
        });
      }
      lastId = String(d.last_id || "");
      if (d.is_last || !posts.length || !lastId) break;
    }
  }

  /* 2) 取舍与排序：官方全收；非官方只收攻略 / 硬核版块的牌组攻略帖。官方里再按
        「热斗 / 更新说明 / 赛事」优先，其余按最新。 */
  const wanted = p => p.official || ((p.forumId === 43 || p.forumId === 50) && GUIDE_RE.test(p.title));
  const rank = p => (p.official ? 4 : 0) + (/热斗模式|更新说明|调整|赛事|赛季/.test(p.title) ? 2 : 0);
  const picked = [...found.values()].filter(wanted).sort((a, b) => rank(b) - rank(a) || b.at - a.at).slice(0, LIMIT);

  /* 热斗公告小节：〓活动时间〓 A ~ B；〓特殊规则〓 之后的 ● 行 */
  const hotDetail = lines => {
    const text = lines.join("\n");
    const out = {};
    const tm = /(\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2})\s*~\s*(\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2})/.exec(text);
    if (tm) { out.start = tm[1].replace(/\//g, "-"); out.end = tm[2].replace(/\//g, "-"); }
    const sec = /〓特殊规则〓([\s\S]*?)(?:〓|$)/.exec(text);
    if (sec) out.rules = sec[1].split(/[●\n]/).map(x => x.replace(/^[\s•·]+/, "").trim()).filter(x => x && x.length >= 4).map(x => x.slice(0, 200)).slice(0, 10);
    return out;
  };

  /* 3) 整理条目：搜索结果已带官方标识 / 版块 / 互动数 / 正文；只有官方热斗公告在搜索结果里
        缺小节时才读一次帖子详情 */
  const items = [];
  for (const p of picked) {
    const m = p.meta || {};
    const official = p.official;
    let lines = plain(p.content);
    const item = {
      id: p.id,
      title: p.title,
      at: p.at,
      forumId: p.forumId,
      forum: String((m.forum && m.forum.name) || ""),
      official,
      summary: lines.join(" ").slice(0, 140),
      url: `https://www.miyoushe.com/ys/obc/article/${p.id}`,
      views: Number((m.stat && m.stat.view_num) || 0),
      likes: Number((m.stat && m.stat.like_num) || 0),
      replies: Number((m.stat && m.stat.reply_num) || 0),
    };
    if (official && /热斗模式/.test(item.title)) {
      let det = hotDetail(lines);
      /* 搜索结果里的正文可能缺「活动时间」小节：档期或规则任一缺失都读一次详情补全 */
      if (!det.start || !det.rules) {
        const j = await call(`full-${p.id}.json`, `${BASE}/getPostFull?gids=2&post_id=${p.id}&read=1`);
        const d = (j.data && j.data.post) || {};
        lines = plain((d.post || {}).content);
        const full = hotDetail(lines);
        /* 档期取详情补全；规则取更完整的一版（搜索结果里的正文常被截断） */
        const longer = (a, b) => ((b && b.length) || 0) > ((a && a.length) || 0) ? b : a;
        det = { start: det.start || full.start, end: det.end || full.end, rules: longer(det.rules, full.rules) };
        item.summary = lines.join(" ").slice(0, 140) || item.summary;
      }
      Object.assign(item, det);
    }
    items.push(item);
  }
  items.sort((a, b) => b.at - a.at);

  const out = {
    snapshotAt: startedAt.toISOString(),
    source: "https://www.miyoushe.com/",
    items,
    notes: [
      "米游社站内搜索的构建期快照：只存标题 / 时间 / 版块 / 官方标识 / 短摘要 / 链接与互动数；正文全文不入库，界面外链原帖。",
      "官方热斗模式公告另抽取档期（活动时间）与规则条目（特殊规则小节的条目行）。",
    ],
  };
  const tmp = OUT + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, OUT);
  console.log(`米游社情报快照完成：命中 ${found.size}，取详情 ${items.length} 条（本次请求 ${requests} 次）`);
  console.log(`  官方 ${items.filter(x => x.official).length} · 热斗公告（含档期）${items.filter(x => x.start).length} · 版块分布 ${JSON.stringify(items.reduce((a, x) => (a[x.forum || x.forumId] = (a[x.forum || x.forumId] || 0) + 1, a), {}))}`);
  console.log(`  输出 ${path.relative(ROOT, OUT)}（${(fs.statSync(OUT).size / 1024).toFixed(1)} KB）`);
})().catch(e => {
  console.error("快照失败：" + e.message);
  process.exit(1);
});
