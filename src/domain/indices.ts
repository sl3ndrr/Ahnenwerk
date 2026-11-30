import { asciiCompare } from './model'
import type { FamilyDocument, ParentSlot, ParentUnion, Partnership, PersonId, UnionId } from './model'

export interface ParentEdge extends ParentSlot {
  personId: PersonId
  childId: PersonId
  unionId: UnionId
}

function append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
  const entries = map.get(key)
  if (entries) entries.push(value)
  else map.set(key, [value])
}

export function buildIndices(document: Pick<FamilyDocument, 'persons' | 'unions' | 'childLinks'>) {
  const persons = new Map(document.persons.map(person => [person.id, person]))
  const unions = new Map([...document.unions].sort((a, b) => asciiCompare(a.id, b.id)).map(union => [union.id, union]))
  const parentsByChild = new Map<PersonId, ParentEdge[]>()
  const childrenByParent = new Map<PersonId, ParentEdge[]>()
  const childrenByUnion = new Map<UnionId, PersonId[]>()
  const parentUnionsByChild = new Map<PersonId, ParentUnion[]>()
  const parentUnionsByParent = new Map<PersonId, ParentUnion[]>()
  const partnershipsByPerson = new Map<PersonId, Partnership[]>()

  for (const union of unions.values()) {
    if (union.type === 'partnership') {
      for (const partner of union.partners) append(partnershipsByPerson, partner, union)
    } else {
      const parents = new Set(union.parents.flatMap(slot => slot.personId ? [slot.personId] : []))
      for (const parent of parents) append(parentUnionsByParent, parent, union)
    }
  }

  const links = [...document.childLinks].sort((a, b) => asciiCompare(a.unionId, b.unionId) || asciiCompare(a.childId, b.childId))
  for (const { unionId, childId } of links) {
    const union = unions.get(unionId)
    if (union?.type !== 'parentage') continue
    append(childrenByUnion, unionId, childId)
    append(parentUnionsByChild, childId, union)

    for (const slot of union.parents) {
      if (!slot.personId) continue
      const edge: ParentEdge = { ...slot, personId: slot.personId, childId, unionId }
      append(parentsByChild, childId, edge)
      append(childrenByParent, slot.personId, edge)
    }
  }

  return { persons, unions, parentsByChild, childrenByParent, childrenByUnion, parentUnionsByChild, parentUnionsByParent, partnershipsByPerson }
}
