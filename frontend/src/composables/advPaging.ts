/** ADV 文本框一次只演一页台词，长回答按框宽切成多页；分页只切字符，不改写内容。 */
export const LINES_PER_PAGE = 3
export const ADV_FONT_PX = 19
/** 设计稿在 1920 视口下的正文可用宽度；jsdom 与未布局时用它兜底，保证分页可预测。 */
export const DEFAULT_BOX_WIDTH = 1520

export function charsPerPage(boxWidthPx: number, fontPx: number): number {
  const perLine = Math.max(1, Math.floor(boxWidthPx / fontPx))
  return perLine * LINES_PER_PAGE
}

export function pageCapacity(boxWidthPx: number): number {
  return charsPerPage(boxWidthPx > 0 ? boxWidthPx : DEFAULT_BOX_WIDTH, ADV_FONT_PX)
}

export function paginate(text: string, capacity: number): string[] {
  const chars = Array.from(text)
  if (chars.length === 0) return ['']
  const size = Math.max(1, Math.floor(capacity))
  const pages: string[] = []
  for (let i = 0; i < chars.length; i += size) {
    pages.push(chars.slice(i, i + size).join(''))
  }
  return pages
}
