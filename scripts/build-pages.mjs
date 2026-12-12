#!/usr/bin/env node
/* 静态卡页 / 概念页 —— 给搜索引擎与链接预览看的「可索引入口」。
 *
 *   node scripts/build-pages.mjs --out=site --base=https://persoul-coder.github.io/gcg-card/
 *
 * 应用是 hash 路由的单页（#card=ID），爬虫看不到 hash 后面的内容，IM 里发链接也 only
 * 拿到站点级的标题。这里为每张可构筑的牌、每个独立概念各生成一个很小的静态 HTML：
 * 标题 / 描述 / canonical / Open Graph / JSON-LD + 一段真实的卡面文字 + 「在浏览器里打开」
 * 的深链。页面里的深链用相对路径（../../index.html#card=ID），换域名 / 本地打开都不坏；
 * canonical 与 sitemap 必须是绝对地址，由 --base 给出。
 *
 * 约束：
 *   · 只输出数据集里已有的文本，不抓取、不内联图片（og:image 指向数据源的图床，仅展示）；
 *   · 概念页的文件名用概念名本身（去掉路径非法字符）——编码名会被服务器解码后找不到文件；
 *   · 不自动跳转：爬虫渲染 JS 后仍应停在这页；跳转交给用户点按钮。 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const arg = (k, d) => { const a = argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OUT = resolve(ROOT, arg("out", "site"));
const BASE = arg("base", "https://persoul-coder.github.io/gcg-card/").replace(/\/?$/, "/");
const API = "https://static-data.piovium.org/api/v5";
const SITE_NAME = "七圣召唤 · 卡牌与牌组浏览器";

if (!existsSync(resolve(ROOT, "gi-data/dataset.json"))) throw new Error("缺少 gi-data/dataset.json：先运行 npm run build:dataset");
const ds = JSON.parse(readFileSync(resolve(ROOT, "gi-data/dataset.json"), "utf8"));

/* ---------- 小工具 ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const ELE = { CRYO: "冰", HYDRO: "水", PYRO: "火", ELECTRO: "雷", ANEMO: "风", GEO: "岩", DENDRO: "草", VOID: "万能", ENERGY: "充能" };
const costZh = cost => (Array.isArray(cost) ? cost : []).filter(c => c && c.type).map(c => `${c.count || 1}${ELE[String(c.type).replace(/^GCG_COST_(DICE_)?/, "")] || ""}`).join(" · ");
const keyId = key => Number(String(key).slice(String(key).indexOf(":") + 1));
/* 概念名 → 文件名：直接用中文名（去掉路径分隔符等非法字符）。
 * 不能用百分号编码当文件名：静态服务器会把请求 URL 解码后再找文件，
 * /term/%E6%84%9F%E7%94%B5.html 会被解码成「感电.html」，编码名反而 404（Pages 实测）。
 * canonical / 站内链接再用 encodeURIComponent 编码。 */
const fileSlug = name => {
  const t = String(name).replace(/[\/:*?"<>|\u0000-\u001f]/g, "_").replace(/[. ]+$/g, "").trim();
  return (t || "term-" + String(name).length) + ".html";
};

/* ---------- 页面骨架 ---------- */
function pageHtml({ title, description, canonical, image, jsonLd, body, keywords, cta = "../../index.html" }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${keywords && keywords.length ? `<meta name="keywords" content="${esc(keywords.join(","))}">` : ""}
<meta property="og:type" content="article">
<meta property="og:site_name" content="${esc(SITE_NAME)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:locale" content="zh_CN">
${image ? `<meta property="og:image" content="${esc(image)}">\n<meta name="twitter:card" content="summary_large_image">` : `<meta name="twitter:card" content="summary">`}
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>
<style>
:root{color-scheme:dark light;--bg:#12161d;--panel:#1f2733;--line:#2e3949;--text:#e8e5dc;--dim:#8b93a1;--gold:#d3bc8e}
@media (prefers-color-scheme:light){:root{--bg:#f3eee2;--panel:#ebe4d3;--line:#d8cdb2;--text:#3a3325;--dim:#877e66;--gold:#8f6f28}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 56px}h1{font-size:26px;margin:0 0 4px}h2{font-size:15px;color:var(--gold);letter-spacing:2px;margin:24px 0 6px;font-weight:600}
.meta{color:var(--dim);font-size:14px;margin-bottom:12px}.box{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin:10px 0}
.pill{display:inline-block;border:1px solid var(--line);border-radius:8px;padding:0 8px;font-size:13px;margin:0 6px 6px 0;color:var(--dim)}
.skill b{display:block;margin-top:8px}.skill p{margin:2px 0 8px;color:var(--dim)}
.cta{display:inline-block;margin:18px 0 0;padding:10px 18px;border-radius:10px;background:var(--gold);color:var(--bg);text-decoration:none;font-weight:600}
.foot{color:var(--dim);font-size:13px;margin-top:28px}a{color:var(--gold)}
</style>
</head>
<body>
<main>
${body}
<p><a class="cta" href="${esc(cta)}">在卡牌浏览器中打开（筛选 · 牌组 · 历史版本）</a></p>
<p class="foot">${esc(SITE_NAME)}：纯前端、离线可用的七圣召唤卡牌与牌组工具。卡牌数据版权归 HoYoverse；本页由构建脚本从本地数据快照生成。</p>
</main>
</body>
</html>
`;
}
const webSite = { "@type": "WebSite", "@context": "https://schema.org", name: SITE_NAME, url: BASE, inLanguage: "zh-CN" };
const dateModified = String(ds.builtAt || "").slice(0, 10) || undefined;

/* ---------- 卡牌页 ---------- */
const skillsByOwner = new Map();
for (const r of ds.records) {
  if (r.kind !== "skill" || !r.rel || !r.rel.ownerKey) continue;
  if (!skillsByOwner.has(r.rel.ownerKey)) skillsByOwner.set(r.rel.ownerKey, []);
  skillsByOwner.get(r.rel.ownerKey).push(r);
}
const cardDir = resolve(OUT, "card");
/* 每次重新生成：上一次的页面（旧 id / 旧文件名）不能留在部署目录里 */
rmSync(cardDir, { recursive: true, force: true });
mkdirSync(cardDir, { recursive: true });
const seenSlug = new Map();
const urls = [];
let nCard = 0;
const records = ds.records.filter(r => (r.kind === "char" || r.kind === "card") && r.share != null && r.domain !== "enemy");
for (const r of records) {
  const id = keyId(r.key);
  if (!Number.isFinite(id) || id <= 0) continue;
  const isChar = r.kind === "char";
  const url = `${BASE}card/${id}.html`;
  const skills = (skillsByOwner.get(r.key) || []).filter(s => !s.hidden);
  const effect = isChar ? skills.map(s => `${s.name}：${s.desc.effect}`).join("；") : r.desc.effect;
  const description = clip([isChar ? `角色牌 · 生命 ${r.stats.hp} · 充能 ${r.stats.maxEnergy}` : `${r.typeZh}${costZh(r.stats.cost) ? " · " + costZh(r.stats.cost) : ""}`, effect].filter(Boolean).join("。"), 160);
  const el = r.stats.element ? (ELE[r.stats.element] || r.stats.element) : "";
  const title = `${r.name} · ${isChar ? "角色牌" : r.typeZh}${el ? ` · ${el}` : ""} · 七圣召唤`;
  const image = r.art && r.art.hasFace ? `${API}/image/${id}` : null;
  const body = `<h1>${esc(r.name)}</h1>
${r.storyTitle ? `<p class="meta">${esc(r.storyTitle)}</p>` : ""}
<p class="meta">${[isChar ? "角色牌" : r.typeZh, el ? el + "元素" : "", isChar ? `生命 ${r.stats.hp}` : "", isChar ? `充能 ${r.stats.maxEnergy}` : costZh(r.stats.cost), r.version ? `加入于 ${r.version}` : ""].filter(Boolean).map(esc).join(" · ")}${r.englishName ? ` · ${esc(r.englishName)}` : ""}</p>
<div>${(r.stats.tags || []).filter(t => t && !t.endsWith("元素")).map(t => `<span class="pill">${esc(t)}</span>`).join("")}${el ? `<span class="pill">${esc(el)}元素</span>` : ""}</div>
${r.obtain && r.obtain.length ? `<h2>获取方式</h2><div class="box">${r.obtainKind ? `<span class="pill">${esc(r.obtainKind)}</span>` : ""}${r.obtain.map(esc).join("<br>")}</div>` : ""}
${isChar ? `<h2>技能</h2>${skills.length ? skills.map(s => `<div class="skill"><b>${esc(s.name)}${s.typeZh ? ` · ${esc(s.typeZh)}` : ""}${costZh(s.stats && s.stats.cost) ? ` · ${esc(costZh(s.stats.cost))}` : ""}</b><p>${esc(s.desc.effect || "（无文字说明）")}</p></div>`).join("") : `<div class="box">（暂无技能数据）</div>`}`
    : `${r.desc.effect ? `<h2>效果</h2><div class="box">${esc(r.desc.effect)}</div>` : ""}${r.desc.play ? `<h2>打出时</h2><div class="box">${esc(r.desc.play)}</div>` : ""}`}
${skills.length && !isChar ? `<h2>特技</h2>${skills.map(s => `<div class="skill"><b>${esc(s.name)}</b><p>${esc(s.desc.effect || "")}</p></div>`).join("")}` : ""}
${r.desc.story ? `<h2>背景</h2><div class="box">${esc(r.desc.story)}</div>` : ""}`;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "CreativeWork", name: r.name, description, url,
    ...(image ? { image } : {}), inLanguage: "zh-CN", ...(dateModified ? { dateModified } : {}),
    isPartOf: webSite,
    keywords: [isChar ? "角色牌" : r.typeZh, "七圣召唤", el ? el + "元素" : "", r.version || ""].filter(Boolean),
  };
  writeFileSync(resolve(cardDir, `${id}.html`), pageHtml({ title, description, canonical: url, image, jsonLd, body, keywords: jsonLd.keywords, cta: `../../index.html#card=${id}` }), "utf8");
  urls.push({ loc: url, prio: "0.7" });
  nCard++;
}

/* ---------- 概念页（规则 / 关键词 / 状态 / 召唤物；牌面镜像与纯身份条目不单列） ---------- */
const termDir = resolve(OUT, "term");
rmSync(termDir, { recursive: true, force: true });
mkdirSync(termDir, { recursive: true });
let nTerm = 0;
for (const g of ds.terms || []) {
  if (!g.name || !g.name.trim()) continue;
  const entries = (g.entries || []).map(e => ds.records.find(r => r.key === e.key)).filter(r => r && !r.flags.mirror);
  const main = entries.find(r => ["keyword", "rule", "rule-term", "status", "summon", "attachment"].includes(r.kind))
    || entries.find(r => !["card", "char", "skill", "cardref", "charref"].includes(r.kind));
  if (!main) continue;                       /* 只是某张牌的另一个名字：卡牌页已经覆盖 */
  const text = main.desc.rules || main.desc.effect || "";
  if (!text.trim()) continue;
  const file = fileSlug(g.name);
  if (seenSlug.has(file)) { console.warn("  概念页文件名冲突，跳过：", g.name, "↔", seenSlug.get(file)); continue; }
  seenSlug.set(file, g.name);
  /* 文件名是中文；URL（canonical / sitemap / JSON-LD）必须百分号编码，否则 Pages 返回 400 */
  const url = encodeURI(`${BASE}term/${file}`);
  const title = `${g.name} · 七圣召唤${main.typeZh ? " · " + main.typeZh : ""}`;
  const description = clip(text, 160);
  const body = `<h1>${esc(g.name)}</h1>
<p class="meta">${main.typeZh || "概念"}${entries.length > 1 ? ` · 另有 ${entries.length - 1} 个同名条目` : ""}</p>
<div class="box">${esc(text)}</div>
<h2>相关条目</h2><div>${entries.filter(r => r !== main).slice(0, 12).map(r => (r.kind === "card" || r.kind === "char") && r.share != null ? `<a class="pill" href="${BASE}card/${keyId(r.key)}.html">${esc(r.name)}</a>` : `<span class="pill">${esc(r.name)}</span>`).join("") || '<span class="pill">（无）</span>'}</div>`;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "DefinedTerm", name: g.name, description, url, inLanguage: "zh-CN",
    ...(dateModified ? { dateModified } : {}), isPartOf: webSite,
    inDefinedTermSet: { "@type": "DefinedTermSet", name: "七圣召唤规则与关键词" },
  };
  writeFileSync(resolve(termDir, file), pageHtml({ title, description, canonical: url, image: null, jsonLd, body, keywords: ["七圣召唤", g.name], cta: `../../index.html#t=${encodeURIComponent(g.name)}` }), "utf8");
  urls.push({ loc: url, prio: "0.4" });
  nTerm++;
}

/* ---------- 对局回放页（独立静态页）与名字表 ----------
   回放页读 gi-tcg 导出的 gameLog.json，需要「角色 id / 实体 id → 中文名」的小表。
   名字表生成成 replay-names.js（脚本标签加载，file:// 下也可用，不受 fetch 限制），
   只含名字，不含卡文——回放页不需要整包数据集。 */
let names = { chars: {}, entities: {}, version: ds.latestVersion || "" };
for (const r of ds.records) {
  if (r.kind === "char") names.chars[keyId(r.key)] = r.name;
  else if (r.kind === "card") names.entities[keyId(r.key)] = r.name;
}
writeFileSync(resolve(OUT, "replay-names.js"), `window.__GCG_NAMES = ${JSON.stringify(names)};
`, "utf8");
const replayHtml = resolve(ROOT, "replay.html");
const replayJs = resolve(ROOT, "dist", "replay.js");
if (existsSync(replayHtml)) copyFileSync(replayHtml, resolve(OUT, "replay.html"));
else console.warn("  警告：缺少 replay.html，回放页未进入部署产物");
for (const f of ["replay.js"]) {
  if (existsSync(replayJs)) copyFileSync(replayJs, resolve(OUT, f));
  else console.warn(`  警告：缺少 dist/${f}（先运行 npm run build:app），回放页无法工作`);
}

/* ---------- sitemap / robots ---------- */
const lastmod = dateModified;
writeFileSync(resolve(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${esc(BASE)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}<priority>1.0</priority></url>
${urls.map(u => `<url><loc>${esc(u.loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}<priority>${u.prio}</priority></url>`).join("\n")}
</urlset>
`, "utf8");
writeFileSync(resolve(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${BASE}sitemap.xml\n`, "utf8");
/* 单页应用本身对爬虫只是一个空壳；让它跟随规范地址 */
console.log(`静态页：卡牌 ${nCard} · 概念 ${nTerm} · sitemap ${urls.length + 1} 条 · 回放页 + 名字表 → ${OUT}`);
if (!nCard) throw new Error("没有生成任何卡牌页：数据集里没有可构筑记录？");
