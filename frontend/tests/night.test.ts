import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useNight } from '../src/night/game'
import { leadsWitness, localMatch, exactMatch } from '../src/night/InterviewRules'

describe('停电之夜 · 审讯与卷宗', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })
  it('提示问句只在对应阶段推进', () => {
    const phrase = '临走前，你最后跟陆衡说了什么？'
    expect(exactMatch(phrase, [{ id: 'parting', ask: phrase }])).toBe('parting')
    expect(exactMatch(phrase, [])).toBeUndefined()
    expect(exactMatch(phrase, [{ id: 'parting' }])).toBeUndefined()
    expect(localMatch('你走之前最后跟他说了什么？', ['evadePlan'])).toBe('evadePlan')
    expect(localMatch('你走之前最后跟他说了什么？', ['parting'])).toBe('parting')
    expect(leadsWitness('你说了“刚才那句话，你就当没听见”吗？')).toBe(true)
    expect(leadsWitness(phrase)).toBe(false)
  })
  it('同一个问题不能解锁其他人物未开放的口供', () => {
    expect(localMatch('当晚你几时离开的？', ['neglect'])).toBeUndefined()
    expect(localMatch('那天你请假了，谁替你检查的？', ['neglect'])).toBe('neglect')
    expect(localMatch('你下午去配电值班室干嘛？', ['entrust'])).toBe('entrust')
  })
  it('无关材料不会预先归到人物名下，拒绝回答也记进对话', () => {
    const g = useNight()
    expect(g.s.links).toEqual({})
    g.talk({ p: 5, ask: '请看这份材料', answer: '这事我不清楚。', kind: '出示证物' })
    expect(g.s.links[5]).toEqual([])
    expect(g.s.turns[0].answer).toBe('这事我不清楚。')
  })
})
