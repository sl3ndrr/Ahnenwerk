import { useMemo, useState } from 'react'
import { asciiCompare, personName } from '../domain/model'
import type { FamilyDate, Person, PersonId, Portrait } from '../domain/model'
import { dateYear } from '../domain/presentation'
import { Avatar } from './Avatar'

type Sort = 'birth' | 'generation'
const year = (date: FamilyDate | null) => date?.precision === 'day' ? Number(date.iso.slice(0, 4)) : date?.year
const names = new Intl.Collator('de')

export function timeline(persons: Person[], generation: ReadonlyMap<PersonId, number>, sort: Sort, today: number) {
  const rows = persons.map(person => ({ person, birth: year(person.birth.date), death: year(person.death.date) }))
  rows.sort((a, b) => (sort === 'generation' ? (generation.get(a.person.id) ?? 1) - (generation.get(b.person.id) ?? 1) : 0)
    || (a.birth ?? Infinity) - (b.birth ?? Infinity) || names.compare(personName(a.person), personName(b.person)) || asciiCompare(a.person.id, b.person.id))
  let min = today, max = today
  for (const { birth, death } of rows) {
    for (const value of [birth, death]) if (value !== undefined) {
      min = Math.min(value, min)
      max = Math.max(value, max)
    }
  }
  const stepSize = Math.max(1, (max - min) / 7)
  const scale = 10 ** Math.floor(Math.log10(stepSize))
  const step = ([1, 2, 5, 10].find(value => value * scale >= stepSize) ?? 10) * scale
  const start = Math.floor(min / step) * step - step
  const end = Math.ceil(max / step) * step + step
  const ticks = Array.from({ length: (end - start) / step + 1 }, (_, i) => start + i * step)
  return { rows, ticks, position: (value: number) => 100 * (value - start) / (end - start) }
}

export function TimelineView({ persons, generation, portraits, selected, select }: {
  persons: Person[]; generation: ReadonlyMap<PersonId, number>; portraits: ReadonlyMap<PersonId, Portrait>
  selected: PersonId | null; select: (id: PersonId) => void
}) {
  const [sort, setSort] = useState<Sort>('birth')
  const today = new Date().getFullYear()
  const { rows, ticks, position } = useMemo(() => timeline(persons, generation, sort, today), [persons, generation, sort, today])
  const todayLine = <span className="timeline-today" style={{ left: `${position(today)}%` }} />
  return <section className="subview" aria-label="Zeitstrahl">
    <header className="subview-bar"><h2>Zeitstrahl</h2><label><span className="sr-only">Zeitstrahl sortieren</span>
      <select value={sort} onChange={event => setSort(event.target.value as Sort)}>
        <option value="birth">Nach Geburtsjahr</option><option value="generation">Nach Generation</option>
      </select></label></header>
    {rows.length ? <div className="timeline-scroll" role="region" aria-label="Jahresachse" tabIndex={0}><div className="timeline-panel">
      <div className="timeline-axis"><span>Person</span><div className="timeline-scale">{todayLine}
        {ticks.map(tick => <span key={tick} className="timeline-tick" style={{ left: `${position(tick)}%` }}>{tick}</span>)}
        <span className="timeline-today-label" style={{ left: `${position(today)}%` }}>Heute</span>
      </div></div>
      {rows.map(({ person, birth, death }) => {
        const birthText = dateYear(person.birth.date)
        const deathText = dateYear(person.death.date)
        const endText = deathText ? `† ${deathText}` : person.deceased ? 'Sterbejahr unbekannt' : 'Sterbedatum offen'
        const openEnd = Math.max(birth ?? today, today)
        return <button type="button" className="timeline-row" key={person.id} data-person-id={person.id}
          data-gender={person.gender} aria-pressed={selected === person.id} onClick={() => select(person.id)}>
          <span className="timeline-person"><Avatar person={person} portrait={portraits.get(person.id)} />
            <span><strong>{personName(person)}</strong><small>{birthText ? `* ${birthText}` : 'Geburtsjahr unbekannt'} · {endText}</small></span>
          </span>
          <span className="timeline-track" aria-hidden="true">{todayLine}
            {birth !== undefined && <span className="timeline-bar" data-open={death === undefined}
              data-circa-birth={person.birth.date?.precision === 'circa'} data-circa-death={person.death.date?.precision === 'circa'}
              style={{ left: `${position(birth)}%`, width: `${Math.max(0, position(death ?? openEnd) - position(birth))}%` }} />}
            {birth === undefined && death !== undefined && <span className="timeline-death" data-circa={person.death.date?.precision === 'circa'}
              style={{ left: `${position(death)}%` }} />}
          </span>
        </button>
      })}
    </div></div> : <p className="panel-message">Noch keine Personen erfasst.</p>}
  </section>
}
