import { describe, expect, it } from 'vitest'
import { applyCommand, deletionImpact } from '../src/domain/commands'
import { demoDocument } from '../src/domain/demo'
import { buildIndices } from '../src/domain/indices'
import { emptyDocument, newPerson, personName } from '../src/domain/model'
import type { FamilyDocument, ParentKind, ParentSlot, PersonId } from '../src/domain/model'
import { documentBytes, familyDateSchema, validateDocument } from '../src/domain/schema'

function family(...ids: PersonId[]): FamilyDocument {
  return { ...emptyDocument(), persons: ids.map(id => newPerson(id.slice(2), '', id)) }
}

function slot(personId: PersonId | null, kind: ParentKind = 'biological'): ParentSlot {
  return { personId, kind, role: 'parent' }
}

function parents(document: FamilyDocument, childId: PersonId, groups: ParentSlot[][], biologicalParentsComplete = false) {
  return applyCommand(document, { type: 'set-parents', childId, groups, biologicalParentsComplete })
}

describe('Abstammung', () => {
  it('lehnt einen gemischt biologisch-adoptiven Zyklus atomar mit Beziehungshinweis ab', () => {
    let document = family('p_a', 'p_b', 'p_c')
    document = parents(document, 'p_b', [[slot('p_a')]])
    document = parents(document, 'p_c', [[slot('p_b', 'adoptive')]])
    const before = structuredClone(document)

    expect(() => parents(document, 'p_a', [[slot('p_c')]])).toThrow(/childLinks\[u_.*p_.*\]: Abstammungszyklus/)
    expect(document).toEqual(before)
  })

  it('akzeptiert zwei gültige Abstammungspfade zum selben Vorfahren', () => {
    let document = family('p_ancestor', 'p_b', 'p_c', 'p_d')
    document = parents(document, 'p_b', [[slot('p_ancestor')]])
    document = parents(document, 'p_c', [[slot('p_ancestor')]])
    document = parents(document, 'p_d', [[slot('p_b'), slot('p_c')]], true)

    expect(validateDocument(document)).toEqual(document)
    const { parentsByChild, childrenByParent } = buildIndices(document)
    expect(childrenByParent.get('p_ancestor')?.map(edge => edge.childId)).toEqual(['p_b', 'p_c'])
    expect(parentsByChild.get('p_d')?.map(edge => edge.personId)).toEqual(['p_b', 'p_c'])
  })

  it('zählt mehrere Arten auf derselben Kante einmal und lehnt gleiche Fakten ab', () => {
    const document = family('p_a', 'p_b')
    expect(() => parents(document, 'p_b', [[slot('p_a'), slot('p_a', 'foster')]])).not.toThrow()
    expect(() => parents(document, 'p_b', [[slot('p_a')], [{ ...slot('p_a'), role: 'mother' }]])).toThrow('ist doppelt')
    expect(() => parents(document, 'p_a', [[slot('p_a', 'foster')]])).toThrow('eigener Elternteil')
  })

  it('verwendet bekannte Gruppen wieder und ändert nur das bearbeitete Kind', () => {
    let document = family('p_a', 'p_b', 'p_c')
    document = parents(document, 'p_b', [[slot('p_a')]])
    document = parents(document, 'p_c', [[slot('p_a')]])
    const sharedId = document.unions[0].id
    expect(document.unions).toHaveLength(1)
    document = parents(document, 'p_b', [[slot('p_a', 'adoptive')]])

    expect(document.unions).toHaveLength(2)
    expect(document.childLinks.find(link => link.childId === 'p_c')?.unionId).toBe(sharedId)
    document = parents(document, 'p_b', [])
    expect(document.unions.map(union => union.id)).toEqual([sharedId])
  })

  it('verknüpft unbekannte Slots nie über getrennte Eingaben und verbietet vollständige Angaben damit', () => {
    const document = family('p_a', 'p_b', 'p_c')
    expect(() => parents(document, 'p_b', [[slot(null)]])).toThrow('bekannter Elternteil')
    expect(() => parents(document, 'p_b', [[slot('p_a'), slot(null)]], true)).toThrow('vollständige Elternangaben')
    const first = parents(document, 'p_b', [[slot('p_a'), slot(null)]])
    const second = parents(first, 'p_c', [[slot('p_a'), slot(null)]])
    expect(second.unions).toHaveLength(2)
  })
})

describe('Dokument und Änderungen', () => {
  it('prüft Fremdschlüssel, Tabellenschlüssel, Fokus und die Dokumentversion', () => {
    const document = family('p_a')
    expect(() => validateDocument({ ...document, schemaVersion: 2 })).toThrow('Dokumentversion')
    expect(() => validateDocument({ ...document, extra: [] })).toThrow('Dokument')
    expect(() => validateDocument({ ...document, persons: [...document.persons, ...document.persons] })).toThrow('mehrfach vergeben')
    expect(() => validateDocument({ ...document, focusId: 'p_missing' })).toThrow('Fokusperson fehlt')
    expect(() => validateDocument({ ...document, childLinks: [{ unionId: 'u_missing', childId: 'p_a' }] })).toThrow('Eltern-Union')
  })

  it('akzeptiert Partnerschaften zwischen Generationen und prüft Episodenzustände', () => {
    const document = parents(family('p_a', 'p_b'), 'p_b', [[slot('p_a')]])
    const episode = { type: 'partnership', id: 'u_episode', partners: ['p_a', 'p_b'], form: 'marriage', status: { state: 'current' }, start: null, end: null } as const
    expect(() => validateDocument({ ...document, unions: [...document.unions, episode, { ...episode, id: 'u_second' }] })).not.toThrow()
    expect(() => validateDocument({ ...document, unions: [...document.unions, { ...episode, end: { precision: 'year', year: 2020 } }] })).toThrow('kein Ende')
    expect(() => validateDocument({ ...document, unions: [...document.unions, { ...episode, form: 'partnership', status: { state: 'divorced' } }] })).toThrow('setzt eine Ehe voraus')
    expect(() => validateDocument({ ...document, unions: [...document.unions, { ...episode, status: { state: 'widowed', deceasedId: 'p_a' } }] })).toThrow('verstorben erfasst')
  })

  it('entfernt beim Löschen betroffene Zeilen und setzt Vollständigkeit und Fokus zurück', () => {
    let document = family('p_z', 'p_b', 'p_a')
    document = parents(document, 'p_b', [[slot('p_z'), slot('p_a')]], true)
    document = applyCommand(document, { type: 'set-focus', id: 'p_z' })
    expect(deletionImpact(document, 'p_z').children.map(edge => edge.childId)).toEqual(['p_b'])
    document = applyCommand(document, { type: 'delete-person', id: 'p_z' })

    expect(document.focusId).toBe('p_a')
    expect(document.persons.find(person => person.id === 'p_b')?.biologicalParentsComplete).toBe(false)
    expect(buildIndices(document).parentsByChild.get('p_b')?.map(edge => edge.personId)).toEqual(['p_a'])
  })

  it('prüft gültige gregorianische Tage und setzt bei Sterbeort das Todeskennzeichen', () => {
    for (const iso of ['0001-01-01', '2000-02-29', '9999-12-31']) {
      expect(familyDateSchema.safeParse({ precision: 'day', iso }).success).toBe(true)
    }
    for (const iso of ['0000-01-01', '1900-02-29', '2024-04-31', '2025-01-01\n']) {
      expect(familyDateSchema.safeParse({ precision: 'day', iso }).success).toBe(false)
    }

    const person = newPerson('', '', 'p_a')
    const document = applyCommand(emptyDocument(), { type: 'add-person', person: { ...person, death: { date: null, place: 'Köln' } } })
    expect(document.persons[0].deceased).toBe(true)
    expect(personName(document.persons[0])).toBe('Unbekannt')
    expect(document.focusId).toBe('p_a')
    expect(() => validateDocument({ ...document, persons: [{ ...document.persons[0],
      birth: { place: '', date: { precision: 'day', iso: '2000-01-02' } },
      death: { place: '', date: { precision: 'day', iso: '2000-01-01' } },
    }] })).toThrow('vor dem Geburtsdatum')
  })

  it('setzt stabile Demo-IDs und zählt exakt die kompakten UTF-8-Bytes', () => {
    const demo = demoDocument()
    expect(demo).toEqual(demoDocument())
    expect(demo.persons).toHaveLength(12)
    expect(demo.focusId).toBe('p_ida')
    expect(demo.unions.find(union => union.id === 'u_marta_ada')).toMatchObject({ partners: ['p_ada', 'p_marta'], form: 'marriage' })
    const renamed = applyCommand(demo, { type: 'rename-person', id: 'p_ida', givenName: 'Änne 🌿', familyName: 'Weiß' })
    expect(documentBytes(renamed)).toBe(new TextEncoder().encode(JSON.stringify(renamed)).byteLength)
  })
})
