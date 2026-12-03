// The chart option for the relationship graph: exactly the server projection, nothing else.
import type { EChartsOption } from 'echarts'
import type { RelationshipGraph } from '../api/types'

/** ECharts draws on a canvas and cannot read CSS variables: these are theme.css tokens,
 *  kept equal to it by tests/design-tokens.test.ts. */
export const GRAPH_TOKENS = {
  '--tm-text-muted': '#9aa5b5',
  '--tm-paper': '#ece8df',
  '--tm-amber': '#d49a45',
} as const

export function graphOption(graph: RelationshipGraph): EChartsOption {
  const series = {
    type: 'graph',
    layout: 'circular',
    circular: { rotateLabel: true },
    // Only what the backend projected: no invented nodes, edges or styling sources.
    data: graph.nodes.map((node) => ({ id: node.character_id, name: node.name })),
    links: graph.edges.map((edge) => ({
      source: edge.from_character_id,
      target: edge.to_character_id,
      value: edge.relationship_type,
      lineStyle: {
        color: GRAPH_TOKENS['--tm-text-muted'],
        type:
          edge.assertion_kind === 'TESTIMONY' || edge.credibility === 'UNVERIFIED'
            ? 'dashed'
            : 'solid',
      },
    })),
    // Dark stage: paper-colored labels, muted links, amber nodes instead of ECharts blue.
    label: { show: true, color: GRAPH_TOKENS['--tm-paper'] },
    itemStyle: { color: GRAPH_TOKENS['--tm-amber'] },
    roam: true,
  }
  return { series: [series] } as EChartsOption
}
