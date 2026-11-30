import type { ElkPoint } from 'elkjs/lib/elk-api'
import type { GraphEdge, GraphNode } from './projection'

export type SceneNode = GraphNode & { x: number; y: number }
export type SceneEdge = GraphEdge & { sections: ElkPoint[][] }

export interface Scene {
  nodes: SceneNode[]
  edges: SceneEdge[]
  bounds: { x: number; y: number; width: number; height: number }
}

export function sceneBounds(nodes: SceneNode[], edges: SceneEdge[]): Scene['bounds'] {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  function include(x: number, y: number) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  for (const node of nodes) {
    include(node.x, node.y)
    include(node.x + node.width, node.y + node.height)
  }
  for (const edge of edges) for (const section of edge.sections) for (const point of section) include(point.x, point.y)
  return nodes.length ? { x: left - 12, y: top - 12, width: right - left + 24, height: bottom - top + 24 }
    : { x: 0, y: 0, width: 1, height: 1 }
}
