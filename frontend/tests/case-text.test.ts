import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CaseText from '../src/night/CaseText.vue'
import { caseText } from '../src/night/caseText'

function marked(text: string) {
  const parts = caseText(text)
  expect(parts.map((p) => p.text).join('')).toBe(text)
  return parts.filter((p) => p.emphasis).map((p) => p.text)
}

describe('案卷文字标注', () => {
  it('保留时间区间、称呼及关键记录', () => {
    expect(marked('21:09—21:18，沈老师在所长办公室。约 21:12 陆衡提到 B17 文件袋。')).toEqual([
      '21:09',
      '21:18',
      '沈老师',
      '所长办公室',
      '约 21:12',
      '陆衡',
      'B17',
      '文件袋',
    ])
    expect(marked('停电十分钟。陆衡明确次日上报。值班员没有等到回电。')).toEqual([
      '十分钟',
      '陆衡',
      '次日上报',
      '没有等到回电',
    ])
  })
  it('标出带单位的数量和省略单位的改账数字', () => {
    expect(marked('B17 入库 100 盒，各组签字确认共用 60 盒。林澄负责加总。')).toEqual([
      'B17',
      '100 盒',
      '60 盒',
      '林澄',
    ])
    expect(marked('实际用掉六十，登记用掉一百。多写了四十盒。')).toEqual(['六十', '一百', '四十盒'])
    expect(marked('许岚亲签，把用量从 60 改为 100。')).toEqual(['许岚', '60', '100'])
    expect(marked('入库一百盒，结余为零。')).toEqual(['一百盒', '零'])
  })
  it('减少重复，不单独强调语气词、日常数字或临别原话', () => {
    expect(marked('沈砚从一楼上来，沈砚往后挪了一点。')).toEqual(['沈砚', '一楼'])
    expect(marked('我没说过。刚才那句话，你就当没听见。')).toEqual([])
  })
  it('各类重点使用同一标记，保留换行，安全显示文本', async () => {
    const text = '九点零八分，许岚\n“<b>周启</b>”'
    const wrapper = mount(CaseText, { props: { text } })
    expect(wrapper.element.textContent).toBe(text)
    expect(wrapper.find('b').exists()).toBe(false)
    expect(wrapper.findAll('strong').map((n) => n.text())).toEqual(['九点零八分', '许岚', '周启'])
    await wrapper.setProps({ text: '买方签收 40 盒。' })
    expect(wrapper.get('strong').text()).toBe('40 盒')
  })
})
