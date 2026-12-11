/** Inspection rig and step narration per case and action. case_001's rigs ride on
 *  the 3D prop geometry in floorplan.ts; case_002 has no 3D floor, so its survey
 *  rooms carry their own rigs here. Matching by actionId alone would leak one
 *  case's rigs into the other because both reuse A01.. ids. */
import { PROPS, type PropKind } from '../world3d/floorplan'

export interface InspectionSpec {
  kind: PropKind
  rig: string
  steps: string[]
}

const GENERIC: InspectionSpec = {
  kind: 'physical',
  rig: '现场检视台',
  steps: ['检查现场物件', '登记发现'],
}

const case002: Record<string, InspectionSpec> = {
  A01: {
    kind: 'device',
    rig: '风挡门禁记录终端',
    steps: ['唤醒端门记录', '筛选发车前铅封记录'],
  },
  A02: {
    kind: 'physical',
    rig: '铺位物证检视台',
    steps: ['检查物证表面', '核对物证袋封签'],
  },
  A03: {
    kind: 'physical',
    rig: '押运箱核查台',
    steps: ['开箱核对箱号', '检查内衬夹层'],
  },
  A04: {
    kind: 'physical',
    rig: '签单与便笺核验夹',
    steps: ['翻阅茶座签单', '比对遗留便笺字迹'],
  },
  A05: {
    kind: 'physical',
    rig: '乘务值班台',
    steps: ['翻阅值班日志', '检查面板拨片位置'],
  },
  A06: {
    kind: 'device',
    rig: '风挡供电与校时面板',
    steps: ['切换供电回路日志', '核对时钟同步记录'],
  },
  A07: {
    kind: 'physical',
    rig: '工具架与台账检视台',
    steps: ['核对工具架缺位', '比对耗材领用台账'],
  },
  A08: {
    kind: 'physical',
    rig: '备品箱比对台',
    steps: ['开箱取出备品', '比对档案底片'],
  },
}

export function inspectionSpecFor(
  caseId: string | null | undefined,
  actionId: string,
): InspectionSpec {
  if (caseId === 'case_002') return case002[actionId] ?? GENERIC
  if (caseId === 'case_001') {
    const prop = PROPS.find((item) => item.actionId === actionId)
    if (prop) return { kind: prop.kind, rig: prop.rig, steps: prop.steps }
  }
  return GENERIC
}
