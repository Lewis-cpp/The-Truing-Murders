// Indexing follows the bound case cards. Order breaks ties when a card gains new notes.
export const presents: Record<string, number[]> = {
  enter: [3],
  slip: [6],
  alone: [7],
  split: [8, 6],
  expense: [8],
  sale: [5, 6, 7],
  linend: [9],
  neglect: [10],
  relief: [10],
  out: [10],
  entrust: [10],
  photo: [1],
  topic: [2, 12],
  pressure: [8, 12],
}

export const challengeRules: Record<string, { p: number; claim: string; proof: string[] }> = {
  blame: { p: 5, claim: 'initial', proof: ['call'] },
  break: { p: 6, claim: 'initial', proof: ['first', 'alibi'] },
  refute: { p: 7, claim: 'parting', proof: ['echo'] },
}

const patterns: Record<string, RegExp> = {
  sale: /单据|对账|签收|查账|用量|去哪[里儿]|四十|40|耗材|销售单|收货|差额|b17/,
  linend: /举报|报复|隐瞒|瞒|上报|说实话|回信|越权|害怕|告状|排挤|通知|保密|不敢|找过?陆/,
  alibi: /停电|断电|在哪|去过|去了哪|行踪|离开|交班|收发|一楼|退件|十分钟/,
  alone: /谁卖|卖[给的掉]|谁收|买方|签收|发货|销售|货到|数量/,
  split: /分[的成账钱赃款]|转[账给款]|汇款|两[次笔]|钱|收款|合作|利益|好处|同伙|改账/,
  xuend: /证明|作证|伪证|袒护|包庇|替.{0,6}(?:瞒|说|保|担)|撒谎|谎话|骗人|假口供|说谎/,
  neglect: /请假|考勤|补[签填]|代签|漏[检查]|巡[检查]|记录|疏忽|失职|签名/,
  deny: /委托|安排|派[他过]|让.{0,5}(去|查|核对)|找过?沈|沈砚.{0,8}(来|到)|用电|送审|白班/,
  photo: /合照|照片|桌子|旧照|相片|茶缸|相框|年轻|当初/,
  leave: /几点|什么时候走|何时走|哪[里儿]|灯[还是]|亮着|停电前|停电时|停电后|离开|走的|时间|行踪/,
  topic: /方案|找你|找他|见面|耗材|用量|核账|核对|谈什么|谈了什么|约你|赴约|b17|分歧/,
  pressure:
    /转账|分款|款项|买方|收钱|分成|分账|上报|报上去|汇款|私卖|卖掉|卖给|争[吵执]|四十盒|40盒|吵/,
  plea: /求[过情他你陆人一了没]|恳求|求饶|央求|请求|哀求|服软|低头|补[回上钱]|宽限|给.{0,4}几天|通融|退让|推迟/,
  entrust: /下午|委托|配电|值班室|白班|用电|周启|到访|来访|检修/,
  last: /朋友|友情|交情|情分|老陆|再谈|合照|照片|茶缸|当年|你和陆衡|后悔/,
}

const finalWords =
  /最后.{0,6}(说|讲|谈|哪|一句|话)|临走|临别|道别|分[别开]前|吵完|走[之以]?[前时]|离开[之以]?[前时]|说了些什么|说了什么话|分别时/
for (const id of ['parting', 'evadePlan', 'evadeBooks', 'evadeFight']) patterns[id] = finalWords

export function normalize(question: string) {
  return question.toLocaleLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
}

export function exactMatch(question: string, available: { id: string; ask?: string }[]) {
  const text = normalize(question)
  return available.find((a) => a.ask && normalize(a.ask) === text)?.id
}

export function localMatch(question: string, available: string[]) {
  const q = normalize(question)
  const priority = [
    'parting',
    'plea',
    'pressure',
    'last',
    'entrust',
    'topic',
    'evadeFight',
    'evadeBooks',
    'evadePlan',
    'photo',
    'leave',
    'deny',
    'neglect',
    'linend',
    'sale',
    'xuend',
    'alibi',
    'split',
    'alone',
  ]
  return priority.find((id) => available.includes(id) && patterns[id].test(q))
}

export function leadsWitness(question: string) {
  return /当[作做成]?没听[到见]|刚才那句话|电话还没挂/.test(normalize(question))
}

// Keep refusals in character without implying that a card is permanently unrelated.
export const refusal = [
  '我只管实验用量。别的事，我不能凭猜测说。',
  '这事我没亲眼见过，说不上来。',
  '这份材料我解释不了。',
  '你把这些摆在我面前，是想让我说明什么？',
]
export const noAnswer = [
  '抱歉，我一时没反应过来。',
  '这话我没听明白。',
  '我有点乱，怕说错了。',
  '我没听懂你的意思。',
]
