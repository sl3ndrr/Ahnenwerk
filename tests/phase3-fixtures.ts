import { demoDocument } from '../src/domain/demo'
import { emptyDocument, newPerson } from '../src/domain/model'
import type { FamilyDocument, PersonId, UnionId } from '../src/domain/model'
import { validateDocument } from '../src/domain/schema'

export function phase3Family(): FamilyDocument {
  const family = demoDocument()
  family.persons.push({ ...newPerson('Robin', 'Sommer', 'p_robin'), birth: { date: { precision: 'circa', year: 1996 }, place: 'Bremen' } })
  family.persons.push({ ...newPerson('Nora', 'Sommer', 'p_nora'), deceased: true,
    death: { date: { precision: 'year', year: 2014 }, place: '' } })
  for (const person of family.persons) {
    if (person.id === 'p_grete') person.birth.date = { precision: 'circa', year: 1950 }
    if (person.id === 'p_elise') person.deceased = true
  }
  family.unions.push(
    { id: 'u_ida_pflege', type: 'parentage', parents: [{ personId: 'p_nora', kind: 'foster', role: 'mother' }] },
    { id: 'u_lia_pflege', type: 'parentage', parents: [{ personId: 'p_robin', kind: 'foster', role: 'parent' }] },
    { id: 'u_ida_robin_1', type: 'partnership', partners: ['p_ida', 'p_robin'], form: 'marriage',
      start: { precision: 'year', year: 2018 }, end: { precision: 'circa', year: 2020 }, status: { state: 'divorced' } },
    { id: 'u_ida_robin_2', type: 'partnership', partners: ['p_ida', 'p_robin'], form: 'marriage',
      start: { precision: 'year', year: 2022 }, end: null, status: { state: 'current' } },
  )
  family.childLinks.push({ unionId: 'u_ida_pflege', childId: 'p_ida' }, { unionId: 'u_lia_pflege', childId: 'p_lia' })
  return validateDocument(family)
}

export function largeFamily(): FamilyDocument {
  const family = emptyDocument()
  const width = 25
  const id = (n: number): PersonId => `p_${String(n).padStart(3, '0')}`
  family.focusId = id(0)
  for (let i = 0; i < 500; i++) {
    family.persons.push(newPerson(`Person ${i + 1}`, '', id(i)))
    if (i < width) continue
    const layer = Math.floor(i / width)
    const position = i % width
    const base = (layer - 1) * width
    const parentUnion: UnionId = `u_parents_${i}`
    family.unions.push({ id: parentUnion, type: 'parentage', parents: [
      { personId: id(base + position), kind: 'biological', role: 'mother' },
      { personId: id(base + (position + 1) % width), kind: i % 7 ? 'biological' : 'adoptive', role: 'parent' },
    ] })
    family.childLinks.push({ unionId: parentUnion, childId: id(i) })
    if (i % 11 === 0) family.unions.push({ id: `u_pair_${i}`, type: 'partnership',
      partners: [id(i), id(base + (position + 5) % width)], form: 'partnership', status: { state: 'current' }, start: null, end: null })
  }
  return validateDocument(family)
}
