/* data/assets.ts —— 图标/缩略图的唯一渲染入口。
 *
 * 数据只存资源名（art.icon / art.buffIcon）或数字 id；URL 拼接全部在
 * core/resources。界面不要自己拼 API 路径。
 */
import type { GcgRecord } from "../types";
import { imgIcon, imgThumb, rawIcon } from "../core/resources";
import { esc } from "../core/dom";

export const avatarUrl = (id: number): string => imgIcon(id);
export const cardThumbUrl = (id: number): string => imgThumb(id);

export function skillIconUrl(r: GcgRecord | null | undefined): string | null {
  const name = r?.art?.icon;
  return name ? rawIcon(name) : null;
}

export function buffIconUrl(r: GcgRecord | null | undefined): string | null {
  const name = r?.art?.buffIcon;
  return name ? rawIcon(name) : null;
}

/** 技能/状态小图标；无图标时返回空串（调用方保留原布局）。 */
export function skillIconHtml(r: GcgRecord | null | undefined, cls = "sk-ico", alt = ""): string {
  const url = skillIconUrl(r);
  return url ? `<img class="${cls}" src="${url}" alt="${esc(alt)}" loading="lazy" decoding="async">` : "";
}

export function buffIconHtml(r: GcgRecord | null | undefined, cls = "buff-ico", alt = ""): string {
  const url = buffIconUrl(r);
  return url ? `<img class="${cls}" src="${url}" alt="${esc(alt)}" loading="lazy" decoding="async">` : "";
}

/** 角色头像（256×256，牌组面板/检索建议用）。 */
export function avatarHtml(id: number, cls = "avatar", alt = ""): string {
  return `<img class="${cls}" src="${avatarUrl(id)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
}
