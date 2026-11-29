import { newPerson } from './model'
import type { ChildLink, FamilyDocument, Gender, ParentSlot, ParentUnion, PersonId, UnionId } from './model'
import { validateDocument } from './schema'

const members: [PersonId, string, string, Gender, number][] = [
  ['p_ada', 'Ada', 'Wolff', 'female', 1978],
  ['p_ben', 'Ben', 'Wolff', 'male', 2008],
  ['p_elise', 'Elise', 'Hartmann', 'female', 1928],
  ['p_grete', 'Grete', 'Hartmann', 'female', 1950],
  ['p_hanna', 'Hanna', 'Neumann', 'female', 2004],
  ['p_ida', 'Ida', 'Hartmann', 'female', 1997],
  ['p_karl', 'Karl', 'Neumann', 'male', 1975],
  ['p_leo', 'Leo', 'Hartmann', 'male', 2000],
  ['p_lia', 'Lia', 'Hartmann', 'female', 2020],
  ['p_marta', 'Marta', 'Hartmann', 'female', 1974],
  ['p_paul', 'Paul', 'Berger', 'male', 1972],
  ['p_ruth', 'Ruth', 'Hartmann', 'female', 1953],
]

function parent(personId: PersonId, role: ParentSlot['role'], kind: ParentSlot['kind'] = 'biological'): ParentSlot {
  return { personId, role, kind }
}

const groups: [UnionId, ParentSlot[], PersonId[]][] = [
  ['u_ada', [parent('p_ada', 'mother')], ['p_ben']],
  ['u_elise', [parent('p_elise', 'mother')], ['p_grete', 'p_ruth']],
  ['u_grete', [parent('p_grete', 'mother')], ['p_marta']],
  ['u_ida', [parent('p_ida', 'mother', 'adoptive')], ['p_lia']],
  ['u_marta_karl', [parent('p_marta', 'mother'), parent('p_karl', 'father')], ['p_hanna']],
  ['u_marta_paul', [parent('p_marta', 'mother'), parent('p_paul', 'father')], ['p_ida', 'p_leo']],
]

export function demoDocument(): FamilyDocument {
  const complete = new Set<PersonId>(['p_hanna', 'p_ida', 'p_leo'])
  const persons = members.map(([id, givenName, familyName, gender, year]) => ({
    ...newPerson(givenName, familyName, id), gender,
    birth: { date: { precision: 'year', year }, place: '' },
    biologicalParentsComplete: complete.has(id),
  }))
  const unions = groups.map<ParentUnion>(([id, parents]) => ({ id, type: 'parentage', parents }))
  const childLinks = groups.flatMap<ChildLink>(([unionId, , children]) => children.map(childId => ({ unionId, childId })))

  return validateDocument({
    format: 'ahnenwerk', schemaVersion: 1, title: 'Familie Hartmann', focusId: 'p_ida', persons,
    unions: [...unions, {
      id: 'u_marta_ada', type: 'partnership', partners: ['p_ada', 'p_marta'],
      form: 'marriage', status: { state: 'current' }, start: null, end: null,
    }],
    childLinks, portraits: [],
  })
}
