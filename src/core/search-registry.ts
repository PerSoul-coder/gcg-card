/* core/search-registry.ts —— 全局检索提供者注册表。
 *
 * 目标：让「能被搜到」成为一项独立能力，而不是每新增一类内容就改一次 56-palette。
 * 每个模块注册自己的 provider（卡牌 / 社区牌组 / 规则 / 情报 / 我的牌组 / 视图），
 * palette 只负责合并、去重、限流与渲染，不直接依赖任何数据模块。
 *
 * 设计约束：
 *   · 纯函数式注册表，无 DOM、无数据读取、无顶层副作用；
 *   · provider 的 search() 只在用户输入时调用，数据模块可以延迟加载；
 *   · 合并顺序按 registration order，组内保持 provider 返回顺序；
 *   · 同一个 key 只保留先出现的一条（先注册的 provider 优先级更高）。
 */
export interface SearchItem {
  key: string;
  group: string;
  label: string;
  /** 行尾说明：作者 / 版本 / 命中原因 */
  sub?: string;
  /** 行尾类型徽标：角色 / 规则 / 情报 … */
  kind?: string;
  /** 越小越靠前；仅用于 provider 级排序，不参与跨组打散 */
  score?: number;
  run: () => void;
}

export interface SearchProvider {
  id: string;
  /** 结果分组标题（显示在 palette 中） */
  group: string;
  /** 数字越小越靠前；缺省 50 */
  priority?: number;
  /** 有查询词时返回结果；limit 是建议上限 */
  search: (q: string, limit: number) => SearchItem[];
  /** 空查询时是否贡献「最近 / 常用」条目 */
  empty?: (limit: number) => SearchItem[];
}

const providers = new Map<string, SearchProvider>();

/** 注册 provider；返回注销函数（测试隔离 / 模块热替换用）。 */
export function registerSearchProvider(p: SearchProvider): () => void {
  providers.set(p.id, p);
  return () => { if (providers.get(p.id) === p) providers.delete(p.id); };
}

export function clearSearchProviders(): void {
  providers.clear();
}

/** 合并所有 provider 的结果。按 provider priority 排序，key 去重，最后截断 total。 */
export function searchAllProviders(q: string, opts: { limitPer?: number; total?: number } = {}): SearchItem[] {
  const query = String(q || "").trim();
  const per = Math.max(1, opts.limitPer || 6);
  const total = Math.max(1, opts.total || 30);
  const ordered = [...providers.values()].sort((a, b) => (a.priority ?? 50) - (b.priority ?? 50));
  const out: SearchItem[] = [];
  const seen = new Set<string>();
  for (const p of ordered) {
    let list: SearchItem[] = [];
    try {
      list = query ? p.search(query, per) : (p.empty ? p.empty(per) : []);
    } catch (e) {
      /* 单个 provider 出错不能拖垮整个面板：跳过它，保留其余结果 */
      list = [];
    }
    for (const item of list) {
      if (!item || !item.key || seen.has(item.key)) continue;
      seen.add(item.key);
      out.push(item);
      if (out.length >= total) return out;
    }
  }
  return out;
}

/** 测试 / 调试：当前注册的 provider id。 */
export const searchProviderIds = (): string[] => [...providers.keys()];
