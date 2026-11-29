import { useMemo } from 'react'
import { asciiCompare, personName } from '../domain/model'
import type { FamilyDate, Person, PersonId } from '../domain/model'

function searchText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('ß', 'ss')
}

function birthYear(date: FamilyDate | null): string | null {
  if (!date) return null
  if (date.precision === 'day') return String(Number(date.iso.slice(0, 4)))
  return date.precision === 'circa' ? `ca. ${date.year}` : String(date.year)
}

export function initials(person: Person): string {
  const firstLetters = [person.givenName, person.familyName].flatMap(name => [...name.trim()].slice(0, 1))
  return firstLetters.join('').toLocaleUpperCase('de') || '?'
}

interface Props {
  persons: Person[]
  focusId: PersonId | null
  query: string
  readOnly: boolean
  onFocus: (id: PersonId) => void
}

export function PersonList({ persons, focusId, query, readOnly, onFocus }: Props) {
  const sorted = useMemo(() => [...persons].sort((a, b) => asciiCompare(a.id, b.id)), [persons])
  const names = useMemo(() => {
    const counts = new Map<string, number>()
    for (const person of persons) {
      const name = searchText(personName(person))
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return counts
  }, [persons])
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean)
  const matches = sorted.filter(person => {
    const text = searchText(`${personName(person)} ${person.birthName} ${person.id}`)
    return terms.every(term => text.includes(term))
  })

  return (
    <section className="panel person-list" aria-labelledby="people-heading">
      <header className="panel-header">
        <h2 id="people-heading">Personen</h2>
        <p className="list-count" aria-live="polite">{terms.length > 0 ? `${matches.length} von ${persons.length}` : persons.length}</p>
      </header>
      {persons.length === 0 && <p className="list-message">Dein Stammbaum ist leer. Lege eine Person an, um zu beginnen.</p>}
      {persons.length > 0 && matches.length === 0 && <p className="list-message">Keine Personen gefunden.</p>}
      {matches.length > 0 && (
        <ul className="people">
          {matches.map(person => {
            const name = personName(person)
            const sameName = (names.get(searchText(name)) ?? 0) > 1
            const year = birthYear(person.birth.date)
            const isFocused = person.id === focusId
            return (
              <li key={person.id}>
                <button className="person-row" type="button" disabled={readOnly} aria-pressed={isFocused} onClick={() => onFocus(person.id)}>
                  <span className="avatar" aria-hidden="true">{initials(person)}</span>
                  <span className="person-text">
                    <span className="person-name">{name}</span>
                    {sameName && <span className="person-detail">ID {person.id}</span>}
                  </span>
                  {year && <span className="person-detail person-year">{year}</span>}
                  {isFocused && <span className="focus-chip">Fokus</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
