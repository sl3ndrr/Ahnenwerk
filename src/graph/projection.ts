import { asciiCompare } from '../domain/model'
import type { FamilyDocument, ParentKind, PersonId, UnionId } from '../domain/model'
import { buildIndices } from '../domain/indices'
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
  slotIndex?: number
}

export interface Projection { nodes: GraphNode[]; edges: GraphEdge[] }

type Indices = ReturnType<typeof buildIndices>

export function revealPath(indices: Indices, target: PersonId, collapsed: ReadonlySet<UnionId>) {
  const queue = [target]
  const previous = new Map<PersonId, { child: PersonId; union: UnionId } | null>([[target, null]])
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    const parents = indices.parentsByChild.get(id) ?? []
    if (!parents.length) {
      const result = new Set(collapsed)
      for (let step = previous.get(id); step; step = previous.get(step.child)) result.delete(step.union)
      return result.size === collapsed.size ? collapsed : result
    }
    for (const edge of parents) {
      if (previous.has(edge.personId)) continue
      previous.set(edge.personId, { child: id, union: edge.unionId })
      queue.push(edge.personId)
    }
  }
  return collapsed
}

export function visiblePeople(indices: Indices, collapsed: ReadonlySet<UnionId>, focus?: PersonId | null) {
  const visible = new Set([...indices.persons.keys()].filter(id => !indices.parentsByChild.has(id)))
  function walk(queue: PersonId[]) {
    for (let i = 0; i < queue.length; i++) for (const group of indices.parentUnionsByParent.get(queue[i]) ?? []) {
      if (collapsed.has(group.id)) continue
      for (const child of indices.childrenByUnion.get(group.id) ?? []) {
        if (visible.has(child)) continue
        visible.add(child)
        queue.push(child)
      }
    }
  }
  walk([...visible])
  if (focus && !visible.has(focus)) { visible.add(focus); walk([focus]) }
  return visible
}

export function project(document: FamilyDocument, collapsed: ReadonlySet<UnionId> = new Set(), indices = buildIndices(document), focus?: PersonId | null): Projection {
  const visible = collapsed.size ? visiblePeople(indices, collapsed, focus) : new Set(indices.persons.keys())
  const nodes: GraphNode[] = document.persons.filter(({ id }) => visible.has(id)).map(({ id }) => ({ id, type: 'person', width: 196, height: 84 }))
  const edges: GraphEdge[] = []
  const displayedGroups = new Set<UnionId>()
  for (const union of document.unions) {
    if (union.type === 'partnership') {
      if (!union.partners.every(id => visible.has(id))) continue
      nodes.push({ id: union.id, type: 'partnership', width: 168, height: 32 })
      for (const person of union.partners) {
        edges.push({ id: JSON.stringify([person, union.id]), source: person, target: union.id, kind: union.form })
      }
      continue
    }
    const known = union.parents.filter(slot => slot.personId !== null)
    const children = indices.childrenByUnion.get(union.id) ?? []
    if (known.length ? !known.some(slot => visible.has(slot.personId!)) : !children.some(id => visible.has(id))) continue
    displayedGroups.add(union.id)
    const unknown = union.parents.filter(slot => slot.personId === null)
      .map(slot => `${roles[slot.role]} unbekannt (${kinds[slot.kind].toLowerCase()})`).join(' · ')
    nodes.push({ id: union.id, type: 'parentage', width: unknown ? 205 : 24, height: unknown ? 44 : 24, unknown })
    for (const [index, slot] of union.parents.entries()) {
      if (slot.personId && visible.has(slot.personId)) edges.push({ id: JSON.stringify([slot.personId, union.id, index]),
        source: slot.personId, target: union.id, kind: slot.kind, slotIndex: index })
    }
  }
  for (const { unionId, childId } of document.childLinks) {
    if (!displayedGroups.has(unionId) || collapsed.has(unionId) || !visible.has(childId)) continue
    edges.push({ id: JSON.stringify([unionId, childId]), source: unionId, target: childId, kind: 'child' })
  }
  return {
    nodes: nodes.sort((a, b) => asciiCompare(a.id, b.id)),
    edges: edges.sort((a, b) => asciiCompare(a.id, b.id)),
  }
}
