import { expect, it } from 'vitest'
import { applyCommand } from '../src/domain/commands'
import { demoDocument, exampleDocuments } from '../src/domain/demo'
import { generations } from '../src/domain/generations'
import { buildIndices } from '../src/domain/indices'
import { emptyDocument, newPerson } from '../src/domain/model'
import { plausibility } from '../src/domain/plausibility'
import { project } from '../src/graph/projection'
import { focusLevels } from '../src/ui/FocusView'
import { timeline } from '../src/ui/TimelineView'
import { phase3Family } from './phase3-fixtures'

it('ordnet jede Person in die höchste belegte Elterngeneration ein', () => {
  const indices = buildIndices(demoDocument())
  const levels = generations(indices)
  expect(levels.get('p_elise')).toBe(1)
  expect(levels.get('p_leo')).toBe(4)
  expect(levels.get('p_lia')).toBe(5)
  expect(levels.size).toBe(indices.persons.size)
  expect(generations(buildIndices(exampleDocuments[2].document())).get('p_ida')).toBe(4)
})

it('zeichnet Partnerschaftsepisoden als Senken und modelliert Elternrollen getrennt', () => {
  const family = exampleDocuments[1].document()
  const graph = project(family)
  expect(graph.nodes.filter(node => node.type === 'person')).toHaveLength(family.persons.length)
  const partners = graph.nodes.filter(node => node.type === 'partnership')
  expect(partners).toHaveLength(2)
  for (const partner of partners) {
    expect(graph.edges.filter(edge => edge.target === partner.id)).toHaveLength(2)
    expect(graph.edges.filter(edge => edge.source === partner.id)).toHaveLength(0)
  }
  expect(graph.edges.find(edge => edge.source === 'p_ida' && edge.kind === 'adoptive')?.target).toBe('u_ida')
})

it('verwirft einen ungültigen Beziehungsbefehl zusammen mit der neu angelegten Person', () => {
  const family = demoDocument()
  expect(() => applyCommand(family, { type: 'batch', commands: [
    { type: 'add-person', person: newPerson('Neu', '', 'p_new') },
    { type: 'set-parents', childId: 'p_elise', biologicalParentsComplete: false, groups: [[
      { personId: 'p_ida', kind: 'foster', role: 'parent' },
    ]] },
  ] })).toThrow('Abstammungszyklus')
  expect(family.persons.some(person => person.id === 'p_new')).toBe(false)
})

it('warnt nur, wenn ein Elternalter unter 13 aus sicheren Datumsgrenzen folgt', () => {
  const parent = newPerson('Elternteil', '', 'p_parent')
  const child = newPerson('Kind', '', 'p_child')
  parent.birth.date = { precision: 'year', year: 2000 }
  child.birth.date = { precision: 'year', year: 2012 }
  const document = applyCommand({ ...emptyDocument(), persons: [parent, child] }, {
    type: 'set-parents', childId: child.id, biologicalParentsComplete: false,
    groups: [[{ personId: parent.id, kind: 'biological', role: 'parent' }]],
  })
  expect(plausibility(buildIndices(document))).toHaveLength(1)
  for (const date of [{ precision: 'circa', year: 2012 }, { precision: 'year', year: 2013 }, null] as const) {
    const changed = applyCommand(document, { type: 'update-person', person: { ...child, birth: { date, place: '' } } })
    expect(plausibility(buildIndices(changed))).toEqual([])
  }
})

it('fasst in der Sanduhr Elternrollen über alle Unionen und sämtliche Partner-Episoden zusammen', () => {
  const family = phase3Family()
  family.childLinks.push({ unionId: 'u_grete', childId: 'p_nora' })
  const levels = focusLevels(buildIndices(family), 'p_ida')
  expect(levels[1].members.map(member => member.id).sort()).toEqual(['p_marta', 'p_nora', 'p_paul'])
  expect(levels[0].members.filter(member => member.id === 'p_grete')).toHaveLength(1)
  expect(levels[0].members.find(member => member.id === 'p_grete')?.roles).toHaveLength(2)
  expect(levels[2].members.find(member => member.id === 'p_robin')?.episodes).toHaveLength(2)
  expect(levels[3].members.find(member => member.id === 'p_lia')?.roles).toContain('Kind von Ida Hartmann · Adoptiv')
})

it('ordnet ungeklärte Geburten hinten in ihrer Gruppe ein und berücksichtigt bekannte Todesjahre auf der Achse', () => {
  const family = phase3Family()
  const levels = generations(buildIndices(family))
  const chronological = timeline(family.persons, levels, 'birth', 2026)
  expect(chronological.rows.at(-1)).toMatchObject({ person: { id: 'p_nora' }, birth: undefined, death: 2014 })
  expect(chronological.rows.find(row => row.person.id === 'p_grete')?.birth).toBe(1950)
  expect(chronological.rows.find(row => row.person.id === 'p_elise')?.death).toBeUndefined()
  expect(chronological.position(2014)).toBeLessThan(chronological.position(2026))
  const byGeneration = timeline(family.persons, levels, 'generation', 2026)
  expect(byGeneration.rows.findIndex(row => row.person.id === 'p_nora')).toBeLessThan(byGeneration.rows.findIndex(row => row.person.id === 'p_ida'))
})
