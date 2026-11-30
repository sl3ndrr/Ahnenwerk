import { expect, it } from 'vitest'
import { applyCommand } from '../src/domain/commands'
import { demoDocument, exampleDocuments } from '../src/domain/demo'
import { generations } from '../src/domain/generations'
import { buildIndices } from '../src/domain/indices'
import { emptyDocument, newPerson } from '../src/domain/model'
import { plausibility } from '../src/domain/plausibility'
import { project } from '../src/graph/projection'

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
