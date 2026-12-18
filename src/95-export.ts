/* 95-export.ts —— 导出：JSON / CSV / 文本，字段形状是对外契约。 */
import { allReqs, costText } from "./30-deps";
import { recordOfId, shareOfId } from "./data/records";
import { $, copyText } from "./core/dom";
import { skillsOf } from "./47-skills";
import { showDeckDiff } from "./88-compare";
import { renderShareCanvas, renderCardShareCanvas } from "./96-share";
import { showQr, qrContent } from "./97-qr";
import { activeDeck, draft, exportDecksBackup, mergeDecksBackup, renderDraftPanel } from "./80-deck";
import { deckAnalysis } from "./82-doctor";
import { pruneFavs } from "./45-pool";
import { showHelp } from "./90-detail";
import { decodeRaw, encodeRaw } from "./10-codec";
import { dsLatestVersion } from "./07-dataset";
import { state } from "./data/state";
import { recordAt } from "./data/history";
import type { ExportCard, ExportChar } from "./types";
import { API, LANG, imgFull } from "./core/resources";
import { toast } from "./core/dom";   /* copyText 已在上面与 $ 一并导入 */
import { registerLayer } from "./core/layers";

/* ---------- 导出：文本 / Markdown / 结构化 JSON / CSV ---------- */
function download(name, content: string | Blob, mime) {
  const a = document.createElement("a");
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
/* 当前解析的牌组与活动牌组是否同一副：按内容集合匹配（角色集合 + 行动牌多重集）。
   两种形态的编码顺序可能不同（解析按分享码序、草稿按加入序），比码串会误判。
   同一副 → 导出 / 分享图携带活动牌组的备注与核心牌；不是（如刚解析别人的码）→ 不带。 */
function activeDeckMeta(): { name: string | null; note: string | null; core: number[] } {
  if (!state.current) return { name: null, note: null, core: [] };
  const d = activeDeck();
  if (!d) return { name: null, note: null, core: [] };
  const norm = (arr: number[]) => arr.slice().sort((a, b) => a - b).join(",");
  const cards = [...draft.cards].flatMap(([id, c]) => Array(c).fill(id) as number[]);
  if (norm(d.chars) !== norm(state.current.charIds) || norm(cards) !== norm(state.current.cardIds))
    return { name: null, note: null, core: [] };
  return { name: d.name || null, note: d.note || null, core: d.core ? [...d.core] : [] };
}
function deckText() {
  const meta = activeDeckMeta();
  const L = [`【角色】` + state.current!.chars.map(c => c.name).join(" / ")];
  if (meta.note) L.splice(1, 0, `【备注】${meta.note}`);
  for (const t of state.current!.order) {
    L.push(`【${t}】`);
    for (const x of state.current!.groups[t]) {
      const r = allReqs(x).length ? `〔${allReqs(x).map(r => r.short).join("·")}〕` : "";
      const en = x.energy ? ` 充能×${x.energy}` : "";
      L.push(`  ${x.count > 1 ? x.count + "× " : ""}${x.name}${en}${r}${x.related ? `（${x.related}）` : ""}`);
    }
  }
  L.push(`【分享码】${state.current!.code}`);
  return L.join("\n");
}
function deckMarkdown() {
  const L = [`# 七圣召唤牌组：${state.current!.chars.map(c => c.name).join(" / ")}`, "",
    `> 分享码：\`${state.current!.code}\`　导出时间：${new Date().toLocaleString("zh-CN")}`, ""];
  L.push(`## 角色`);
  for (const c of state.current!.chars) {
    const raw = recordOfId(c.id);
    const tags = (raw?.stats.tags || []).filter(Boolean).join("·");
    L.push(`- **${c.name}**（${tags}）　生命 ${c.hp} · 充能 ${c.energy} · ${c.since || ""}`);
  }
  for (const t of state.current!.order) {
    L.push("", `## ${t}`);
    L.push(`| 数量 | 名称 | 费用 | 依赖限制 | 关联角色 | 版本 | 效果 |`);
    L.push(`|---|---|---|---|---|---|---|`);
    for (const x of state.current!.groups[t]) {
      const r = allReqs(x).map(r => r.short).join("·") || "—";
      const d = (x.effect || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
      L.push(`| ${x.count} | ${x.name} | ${costText(x.playCost) || "—"} | ${r} | ${x.related || "—"} | ${x.since || "—"} | ${d} |`);
    }
  }
  return L.join("\n");
}
/* 牌组指南：在 Markdown 牌表上补医生摘要，适合贴到群 / 论坛做复盘。
   医生分析必须针对「正在展示的这副牌」——不是碰巧停在活动草稿里的另一套。 */
function deckGuideMarkdown(): string {
  if (!state.current) throw new Error("请先解析一个牌组");
  const cards = new Map<number, number>();
  for (const t of state.current.order) for (const x of state.current.groups[t]) cards.set(x.id, x.count);
  const a = deckAnalysis({ chars: [...state.current.charIds], cards } as typeof draft, "");
  const issues = a.issues.length
    ? a.issues.map(i => `- **[${i.level === "err" ? "错误" : i.level === "warn" ? "警告" : "建议"}]** ${i.text}`).join("\n")
    : "- 按当前版本未发现落空或超限的构筑问题。";
  return `${deckMarkdown()}

## 牌组医生
${issues}

## 读数
- 平均费用：${a.stats.avgDice.toFixed(2)} 骰
- 0 费牌：${a.stats.zeroCost} 张
- 支援 / 武器 / 圣遗物：${a.stats.support} / ${a.stats.weapons} / ${a.stats.artifacts}
- 治疗牌 / 护盾牌：${a.stats.heals} / ${a.stats.shields}
`;
}
/* 导出是给外部消费的自由形状（文本 / JSON / CSV 共用），字段随需求增删，
   因此这里不逐个建模，只保证写入的是同一份数据。 */
function buildExport() {
  const cards: ExportCard[] = [];
  for (const t of state.current!.order) for (const x of state.current!.groups[t]) {
    const e = recordOfId(x.id);
    if (!e) continue;   /* 牌组里出现卡池缺记录的 id（数据版本不一致）时跳过，不让整份导出失败 */
    cards.push({
      id: x.id, shareId: shareOfId(x.id),
      name: x.name, typeRaw: e.typeRaw, type: x.type,
      tagsRaw: e.stats.tagsRaw, tags: x.tags,
      playCostRaw: e.stats.cost,
      diceCost: x.dice, energyCost: x.energy,
      relatedCharacterId: e.rel.relatedCharacterId ?? null, relatedCharacter: x.related ?? null,
      restrictions: x.restrictions,
      /* 牌组限制（加入牌组需满足的角色/元素/地区依赖）与打出限制分开导出 */
      deckRequirements: (x.deckReqs || []).map(r => ({
        code: r.code, short: r.short, label: r.label,
        tag: "tag" in r ? r.tag ?? null : null,
        characterId: "charId" in r ? r.charId ?? null : null,
        minCount: "n" in r ? r.n ?? null : null,
      })),
      count: x.count, sinceVersion: x.since,
      description: e.desc.effect.trim(),
      image: imgFull(x.id),
      category: t,
    });
  }
  const chars: ExportChar[] = state.current!.chars.map(c => {
    const raw = recordOfId(c.id);
    return {
      id: c.id, shareId: shareOfId(c.id),
      name: c.name, englishName: raw?.englishName || null,
      element: c.element, tagsRaw: raw?.stats.tagsRaw || [], tags: (raw?.stats.tags || []).filter(Boolean),
      hp: c.hp, maxEnergy: c.energy, sinceVersion: c.since,
      /* 技能与界面同源：准备技能 / 被动技能不再被 hidden 过滤掉，
         费用（元素骰 + 充能）一并导出，避免"界面上有、导出里没有" */
      skills: skillsOf(c.id).map(s => ({
        name: s.name, type: s.tag || null, typeZh: s.tagZh,
        cost: (s.cost as Array<{ type: string; count: number }>).map(pc => ({ type: pc.type, count: pc.count })),
        prepared: !!s.prepared, prepareTurns: s.prepareTurns || 0,
        description: s.effect || "",
      })),
      image: imgFull(c.id),
    };
  });
  const byType: Record<string, number> = {};
  const costCurve: Record<string, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, "5+": 0 };
  let energyTotal = 0;
  const versions = [...new Set(cards.map(x => x.sinceVersion).concat(chars.map(c => c.sinceVersion)))].filter(Boolean).sort();
  for (const x of cards) {
    byType[x.type] = (byType[x.type] || 0) + x.count;
    costCurve[Math.min(x.diceCost, 5) === 5 ? "5+" : x.diceCost] += x.count;
    energyTotal += x.energyCost * x.count;
  }
  return {
    format: "gi-deck-export", version: 1,
    ...(activeDeckMeta().note ? { note: activeDeckMeta().note } : {}),
    ...(activeDeckMeta().core.length ? { coreCardIds: activeDeckMeta().core } : {}),
    exportedAt: new Date().toISOString(),
    source: `${API}/data/latest/${LANG}/{characters|entities}`,
    shareCode: state.current!.code,
    characters: chars,
    actionCards: cards,
    stats: {
      totalCards: cards.reduce((a, x) => a + x.count, 0),
      uniqueCards: cards.length,
      byType, costCurve, energyCostTotal: energyTotal,
      versionRange: versions.length ? [versions[0], versions[versions.length - 1]] : [],
    },
  };
}
function toCSV() {
  const q = v => `"${String(v ?? "").replace(/"/g, '""').replace(/\n/g, " ")}"`;
  const head = ["类别", "数量", "名称", "类型", "费用", "元素骰", "充能", "依赖限制", "关联角色", "标签", "版本", "分享ID", "卡牌ID", "效果"];
  const rows: string[] = [];
  for (const t of state.current!.order) for (const x of state.current!.groups[t]) {
    rows.push([t, x.count, x.name, x.type, costText(x.playCost), x.dice, x.energy,
      allReqs(x).map(r => r.label).join("；"), x.related || "", x.tags.join("·"), x.since || "",
      shareOfId(x.id) ?? "", x.id, x.effect].map(q).join(","));
  }
  return "\ufeff" + head.map(q).join(",") + "\n" + rows.join("\n");
}
function fileStamp() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `gi-deck-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/* ---------- 下拉菜单 ----------
   两个下拉互斥，共用一个层：Esc 只按一次就该把「当前打开的那个」关掉，
   而不是先关一个、再按一次关另一个。页头全局动作已升为图标按钮（99-main 注入
   图标），「更多」菜单解散：示例牌组归位牌组工具，其余升页头。 */
const MENU_OF: Record<string, string> = { btnExport: "exportMenu", btnDeckTools: "deckToolsMenu" };
const MENU_IDS = Object.values(MENU_OF);
const menuEl = (id: string) => $(id);
const menusOpen = () => MENU_IDS.some(id => { const el = menuEl(id); return !!(el && el.classList && el.classList.contains("show")); });
const closeMenus = () => {
  for (const id of MENU_IDS) { const el = menuEl(id); if (el && el.classList) el.classList.remove("show"); }
};
registerLayer({ id: "topMenus", isOpen: menusOpen, close: closeMenus, order: 10 });

const openMenu = (btn: string) => {
  const menu = MENU_OF[btn];
  if (!menu) return;
  for (const id of MENU_IDS) if (id !== menu) $(id).classList.remove("show");
  $(menu).classList.toggle("show");
};
$("btnExport").addEventListener("click", ev => { ev.stopPropagation(); openMenu("btnExport"); });
$("btnDeckTools").addEventListener("click", ev => { ev.stopPropagation(); openMenu("btnDeckTools"); });
document.addEventListener("click", ev => {
  if (!(ev.target as HTMLElement).closest(".expwrap")) closeMenus();
});
$("btnDeckDiff").addEventListener("click", () => { closeMenus(); showDeckDiff(); });
/* 备份/恢复：localStorage 按 origin 隔离，跨设备/跨站点迁移的路径（80-deck 合并） */
$("btnDeckBackup").addEventListener("click", () => {
  closeMenus();
  download(`gi-decks-backup-${fileStamp().replace("gi-deck-", "")}.json`, JSON.stringify(exportDecksBackup(), null, 2), "application/json");
  toast("备份已下载（含全部牌组与收藏）");
});
$("btnDeckRestore").addEventListener("click", () => {
  closeMenus();
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "application/json,.json";
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    void f.text().then(txt => {
      try {
        const st = mergeDecksBackup(JSON.parse(txt));
        renderDraftPanel(); pruneFavs();
        toast(`已恢复：新增 ${st.added} · 更新 ${st.updated} · 保留 ${st.kept}` +
          (st.favsAdded ? ` · 收藏 +${st.favsAdded}` : "") +
          (st.invalid ? ` · 无效跳过 ${st.invalid}` : ""));
      } catch (e) { toast("恢复失败：" + (e as Error).message, true); }
    }, () => toast("读取备份文件失败", true));
  };
  inp.click();
});
$("btnPrint").addEventListener("click", () => {
  closeMenus();
  /* 打印的是牌表：先切到列表视图再调起打印，避免在卡库/卡面打印出无关页面 */
  const tab = document.querySelector ? document.querySelector('.tab[data-view="list"]') as HTMLElement | null : null;
  if (tab && typeof tab.click === "function") tab.click();
  setTimeout(() => { try { window.print(); } catch (e) {} }, 80);
});
$("btnHelp").addEventListener("click", () => { closeMenus(); showHelp(); });

/* ---------- 导出动作注册表 ----------
   菜单按钮与点击分发都由这张表生成：新导出形态（分享图 / 二维码）= 表里加一条，
   HTML 里的 #exportMenu 保持空壳（与页头图标钮同款「HTML 占位、JS 注入」模式）。 */
const EXPORT_ACTIONS: Array<{ id: string; label: string; hint?: string; run: () => void }> = [
  {
    id: "guide", label: "牌组指南 · Markdown", hint: "牌表 + 医生摘要 + 确定性读数，适合复盘",
    run: () => { copyText(deckGuideMarkdown()).then(() => toast("牌组指南已复制"), () => toast("复制失败", true)); },
  },
  {
    id: "text", label: "文本牌表 · 复制",
    run: () => { copyText(deckText()).then(() => toast("文本牌表已复制"), () => toast("复制失败", true)); },
  },
  {
    id: "md", label: "Markdown 牌表 · 复制",
    run: () => { copyText(deckMarkdown()).then(() => toast("Markdown 牌表已复制"), () => toast("复制失败", true)); },
  },
  {
    id: "json-copy", label: "结构化 JSON · 复制",
    run: () => { copyText(JSON.stringify(buildExport(), null, 2)).then(() => toast("结构化 JSON 已复制"), () => toast("复制失败", true)); },
  },
  {
    id: "json-dl", label: "结构化 JSON · 下载",
    run: () => { download(`${fileStamp()}.json`, JSON.stringify(buildExport(), null, 2), "application/json"); toast("JSON 已下载"); },
  },
  {
    id: "csv", label: "CSV · 下载（Excel 可直开）",
    run: () => { download(`${fileStamp()}.csv`, toCSV(), "text/csv;charset=utf-8"); toast("CSV 已下载（Excel 可直开）"); },
  },
  {
    id: "png", label: "分享图 · 下载（PNG）", hint: "把当前牌组绘成一张可分享的长图（含角色 / 卡面 / 费用分布 / 分享码）",
    run: () => {
      if (!state.current) { toast("请先解析一个牌组", true); return; }
      toast("正在生成分享图…");
      void (async () => {
        const meta = activeDeckMeta();
        /* v3：带上页面地址（分享码二维码）与数据版本（页头徽标） */
        const canvas = await renderShareCanvas(state.current!, { name: meta.name, note: meta.note, core: meta.core, href: location.href, version: dsLatestVersion() });
        const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
        if (!blob) throw new Error("canvas 导出失败");
        download(`${fileStamp()}.png`, blob, "image/png");
        toast("分享图已下载");
      })().catch(e => toast("分享图生成失败：" + (e as Error).message, true));
    },
  },
  {
    id: "cardpng", label: "单卡分享图 · 下载（PNG）", hint: "把详情弹层里当前这张卡绘成可分享的竖图（费用 / 效果 / 依赖）",
    run: () => {
      const top = state.overlayStack[state.overlayStack.length - 1];
      if (!top || top.kind !== "detail") { toast("先打开一张卡的详情，再导出单卡分享图", true); return; }
      const raw = recordOfId(top.id);
      if (!raw) { toast("找不到这张卡的记录", true); return; }
      /* 时间机器停在历史版本时：图用该版本文本，二维码 / 链接也带 @vX */
      const asOf = state.asOfVersion || "";
      const rec = asOf ? (recordAt(raw, asOf) || raw) : raw;
      toast("正在生成单卡分享图…");
      void (async () => {
        const canvas = await renderCardShareCanvas(rec, { href: location.href, hash: "#card=" + top.id + (asOf ? "@" + asOf : "") });
        const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
        if (!blob) throw new Error("canvas 导出失败");
        download(`gi-card-${fileStamp().replace("gi-deck-", "")}.png`, blob, "image/png");
        toast("单卡分享图已下载");
      })().catch(e => toast("单卡分享图生成失败：" + (e as Error).message, true));
    },
  },
  {
    id: "qr", label: "分享码二维码", hint: "扫码打开本页并自动解析这套牌组（离线版为分享码本体）",
    run: () => showQr(),
  },
];
/* 复制是异步的：成功/失败都要有回音，不留 unhandled rejection（run 内部自理）；
   分发统一套一层 try：数据缺失（未解析牌组）等同步异常也要有 toast 回音。 */
const exportActionOf = (id: string) => EXPORT_ACTIONS.find(a => a.id === id) || null;
$("exportMenu").innerHTML = EXPORT_ACTIONS
  .map(a => `<button data-exp="${a.id}"${a.hint ? ` title="${a.hint}"` : ""}>${a.label}</button>`).join("");
$("exportMenu").addEventListener("click", ev => {
  const b = (ev.target as HTMLElement).closest("[data-exp]");
  if (!b) return;
  $("exportMenu").classList.remove("show");
  const act = exportActionOf(b.dataset.exp || "");
  if (!act) return;
  try { act.run(); } catch (e) { toast("导出失败：" + (e as Error).message, true); }
});

/* ---------- 分享码 ---------- */
/* 按分享码原始顺序（而非分组顺序）重建，保证再编码逐字节还原 */
function encodeCurrent() {
  if (!state.current) throw new Error("请先解析或载入一个牌组");
  if (!state.current.code) throw new Error("当前牌组未满足 3 名角色 + 30 张行动牌，不能生成分享码");
  const ids = [...state.current!.charIds, ...state.current!.cardIds];
  const shareIds = ids.map(id => {
    const s = shareOfId(id);
    if (s == null) throw new Error(`卡牌 ${id} 不可分享`);
    return s;
  });
  const code = encodeRaw(shareIds);
  if (JSON.stringify(decodeRaw(code)) !== JSON.stringify(shareIds)) throw new Error("编码自校验失败");
  return code;
}
$("btnCopyCode").addEventListener("click", async () => {
  try {
    const code = encodeCurrent();
    /* copyText 自带 execCommand 兜底：file:// / 非安全上下文下 navigator.clipboard
       直接访问是 undefined → TypeError，报一个误导性的失败（兜底本可成功） */
    await copyText(code);
    toast("分享码已复制（已通过解码自校验）");
  } catch (e) { toast("生成失败：" + (e as Error).message, true); }
});
/* 复制牌组链接：本页地址 + #分享码（与二维码 / 单卡链接同原理）。
   托管后是 IM 里最自然的分享形态；file:// 下链到本机路径，语义一致不做降级。 */
$("btnCopyLink").addEventListener("click", async () => {
  try {
    await copyText(qrContent(location.href, encodeCurrent()));
    toast("牌组链接已复制（打开即解析这套牌组）");
  } catch (e) { toast("生成失败：" + (e as Error).message, true); }
});

export { download, deckText, deckMarkdown, buildExport, toCSV, fileStamp, EXPORT_ACTIONS, exportActionOf, openMenu, closeMenus, encodeCurrent };
