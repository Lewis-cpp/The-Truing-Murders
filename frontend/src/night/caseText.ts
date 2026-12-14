type Fragment = { text: string; emphasis?: boolean }

// Match visible facts only. Never style a statement based on whether it's true.
const terms = [
  /(?:约[ \t]*)?(?<![\d:：])(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)/,
  /[零一二三四五六七八九十两]{1,3}点(?:半|[零一二三四五六七八九十]{1,3}分?)|[二三四五六七八九十]点(?=[。，“”])/,
  /案发?前三天|三天前|案发(?:当晚|夜)|当天(?:上午|下午)|次日上报|次日送审|明早|停电(?:期间|前|后|那阵|(?=的时候|时))|复电(?:前|后|时)/,
  /陆衡|陆所长|沈砚|沈老师|许岚|周启|林澄/,
  // Quantities may appear with a unit, or alone on either side of a correction.
  /\b[A-Z]\d{2}\b|(?:\d+(?:\.\d+)?|[零一二三四五六七八九十百千万两几]+)[ \t]*(?:盒|分钟|小时|万元|元|%|％)/,
  /(?:\d+|[零一二三四五六七八九十百千万两]+)(?=[ \t]*改为)/,
  /(?<=用掉|改成|改为|也是|说的|结余为)[ \t]*(?:\d+|[零一二三四五六七八九十百千万两]+)(?=[，。、“”！？\s]|$)/,
  /所长办公室|办公室|配电值班室|值班室|资料室|实验区|公共等候区|收发处|一楼(?!收发员)/,
  /文件袋|管理卡|交班簿|销售单|对账单|签收章|收款人|事后补签|漏检补签|没有等到回电/,
]
const marker = new RegExp(terms.map((term) => term.source).join('|'), 'gu')

export function caseText(text: string): Fragment[] {
  const parts: Fragment[] = []
  const seen = new Set<string>()
  let offset = 0
  for (const match of text.matchAll(marker)) {
    const token = match[0].trim()
    if (seen.has(token)) continue
    seen.add(token)
    const start = match.index + match[0].length - token.length
    if (start > offset) parts.push({ text: text.slice(offset, start) })
    parts.push({ text: token, emphasis: true })
    offset = start + token.length
  }
  if (offset < text.length) parts.push({ text: text.slice(offset) })
  return parts
}
