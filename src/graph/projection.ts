import { asciiCompare } from '../domain/model'
import type { FamilyDocument, ParentKind, PersonId, UnionId } from '../domain/model'
import { kinds, roles } from '../domain/presentation'

export type EdgeKind = ParentKind | 'child' | 'marriage' | 'partnership'
export type GraphNode =
  | { id: PersonId; type: 'person'; width: number; height: number }
  | { id: UnionId; type: 'parentage'; width: number; height: number; unknown: string }
  | { id: UnionId; type: 'partnership'; width: number; height: number }

export interface GraphEdge {
  id: string
  source: string
  target: string
  kind: EdgeKind
}

export interface Projection { nodes: GraphNode[]; edges: GraphEdge[] }

export function project(document: FamilyDocument): Projection {
  const nodes: GraphNode[] = document.persons.map(({ id }) => ({ id, type: 'person', width: 196, height: 84 }))
  const edges: GraphEdge[] = []
  for (const union of document.unions) {
    if (union.type === 'partnership') {
      nodes.push({ id: union.id, type: 'partnership', width: 168, height: 32 })
      for (const person of union.partners) {
        edges.push({ id: JSON.stringify([person, union.id]), source: person, target: union.id, kind: union.form })
      }
      continue
    }
    const unknown = union.parents.filter(slot => slot.personId === null)
      .map(slot => `${roles[slot.role]} unbekannt (${kinds[slot.kind].toLowerCase()})`).join(' · ')
    nodes.push({ id: union.id, type: 'parentage', width: unknown ? 205 : 24, height: unknown ? 44 : 24, unknown })
    for (const [index, slot] of union.parents.entries()) {
      if (slot.personId) edges.push({ id: JSON.stringify([slot.personId, union.id, index]), source: slot.personId, target: union.id, kind: slot.kind })
    }
  }
  for (const { unionId, childId } of document.childLinks) {
    edges.push({ id: JSON.stringify([unionId, childId]), source: unionId, target: childId, kind: 'child' })
  }
  return {
    nodes: nodes.sort((a, b) => asciiCompare(a.id, b.id)),
    edges: edges.sort((a, b) => asciiCompare(a.id, b.id)),
  }
}
