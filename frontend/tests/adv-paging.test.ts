import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOX_WIDTH,
  LINES_PER_PAGE,
  charsPerPage,
  pageCapacity,
  paginate,
} from '../src/composables/advPaging'

describe('ADV 文本框分页', () => {
  it('一页装得下的回答只有一页', () => {
    expect(paginate('我一直在休息区。', 60)).toEqual(['我一直在休息区。'])
  })

  it('空回答仍然占一页，文本框不会变成空白', () => {
    expect(paginate('', 60)).toEqual([''])
  })

  it('超出容量时按容量切页，拼接回来一字不少', () => {
    const text = '甲'.repeat(130)
    const pages = paginate(text, 60)
    expect(pages).toHaveLength(3)
    expect(pages.join('')).toBe(text)
  })

  it('每页三行，容量由文本框宽度与字号推出', () => {
    expect(LINES_PER_PAGE).toBe(3)
    expect(charsPerPage(1520, 19)).toBe(Math.floor(1520 / 19) * 3)
  })

  it('宽度为零时至少留一行，避免除零产生空页', () => {
    expect(charsPerPage(0, 19)).toBeGreaterThanOrEqual(LINES_PER_PAGE)
  })

  it('测不到布局宽度时用设计宽度兜底，仍给出整三行的容量', () => {
    expect(pageCapacity(0)).toBe(pageCapacity(DEFAULT_BOX_WIDTH))
    expect(pageCapacity(0) % LINES_PER_PAGE).toBe(0)
    expect(pageCapacity(0)).toBeGreaterThan(0)
  })
})
