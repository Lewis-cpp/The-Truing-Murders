import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askNight } from '../src/api/client'
import { D, SAY, useNight, references } from '../src/night/game'
import Interview from '../src/night/Interview.vue'

vi.mock('../src/api/client', () => ({ askNight: vi.fn() }))
vi.mock('../src/composables/useAudio', () => ({
  useAudio: () => ({ playSfx: vi.fn(), stopCue: vi.fn() }),
}))

const examples: Record<string, string> = {
  photo: '说说合照上那张桌子的事吧。',
  parting: '临走前，你最后跟陆衡说了什么？',
  alibi: '停电的十分钟，你究竟在哪里？',
}
const ask = vi.mocked(askNight)
function setup(p: number, id: string) {
  const g = useNight()
  g.s.p = p
  SAY[p - 4] = '初询笔录'
  references[p] = [
    '你们刚认识吗？',
    examples[id] || '问问经过？',
    '你平常做什么？',
    '当时是你在值班吗？',
  ]
  vi.spyOn(g, 'can').mockImplementation((key) => key === id && !g.s.log.includes(key))
  D.splice(0, D.length, {
    id,
    ask: examples[id] || '问问经过？',
    p,
    c: 1,
    name: '测试口供',
    lines: '我　“自动追问”',
    chat: '沈砚　“出门时灯还亮着。”',
    note: '',
    w: '',
    v: '',
  })
  const act = vi.spyOn(g, 'act').mockImplementation(async (key) => {
    g.s.log.push(key)
    return true
  })
  const w = mount(Interview)
  async function send(question: string) {
    await w.get('form input').setValue(question)
    await w.get('form').trigger('submit')
    await flushPromises()
  }
  return { w, g, act, send }
}

describe('自由追问', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    ask.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
    D.splice(0)
    SAY.splice(0)
  })

  it('以接口回应为准，不让关键词覆盖安慰或案外回复', async () => {
    const { w, g, act, send } = setup(6, 'split')
    ask.mockResolvedValueOnce({ action: null, ai: true, text: '让我缓一缓。', focus: 'comfort' })
    await send('喝口水，钱的事待会儿再说。')
    expect(w.text()).toContain('让我缓一缓')
    expect(w.get('header').text()).toContain('稍缓')
    ask.mockResolvedValueOnce({ action: null, ai: false, text: '先说案子吧。', focus: 'outside' })
    await send('钱可以买奶茶吗？')
    expect(w.text()).toContain('先说案子吧')
    expect(w.get('header').text()).toContain('平静')
    expect(w.find('.follow-up').exists()).toBe(false)
    expect(act).not.toHaveBeenCalled()
    expect(g.s.log).toEqual([])
    w.unmount()
  })

  it('质疑只改变当轮表情，不写入案情，切换角色时隔离', async () => {
    const { w, g, send } = setup(6, 'alibi')
    SAY[3] = '初询笔录'
    ask.mockResolvedValueOnce({ action: null, ai: true, text: '哪一条对不上？', focus: 'accuse' })
    await send('你在说谎吧？')
    expect(w.get('header').text()).toContain('戒备')
    expect(w.get('.portrait').attributes('src')).toContain('npc02_tense')
    expect(g.attitude(6)).toBe('平静')
    expect(g.s.log).toEqual([])
    g.s.p = 7
    await flushPromises()
    expect(w.get('header').text()).toContain('悲伤')
    expect(w.text()).not.toContain('哪一条对不上')
    w.unmount()
  })

  it('只传本人的最近两个主题，不在回答后插入追问', async () => {
    const { w, g, send } = setup(6, 'alibi')
    for (const [p, focus] of [
      [6, 'intro'],
      [6, 'comfort'],
      [7, 'leave'],
      [6, 'discovery'],
    ] as const) {
      g.talk({ p, focus, ask: '旧问题', answer: '旧答案' })
    }
    ask.mockResolvedValueOnce({
      action: null,
      ai: false,
      text: '九点二十二分。',
      focus: 'findTime',
    })
    await send('那是几点？')
    const body = ask.mock.calls[0][0]
    expect(body.recent).toEqual(['comfort', 'discovery'])
    expect(JSON.stringify(body)).not.toContain('旧')
    expect(w.get('article.latest').text()).toContain('九点二十二分')
    expect(w.find('article.latest button').exists()).toBe(false)
    expect(w.find('.samples').exists()).toBe(false)
    expect(w.get('input').element.value).toBe('')
    expect(ask).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('只展示一组参考问法，选择和改写不发送、不覆盖手写草稿', async () => {
    const { w, g, act } = setup(7, 'photo')
    await w.get('.samples-toggle').trigger('click')
    expect(w.text()).not.toContain('侦探手记')
    expect(w.findAll('.sample')).toHaveLength(4)
    expect(w.find('.samples details').exists()).toBe(false)
    const buttons = w.findAll('.sample')
    await buttons[0].trigger('click')
    expect(w.get('input').element.value).toBe('你们刚认识吗？')
    await buttons[1].trigger('click')
    expect(w.get('input').element.value).toBe(examples.photo)
    await w.get('input').setValue('说说合照中的桌子吧')
    expect(buttons[0].attributes('disabled')).toBeDefined()
    await w.get('.samples-toggle').trigger('click')
    expect(w.get('input').element.value).toBe('说说合照中的桌子吧')
    expect(ask).not.toHaveBeenCalled()
    expect(act).not.toHaveBeenCalled()
    expect(g.s.log).toEqual([])
    w.unmount()
  })

  it.each(['typed', 'picked', 'edited'])('手敲和参考问法走相同的服务端判断 %s', async (mode) => {
    const { w, act } = setup(7, 'photo')
    const wording = mode === 'picked' ? examples.photo : '说说合照中的桌子吧'
    if (mode !== 'typed') {
      await w.get('.samples-toggle').trigger('click')
      await w.findAll('.sample')[1].trigger('click')
    }
    if (mode !== 'picked') await w.get('input').setValue(wording)
    ask.mockResolvedValueOnce({ action: 'photo', text: null, ai: false })
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(ask.mock.calls[0][0]).toEqual({
      p: 7,
      question: wording,
      available: ['photo'],
      log: [],
      recent: [],
    })
    expect(act).toHaveBeenCalledExactlyOnceWith('photo')
    w.unmount()
  })

  it('问错前提只读回应，不记为证词，换人时重置问法', async () => {
    const { w, g, act } = setup(7, 'photo')
    await w.get('.samples-toggle').trigger('click')
    await w.get('.sample').trigger('click')
    ask.mockResolvedValueOnce({ action: null, ai: false, focus: 'years', text: '好多年了。' })
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(w.get('article.latest').text()).toContain('好多年了')
    expect(act).not.toHaveBeenCalled()
    expect(g.s.log).toEqual([])
    SAY[2] = '笔录'
    references[6] = ['推门见到所长时是几点？']
    g.s.p = 6
    await flushPromises()
    expect(w.find('.samples').exists()).toBe(false)
    await w.get('.samples-toggle').trigger('click')
    expect(w.get('.samples').text()).toContain('推门')
    expect(w.text()).not.toContain('好多年了')
    w.unmount()
  })

  it.each(['timeout', 'invalid', 'disabled'])('降级时须玩家确认本地建议 %s', async (situation) => {
    const { w, act, send } = setup(7, 'parting')
    if (situation === 'timeout') ask.mockRejectedValueOnce(new Error('timeout'))
    else
      ask.mockResolvedValueOnce({
        action: situation === 'invalid' ? 'refute' : null,
        text: null,
        ai: false,
      })
    await send('临走前有别的事吗？')
    expect(act).not.toHaveBeenCalled()
    expect(w.find('.samples').exists()).toBe(false)
    expect(w.get('article.latest').text()).not.toContain(examples.parting)
    await w.get('.samples-toggle').trigger('click')
    await w.get('.sample').trigger('click')
    expect(w.get('input').element.value).toBe(examples.parting)
    expect(act).not.toHaveBeenCalled()
    ask.mockRejectedValueOnce(new Error('offline'))
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(act).toHaveBeenCalledExactlyOnceWith('parting')
    expect(ask).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('第三次跑题显示告别，停止输入并自动返回，不记入口供', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { w, g, act, send } = setup(7, 'photo')
    const board = vi.spyOn(g, 'board')
    ask
      .mockResolvedValueOnce({ action: null, ai: true, text: '我没胃口。', focus: 'outside' })
      .mockResolvedValueOnce({ action: null, ai: false, text: '这是私事。', focus: 'privacy' })
      .mockResolvedValueOnce({
        action: null,
        ai: false,
        text: '我没有这个兴致。失陪了。',
        focus: 'endTalk',
      })
    await send('喝奶茶吗？')
    await send('加个微信？')
    expect(w.find('form').exists()).toBe(true)
    await w.get('.samples-toggle').trigger('click')
    await send('今天天气怎样？')
    expect(ask.mock.calls[2][0].recent).toEqual(['outside', 'privacy'])
    expect(w.get('article.latest').text()).toContain('失陪了')
    expect(w.get('header').text()).toContain('不耐烦')
    expect(w.find('.samples').exists()).toBe(false)
    expect(w.find('form').exists()).toBe(false)
    expect(w.get('[role=status]').text()).toContain('对话已结束')
    expect(g.s.log).toEqual([])
    expect(act).not.toHaveBeenCalled()
    vi.advanceTimersByTime(4500)
    expect(board).not.toHaveBeenCalled()
    vi.advanceTimersByTime(800)
    expect(board).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('换人时取消旧计时，重访保留历史但不累计上一次的跑题', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { w, g, send } = setup(7, 'photo')
    const board = vi.spyOn(g, 'board')
    SAY[2] = '初询笔录'
    g.talk({ p: 6, ask: '闲聊', answer: '嗯', focus: 'outside' })
    g.talk({ p: 6, ask: '闲聊', answer: '嗯', focus: 'privacy' })
    ask.mockResolvedValueOnce({ action: null, ai: false, text: '失陪了。', focus: 'endTalk' })
    await send('闲聊')
    g.s.p = 6
    await flushPromises()
    vi.advanceTimersByTime(6000)
    expect(board).not.toHaveBeenCalled()
    ask.mockResolvedValueOnce({ action: null, ai: true, text: '我不知道。', focus: 'outside' })
    await send('喜欢养猫吗？')
    expect(ask.mock.calls[1][0].recent).toEqual([])
    expect(w.find('form').exists()).toBe(true)
    w.unmount()
  })

  it('玩家只说自己输入的话，语气和剧情分开显示', async () => {
    const { w, act, send } = setup(7, 'leave')
    ask.mockResolvedValueOnce({
      action: 'leave',
      text: null,
      ai: true,
      direction: '沈砚沉默片刻。',
    })
    await send('请问什么时候走的？')
    expect(act).toHaveBeenCalledExactlyOnceWith('leave')
    expect(w.text()).toContain('沉默片刻')
    expect(w.text()).toContain('灯还亮着')
    expect(w.text()).not.toContain('自动追问')
    expect(w.findAll('article.latest .me')).toHaveLength(1)
    expect(w.find('.follow-up').exists()).toBe(false)
    expect(w.find('.samples').exists()).toBe(false)
    w.unmount()
  })
})
