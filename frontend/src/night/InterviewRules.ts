// These are prompts, not answers. Only the server's currently available IDs are considered.
export const questions: Record<string, string> = {
  sale: '你为什么要查耗材用量？手上还有别的单据吗？',
  linend: '陆所长已经回了信。你为什么连举报的事也要瞒着？',
  alibi: '停电的十分钟，你究竟在哪里？',
  alone: '你改掉的数量刚好和买方收到的一样。东西是谁卖的？',
  split: '账是你改的，钱却转了两次。你们是怎么分的？',
  xuend: '你为什么要替沈砚做假证明？',
  neglect: '那天你请了假，怎么做的巡检？',
  deny: '你真的委托沈砚去值班室核对用电情况了吗？',
  photo: '说说合照上那张桌子的事吧。',
  leave: '你是什么时候离开所长办公室的？',
  topic: '你带去一份新方案，陆衡也想谈这份方案吗？',
  evadePlan: '你们分别前说了些什么？',
  evadeBooks: '分别前，你和陆衡怎么说的？',
  evadeFight: '吵完以后呢？你临走前说了什么？',
  pressure: '买方给你汇款，你又给许岚转账。为明早上报的事，你们吵起来了？',
  plea: '你们认识这么久，你就没试过求他一次？',
  parting: '临走前，你最后跟陆衡说了什么？',
  entrust: '你下午为什么去配电值班室？',
  last: '再谈谈你和陆衡的交情吧。',
}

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

export function exactMatch(question: string, available: string[]) {
  const text = normalize(question)
  return available.find((id) => questions[id] && normalize(questions[id]) === text)
}

export function localMatch(question: string, available: string[]) {
  const exact = exactMatch(question, available)
  if (exact) return exact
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
  '这事我没亲眼见过。你要查的是哪次值班？',
  '这份材料我解释不了。你可以再查查是谁经手的。',
  '你把这些摆在我面前，是想让我说明什么？',
]
export const noAnswer = [
  '你想问的是哪一天的事？我不想再说错话了。',
  '值班的事一件接一件。你把时间和事情说得再具体点。',
  '经手的人那么多，你得告诉我是哪件事。',
  '我说过的都记在笔录里了。你还有什么具体的问题？',
]
