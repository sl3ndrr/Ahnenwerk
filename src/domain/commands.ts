import { buildIndices } from './indices'
import { asciiCompare, emptyDocument } from './model'
import type { FamilyDocument, ParentSlot, ParentUnion, Partnership, Person, PersonId, UnionId } from './model'
import { DocumentError, validateCandidate } from './schema'

export type FamilyCommand =
  | { type: 'add-person'; person: Person }
  | { type: 'rename-person'; id: PersonId; givenName: string; familyName: string }
  | { type: 'update-person'; person: Person }
  | { type: 'set-focus'; id: PersonId | null }
  | { type: 'set-parents'; childId: PersonId; groups: ParentSlot[][]; biologicalParentsComplete: boolean }
  | { type: 'add-partnership'; partnership: Partnership }
  | { type: 'update-partnership'; partnership: Partnership }
  | { type: 'delete-person'; id: PersonId }
  | { type: 'clear' }

function withDeathStatus(person: Person): Person {
  return person.deceased || (!person.death.date && !person.death.place.trim()) ? person : { ...person, deceased: true }
}

function replaceRow<Row extends { id: string }>(rows: Row[], replacement: Row, field: string): Row[] {
  if (!rows.some(row => row.id === replacement.id)) throw new DocumentError(`${field}[${replacement.id}]`, 'Eintrag fehlt')
  return rows.map(row => row.id === replacement.id ? replacement : row)
}

function knownGroupKey(slots: ParentSlot[]): string | undefined {
  if (slots.some(slot => slot.personId === null)) return undefined
  return JSON.stringify(slots.map(slot => JSON.stringify([slot.personId, slot.kind, slot.role])).sort(asciiCompare))
}

function setParents(document: FamilyDocument, command: Extract<FamilyCommand, { type: 'set-parents' }>): FamilyDocument {
  const { childId, groups, biologicalParentsComplete } = command
  const child = document.persons.find(person => person.id === childId)
  if (!child) throw new DocumentError(`persons[${childId}]`, 'Kind fehlt')

  const unions = [...document.unions]
  const childLinks = document.childLinks.filter(link => link.childId !== childId)
  const reusableGroups = new Map<string, UnionId>()
  for (const union of [...unions].sort((a, b) => asciiCompare(a.id, b.id))) {
    if (union.type !== 'parentage') continue
    const key = knownGroupKey(union.parents)
    if (key !== undefined && !reusableGroups.has(key)) reusableGroups.set(key, union.id)
  }

  for (const parents of groups) {
    const key = knownGroupKey(parents)
    let id = key === undefined ? undefined : reusableGroups.get(key)
    if (!id) {
      const union: ParentUnion = { id: `u_${crypto.randomUUID()}`, type: 'parentage', parents }
      id = union.id
      unions.push(union)
      if (key !== undefined) reusableGroups.set(key, id)
    }
    childLinks.push({ unionId: id, childId })
  }

  const usedUnions = new Set(childLinks.map(link => link.unionId))
  return {
    ...document, childLinks,
    unions: unions.filter(union => union.type === 'partnership' || usedUnions.has(union.id)),
    persons: replaceRow(document.persons, { ...child, biologicalParentsComplete }, 'persons'),
  }
}

export function deletionImpact(document: FamilyDocument, id: PersonId) {
  const indices = buildIndices(document)
  return {
    parents: indices.parentsByChild.get(id) ?? [],
    children: indices.childrenByParent.get(id) ?? [],
    partnerships: indices.partnershipsByPerson.get(id) ?? [],
    portrait: document.portraits.find(portrait => portrait.personId === id),
  }
}

function deletePerson(document: FamilyDocument, id: PersonId): FamilyDocument {
  if (!document.persons.some(person => person.id === id)) throw new DocumentError(`persons[${id}]`, 'Person fehlt')
  const impact = deletionImpact(document, id)
  const changedChildren = new Set(impact.children.filter(edge => edge.kind === 'biological').map(edge => edge.childId))
  const persons = document.persons.filter(person => person.id !== id).map(person =>
    changedChildren.has(person.id) && person.biologicalParentsComplete ? { ...person, biologicalParentsComplete: false } : person)
  const remainingLinks = document.childLinks.filter(link => link.childId !== id)
  const usedUnions = new Set(remainingLinks.map(link => link.unionId))
  const unions = document.unions.flatMap<FamilyDocument['unions'][number]>(union => {
    if (union.type === 'partnership') return union.partners.includes(id) ? [] : [union]
    if (!usedUnions.has(union.id)) return []
    const parents = union.parents.filter(slot => slot.personId !== id)
    if (!parents.some(slot => slot.personId !== null)) return []
    return [parents.length === union.parents.length ? union : { ...union, parents }]
  })
  const remainingUnions = new Set(unions.map(union => union.id))
  return {
    ...document, persons, unions,
    childLinks: remainingLinks.filter(link => remainingUnions.has(link.unionId)),
    portraits: document.portraits.filter(portrait => portrait.personId !== id),
    focusId: document.focusId === id ? persons.map(person => person.id).sort(asciiCompare)[0] ?? null : document.focusId,
  }
}

function createCandidate(document: FamilyDocument, command: FamilyCommand): FamilyDocument {
  switch (command.type) {
    case 'add-person':
      return { ...document, persons: [...document.persons, withDeathStatus(command.person)], focusId: document.focusId ?? command.person.id }
    case 'rename-person': {
      const person = document.persons.find(person => person.id === command.id)
      if (!person) throw new DocumentError(`persons[${command.id}]`, 'Person fehlt')
      const { givenName, familyName } = command
      if (person.givenName === givenName && person.familyName === familyName) return document
      return { ...document, persons: replaceRow(document.persons, { ...person, givenName, familyName }, 'persons') }
    }
    case 'update-person':
      return { ...document, persons: replaceRow(document.persons, withDeathStatus(command.person), 'persons') }
    case 'set-focus':
      return document.focusId === command.id ? document : { ...document, focusId: command.id }
    case 'set-parents':
      return setParents(document, command)
    case 'add-partnership':
      return { ...document, unions: [...document.unions, command.partnership] }
    case 'update-partnership': {
      const partnership = document.unions.find(union => union.id === command.partnership.id)
      if (partnership?.type !== 'partnership') throw new DocumentError(`unions[${command.partnership.id}]`, 'Partnerschaft fehlt')
      return { ...document, unions: replaceRow(document.unions, command.partnership, 'unions') }
    }
    case 'delete-person':
      return deletePerson(document, command.id)
    case 'clear':
      return emptyDocument()
  }
}

export function applyCommand(document: FamilyDocument, command: FamilyCommand): FamilyDocument {
  const candidate = createCandidate(document, command)
  if (candidate !== document) validateCandidate(candidate)
  return candidate
}
