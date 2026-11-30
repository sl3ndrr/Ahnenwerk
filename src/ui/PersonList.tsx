import { useMemo } from 'react'
import { asciiCompare, personName } from '../domain/model'
import type { Person, PersonId, Portrait } from '../domain/model'
import { dateYear, searchText } from '../domain/presentation'
import { Avatar } from './Avatar'

const names = new Intl.Collator('de')
export type ListSort = 'generation' | 'name'

export function comparePeople(a: Person, b: Person): number {
  return names.compare(personName(a), personName(b)) || asciiCompare(a.id, b.id)
}

export function PersonList({ persons, portraits, generation, focusId, selected, query, setQuery, sort, setSort, select }: {
  persons: Person[]; portraits: ReadonlyMap<PersonId, Portrait>; generation: ReadonlyMap<PersonId, number>
  focusId: PersonId | null; selected: PersonId | null; query: string; setQuery: (query: string) => void
  sort: ListSort; setSort: (sort: ListSort) => void; select: (id: PersonId) => void
}) {
  const counts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const person of persons) {
      const name = searchText(personName(person))
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return counts
  }, [persons])
  const sorted = useMemo(() => [...persons].sort((a, b) =>
    (sort === 'generation' ? (generation.get(a.id) ?? 1) - (generation.get(b.id) ?? 1) : 0) || comparePeople(a, b)),
  [persons, generation, sort])
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean)
  const matches = sorted.filter(person => {
    const text = searchText([personName(person), person.birthName, person.birth.place, person.death.place, person.id].join(' '))
    return terms.every(term => text.includes(term))
  })

  return <section className="person-list" aria-label="Personenverzeichnis">
    <div className="list-head">
      <label className="search"><span aria-hidden="true">⌕</span><span className="sr-only">Personen suchen</span>
        <input type="search" data-autofocus placeholder="Personen suchen …" value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="list-options">
        <span aria-live="polite">{matches.length} {terms.length ? 'Treffer' : matches.length === 1 ? 'Person' : 'Personen'}</span>
        <label><span className="sr-only">Sortierung</span><select value={sort} onChange={event => setSort(event.target.value as ListSort)}>
          <option value="generation">Generation</option><option value="name">A–Z</option>
        </select></label>
      </div>
    </div>
    {!matches.length && <p className="panel-message">{persons.length ? 'Keine Personen gefunden.' : 'Dein Stammbaum ist leer.'}</p>}
    <ul className="people">{matches.map(person => {
      const name = personName(person)
      const detail = [dateYear(person.birth.date), person.birth.place].filter(Boolean).join(' · ')
      const duplicate = (counts.get(searchText(name)) ?? 0) > 1
      return <li key={person.id}>
        <button type="button" className="person-row" aria-pressed={selected === person.id} onClick={() => select(person.id)}>
          <Avatar person={person} portrait={portraits.get(person.id)} />
          <span className="person-text">
            <strong className="ellipsis">{name}</strong>
            {(detail || duplicate) && <small className="ellipsis" title={duplicate ? person.id : undefined}>
              {[detail, duplicate ? person.id : ''].filter(Boolean).join(' · ')}
            </small>}
          </span>
          {focusId === person.id && <span className="tag">Ich</span>}
        </button>
      </li>
    })}</ul>
  </section>
}
