/* 72-search-providers.ts —— 内置检索提供者。
 *
 * 把「哪些内容能被 Ctrl+K 搜到」从 56-palette 里拆出来：palette 只做 UI，
 * 本模块把现有数据源适配成 SearchProvider。新增内容类型（例如未来的机制页、
 * 牌组修订）只需在这里加一个 provider，palette / 键盘 / 分组渲染自动获得入口。
 *
 * provider 的 run 都走既有唯一入口：卡牌 → showDetail / openTermName，
 * 资料库内容 → openKb，外部情报 → 原站链接，我的牌组 → 入口绑定的导航回调。 */
import { registerSearchProvider, type SearchItem } from "./core/search-registry";
import { MATCH_ZH, resultTypeLabel, searchCards } from "./70-search";
import { pool } from "./45-pool";
import { recentCards } from "./46-recent";
import { openTermName, showDetail } from "./90-detail";
import { openKb } from "./54-kb";
import { decks } from "./80-deck";
import { deckDay, fmtNewsDate, kqmDecks, NEWS_KIND_ZH, newsItems, squareDecks } from "./data/community";
import { dsRules } from "./07-dataset";
import { historyVersions } from "./data/history";
import { recordOfId } from "./data/records";

let deckNav: ((id: number) => void) | null = null;
/** 由入口装配：把「打开我的牌组」的导航能力注入 provider（避免 provider ↔ 99-main 循环）。 */
export function bindSearchDeckNav(fn: (id: number) => void): void { deckNav = fn; }

const subOfHit = (h: ReturnType<typeof searchCards>[number]): string =>
  h.alias ? `俗称：${h.alias}` : h.match && MATCH_ZH[h.match] ? MATCH_ZH[h.match] : (h.ver || "");

function cardProvider(): void {
  registerSearchProvider({
    id: "cards", group: "卡牌与概念", priority: 10,
    search: (q, limit) => searchCards(q, {
      /* 全局面板不继承卡库筛选范围 */
      corpus: pool, scope: { title: true, pinyin: true, desc: true }, limit,
    }).map(h => {
      const item: SearchItem = {
        key: `card:${h.kind}:${h.id == null ? h.name : h.id}`,
        group: "卡牌与概念", label: h.name, sub: subOfHit(h), kind: resultTypeLabel(h),
        run: () => {
          if ((h.kind === "char" || h.kind === "card") && h.id != null) showDetail(h.id);
          else openTermName(h.name);
        },
      };
      return item;
    }),
  });
}

function recentProvider(): void {
  registerSearchProvider({
    id: "recent", group: "继续浏览", priority: 20,
    search: () => [],
    empty: limit => recentCards().slice(0, limit).flatMap(id => {
      const r = recordOfId(id);
      if (!r) return [];
      const kind = r.flags.enemy ? "魔物牌" : r.kind === "char" ? "角色" : r.typeZh || "卡牌";
      return [{ key: `recent:${id}`, group: "继续浏览", label: r.name, sub: r.version || "", kind, run: () => showDetail(id) }];
    }),
  });
}

function communityDeckProvider(): void {
  registerSearchProvider({
    id: "square-decks", group: "社区牌组", priority: 30,
    search: (q, limit) => {
      const k = q.toLowerCase();
      const square = squareDecks().filter(d => (d.t || "").toLowerCase().includes(k) || (d.u || "").toLowerCase().includes(k)).slice(0, limit);
      const out: SearchItem[] = square.map(d => ({
        key: `sq:${d.t}:${d.d}:${d.u}`,
        group: "社区牌组", label: d.t || "未命名牌组", kind: "卡牌广场",
        sub: `${d.u || "匿名"} · ${deckDay(d.d)}`,
        run: () => openKb("decks", { deckQ: d.t || "", src: "square" }),
      }));
      if (out.length < limit) {
        const kqm = kqmDecks().filter(d => (d.name || "").toLowerCase().includes(k)).slice(0, limit - out.length);
        out.push(...kqm.map(d => ({
          key: `kqm:${d.name}`, group: "社区牌组", label: d.name, kind: "KQM",
          sub: `经典参考 · ${d.ver || ""}`,
          run: () => openKb("decks", { deckQ: d.name, src: "kqm" }),
        })));
      }
      return out;
    },
  });
}

function ruleProvider(): void {
  registerSearchProvider({
    id: "rules", group: "规则手册", priority: 40,
    search: (q, limit) => {
      /* 必须在查询时取数据：boot 注册时数据还没加载，顶层捕获会永远拿到空数组。 */
      const all = dsRules();
      const k = q.toLowerCase();
      const out: SearchItem[] = [];
      for (let i = 0; i < all.length && out.length < limit; i++) {
        const ch = all[i];
        const hits = (ch.rules || []).filter(r => (r.title + " " + r.content).toLowerCase().includes(k));
        const nameHit = (ch.name || "").toLowerCase().includes(k);
        if (!hits.length && !nameHit) continue;
        out.push({
          key: `rule:${ch.id}`, group: "规则手册", label: ch.name, kind: `第 ${i + 1} 章`,
          sub: hits.length ? `${hits.length} 条匹配` : "章节标题匹配",
          run: () => openKb("rules", { rulesCh: ch.id, rulesQ: q }),
        });
      }
      return out;
    },
  });
}

function newsProvider(): void {
  registerSearchProvider({
    id: "news", group: "环境情报", priority: 50,
    search: (q, limit) => {
      const k = q.toLowerCase();
      return newsItems().filter(n => (n.title + " " + n.summary).toLowerCase().includes(k)).slice(0, limit).map(n => ({
        key: `news:${n.id}`, group: "环境情报", label: n.title, kind: NEWS_KIND_ZH[n.kind],
        sub: fmtNewsDate(n.at),
        run: () => { if (typeof window !== "undefined" && typeof window.open === "function") window.open(n.url, "_blank", "noopener"); },
      }));
    },
  });
}

function versionProvider(): void {
  registerSearchProvider({
    id: "versions", group: "版本动态", priority: 60,
    search: (q, limit) => {
      const k = q.toLowerCase().replace(/^v/, "");
      if (!k) return [];
      return historyVersions().filter(v => v.toLowerCase().replace(/^v/, "").includes(k)).slice(0, limit).map(v => ({
        key: `ver:${v}`, group: "版本动态", label: v, kind: "版本",
        sub: "查看该版本新增与调整",
        run: () => openKb("ver", { ver: v }),
      }));
    },
  });
}

function myDecksProvider(): void {
  registerSearchProvider({
    id: "my-decks", group: "我的牌组", priority: 25,
    search: (q, limit) => {
      const k = q.toLowerCase();
      return decks.filter(d => (d.name || "").toLowerCase().includes(k) || (d.note || "").toLowerCase().includes(k)).slice(0, limit).map(d => ({
        key: `deck:${d.id}`, group: "我的牌组", label: d.name, kind: "我的",
        sub: `${d.chars.length} 角色 · ${d.cards.reduce((a, [, n]) => a + n, 0)} 张`,
        run: () => { if (deckNav) deckNav(d.id); },
      }));
    },
  });
}

/** 在 boot 中调用一次；重复调用是幂等的（同 id 覆盖）。 */
export function registerBuiltinSearchProviders(): void {
  cardProvider();
  recentProvider();
  myDecksProvider();
  communityDeckProvider();
  ruleProvider();
  newsProvider();
  versionProvider();
}
