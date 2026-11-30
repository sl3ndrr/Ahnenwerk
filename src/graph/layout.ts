import ELK from 'elkjs/lib/elk-api'
import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api'
import workerUrl from 'elkjs/lib/elk-worker.min.js?url'
import { asciiCompare } from '../domain/model'
import type { Projection } from './projection'
import { sceneBounds } from './scene'
import type { Scene } from './scene'

export function createLayout(options: ConstructorParameters<typeof ELK>[0] = { workerUrl }) {
  const elk = new ELK(options)

  async function arrange({ nodes, edges }: Projection, order: string[] = []): Promise<Scene> {
    const ranks = new Map(order.map((id, index) => [id, index]))
    const ordered = order.length ? [...nodes].sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity) || asciiCompare(a.id, b.id)) : nodes
    const children: ElkNode[] = ordered.map(({ id, width, height }) => ({
      id, width, height, ports: [], layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
    }))
    const byId = new Map(children.map(node => [node.id, node]))
    function port(edgeId: string, nodeId: string, side: 'NORTH' | 'SOUTH'): string {
      const id = `${edgeId}:${side}`
      const port: ElkPort = { id, width: 1, height: 1, layoutOptions: { 'elk.port.side': side } }
      byId.get(nodeId)!.ports!.push(port)
      return id
    }
    const elkEdges: ElkExtendedEdge[] = edges.map(edge => ({
      id: edge.id, sources: [port(edge.id, edge.source, 'SOUTH')], targets: [port(edge.id, edge.target, 'NORTH')],
    }))
    for (const child of children) child.ports!.sort((a, b) => asciiCompare(a.id, b.id))
    const result = await elk.layout({
      id: 'ahnenwerk', children, edges: elkEdges,
      layoutOptions: {
        'elk.algorithm': 'layered', 'elk.direction': 'DOWN', 'elk.edgeRouting': 'ORTHOGONAL',
        'elk.randomSeed': '1', 'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        'elk.spacing.nodeNode': '32', 'elk.layered.spacing.nodeNodeBetweenLayers': '60',
        ...(order.length ? {
          'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
          'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
        } : {}),
      },
    })
    const nodeLookup = new Map(result.children?.map(node => [node.id, node]))
    const edgeLookup = new Map(result.edges?.map(edge => [edge.id, edge]))
    const sceneNodes = nodes.map(node => ({ ...node, x: nodeLookup.get(node.id)!.x!, y: nodeLookup.get(node.id)!.y! }))
    const sceneEdges = edges.map(edge => ({
      ...edge, sections: (edgeLookup.get(edge.id)?.sections ?? [])
        .map(({ startPoint, bendPoints, endPoint }) => [startPoint, ...(bendPoints ?? []), endPoint]),
    }))
    return { nodes: sceneNodes, edges: sceneEdges, bounds: sceneBounds(sceneNodes, sceneEdges) }
  }
  return { arrange, dispose: () => elk.terminateWorker() }
}
