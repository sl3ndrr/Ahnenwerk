import { expect, it } from 'vitest'
import { demoDocument } from '../src/domain/demo'
import { createKinship } from '../src/domain/kinship'
import { emptyDocument, newPerson } from '../src/domain/model'
import type { FamilyDocument, Gender, ParentKind, ParentRole, PersonId } from '../src/domain/model'

function add(family: FamilyDocument, id: PersonId, gender: Gender = 'unknown') {
  family.persons.push({ ...newPerson(id.slice(2), '', id), gender })
}

function parents(family: FamilyDocument, child: PersonId, slots: [PersonId | null, ParentRole, ParentKind?][]) {
  const id = `u_test_${family.unions.length}` as const
  family.unions.push({ id, type: 'parentage', parents: slots.map(([personId, role, kind = 'biological']) => ({ personId, role, kind })) })
  family.childLinks.push({ unionId: id, childId: child })
}

it('benennt Idas Verwandte in Fokus→Ziel-Richtung mit belegten Kanten', () => {
  const family = demoDocument()
  const calculate = createKinship(family, 'p_ida')
  expect(calculate('p_ida').label).toBe('Ich')
  expect(calculate('p_ruth').label).toBe('Großtante mütterlicherseits')
  expect(calculate('p_ruth').steps.map(step => step.to)).toEqual(['p_marta', 'p_grete', 'p_elise', 'p_ruth'])
  expect(calculate('p_leo').label).toBe('Bruder')
  expect(calculate('p_hanna').label).toBe('Halbschwester')
  expect(calculate('p_ben').label).toBe('Stiefbruder')
  expect(calculate('p_ben').steps.map(step => step.direction)).toEqual(['up', 'pair', 'down'])
  expect(calculate('p_lia').label).toBe('Adoptivtochter')
  expect(createKinship(family, 'p_lia')('p_ida').label).toBe('Adoptivmutter')
})

it('wertet unbekannte Slots nicht als Beleg und kennzeichnet unvollständige Elternschaft', () => {
  const family = emptyDocument()
  for (const id of ['p_a', 'p_b', 'p_c', 'p_m'] as const) add(family, id)
  parents(family, 'p_a', [['p_m', 'mother'], [null, 'father']])
  parents(family, 'p_b', [['p_m', 'mother'], [null, 'father']])
  parents(family, 'p_c', [[null, 'father']])
  const calculate = createKinship(family, 'p_a')
  expect(calculate('p_b')).toMatchObject({ label: 'Geschwisterperson', detail: 'Weitere Elternschaft ungeklärt' })
  expect(calculate('p_c').label).toBe('Keine bekannte Verbindung')
})

it('unterscheidet Pflegerollen, gemischte Geschwister und direkte Mehrfachrollen', () => {
  const family = demoDocument()
  add(family, 'p_kim')
  parents(family, 'p_kim', [['p_ida', 'mother', 'foster']])
  parents(family, 'p_lia', [['p_ida', 'mother', 'foster']])
  const calculate = createKinship(family, 'p_ida')
  expect(calculate('p_kim').label).toBe('Pflegekind')
  expect(calculate('p_lia').others.map(relation => relation.label)).toEqual(['Pflegetochter'])
  expect(createKinship(family, 'p_kim')('p_lia').label).toBe('Adoptivschwester')
  expect(createKinship(family, 'p_kim')('p_ida').label).toBe('Pflegemutter')
})

it('bevorzugt eine aktuelle Wiederheirat und zeigt die frühere Episode als weiteren Beleg', () => {
  const family = demoDocument()
  const current = family.unions.find(union => union.type === 'partnership')!
  if (current.type !== 'partnership') throw Error('Partnerschaft fehlt')
  family.unions.push({ ...current, id: 'u_ehemalig', status: { state: 'divorced' } })
  const result = createKinship(family, 'p_ida')('p_ben')
  expect(result.label).toBe('Stiefbruder')
  expect(result.others.map(relation => relation.label)).toContain('Stiefbruder (ehemalig)')
})

it('vereint gleich kurze Abstammungszweige einschließlich zweier Mütter und nennt versetzte Cousinen', () => {
  const family = emptyDocument()
  for (const id of ['p_root', 'p_m1', 'p_m2', 'p_z', 'p_peer', 'p_far', 'p_focus'] as const) add(family, id, 'female')
  for (const id of ['p_m1', 'p_m2', 'p_z'] as const) parents(family, id, [['p_root', 'mother']])
  parents(family, 'p_focus', [['p_m1', 'mother'], ['p_m2', 'mother']])
  parents(family, 'p_peer', [['p_z', 'mother']])
  parents(family, 'p_far', [['p_peer', 'mother']])
  const calculate = createKinship(family, 'p_focus')
  expect(calculate('p_z')).toMatchObject({ label: 'Tante', detail: 'Über m1 und m2' })
  expect(calculate('p_far').label).toBe('Cousine 1. Grades, 1 Generation unterhalb')
  expect(calculate('p_far').steps.map(step => step.to)).toEqual(['p_m1', 'p_root', 'p_z', 'p_peer', 'p_far'])
  expect(createKinship(family, 'p_far')('p_focus').label).toBe('Cousine 1. Grades, 1 Generation oberhalb mütterlicherseits')
})

it('spricht einen Schwiegerweg ohne Ehe aus und zeigt nach Eheschließung den Schwiegerbegriff', () => {
  const family = demoDocument()
  const episode = family.unions.find(union => union.type === 'partnership')!
  if (episode.type !== 'partnership') throw Error('Partnerschaft fehlt')
  episode.form = 'partnership'
  expect(createKinship(family, 'p_ada')('p_grete').label).toBe('Ich → Partnerin Marta Hartmann → Mutter Grete Hartmann')
  episode.form = 'marriage'
  expect(createKinship(family, 'p_ada')('p_grete').label).toBe('Schwiegermutter')
})
