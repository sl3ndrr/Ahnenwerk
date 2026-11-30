import { buildIndices } from './indices'
import { personName } from './model'
import type { FamilyDate, PersonId } from './model'

export interface PlausibilityHint {
  personId: PersonId
  field: 'birth' | 'death'
  message: string
}

function bounds(date: FamilyDate | null): [string, string] | undefined {
  if (!date || date.precision === 'circa') return
  if (date.precision === 'day') return [date.iso, date.iso]
  const year = String(date.year).padStart(4, '0')
  return [`${year}-01-01`, `${year}-12-31`]
}

function thirteenthBirthday(earliest: string): string {
  const year = Number(earliest.slice(0, 4)) + 13
  const monthDay = earliest.endsWith('-02-29') ? '-02-28' : earliest.slice(4)
  return `${String(year).padStart(5, '0')}${monthDay}`
}

export function plausibility(indices: ReturnType<typeof buildIndices>): PlausibilityHint[] {
  const hints: PlausibilityHint[] = []
  for (const person of indices.persons.values()) {
    const birth = bounds(person.birth.date)
    if (!birth) continue
    const death = bounds(person.death.date)
    if (death && death[1] < birth[0]) hints.push({
      personId: person.id, field: 'death', message: `${personName(person)} hat ein Sterbejahr vor dem Geburtsjahr.`,
    })
    for (const edge of indices.parentsByChild.get(person.id) ?? []) {
      if (edge.kind !== 'biological') continue
      const parent = indices.persons.get(edge.personId)!
      const parentBirth = bounds(parent.birth.date)
      if (parentBirth && `0${birth[1]}` < thirteenthBirthday(parentBirth[0])) hints.push({
        personId: person.id, field: 'birth',
        message: `${personName(parent)} war bei der Geburt von ${personName(person)} unter 13 Jahre alt.`,
      })
    }
  }
  return hints
}
