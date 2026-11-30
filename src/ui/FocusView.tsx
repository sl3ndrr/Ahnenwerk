import { useMemo } from 'react'
import type { buildIndices, ParentEdge } from '../domain/indices'
import { personName } from '../domain/model'
import type { Partnership, Person, PersonId, Portrait } from '../domain/model'
import { dateText, forms, kinds, lifeYears, roles, statuses } from '../domain/presentation'
import { Avatar } from './Avatar'

type Indices = ReturnType<typeof buildIndices>
interface Member { id: PersonId; roles: string[]; episodes: Partnership[] }

export function focusLevels(indices: Indices, focus: PersonId) {
  function group(edges: ParentEdge[], up: boolean) {
    const members = new Map<PersonId, Member>()
    for (const edge of edges) {
      const id = up ? edge.personId : edge.childId
      const other = personName(indices.persons.get(up ? edge.childId : edge.personId)!)
      const role = up ? `${roles[edge.role]} von ${other} · ${kinds[edge.kind]}` : `Kind von ${other} · ${kinds[edge.kind]}`
      const member = members.get(id) ?? { id, roles: [], episodes: [] }
      if (!member.roles.includes(role)) member.roles.push(role)
      members.set(id, member)
    }
    return [...members.values()]
  }
  const parents = group(indices.parentsByChild.get(focus) ?? [], true)
  const children = group(indices.childrenByParent.get(focus) ?? [], false)
  function unknownParents(ids: PersonId[]) {
    return [...new Set(ids.flatMap(id => (indices.parentUnionsByChild.get(id) ?? []).flatMap(union =>
      union.parents.filter(slot => !slot.personId).map(slot =>
        `${roles[slot.role]} von ${personName(indices.persons.get(id)!)} unbekannt · ${kinds[slot.kind]}`,
      ),
    )))]
  }
  const center = new Map<PersonId, Member>()
  center.set(focus, { id: focus, roles: [], episodes: [] })
  for (const episode of indices.partnershipsByPerson.get(focus) ?? []) {
    const id = episode.partners.find(id => id !== focus)!
    const member = center.get(id) ?? { id, roles: [], episodes: [] }
    member.episodes.push(episode)
    center.set(id, member)
  }
  return [
    { heading: 'Großeltern', members: group(parents.flatMap(({ id }) => indices.parentsByChild.get(id) ?? []), true),
      unknown: unknownParents(parents.map(({ id }) => id)) },
    { heading: 'Eltern', members: parents, unknown: unknownParents([focus]) },
    { heading: 'Fokus & Partnerschaften', members: [...center.values()], unknown: [] },
    { heading: 'Kinder', members: children, unknown: [] },
    { heading: 'Enkelkinder', members: group(children.flatMap(({ id }) => indices.childrenByParent.get(id) ?? []), false), unknown: [] },
  ]
}

function episodeText(episode: Partnership) {
  const start = dateText(episode.start)
  const end = dateText(episode.end)
  const interval = start && end ? `${start} – ${end}` : start ? `ab ${start}` : end ? `bis ${end}` : 'Zeitraum unbekannt'
  return `${forms[episode.form]} · ${statuses[episode.status.state]} · ${interval}`
}

export function FocusView({ indices, portraits, focus, selected, select }: {
  indices: Indices; portraits: ReadonlyMap<PersonId, Portrait>; focus: Person | undefined
  selected: PersonId | null; select: (id: PersonId) => void
}) {
  const levels = useMemo(() => focus && focusLevels(indices, focus.id), [indices, focus])
  return <section className="subview" aria-label="Fokus-Ansicht">
    <header className="subview-bar"><h2>Fokus-Ansicht</h2>{focus && <span>Ich · {personName(focus)}</span>}</header>
    {levels ? <div className="hourglass">{levels.map(({ heading, members, unknown }) => <section className="focus-tier" key={heading}>
      <h3>{heading}</h3>
      {members.length ? <div className="focus-row">{members.map(({ id, roles, episodes }) => {
        const person = indices.persons.get(id)!
        return <button className="focus-card" key={id} type="button" data-person-id={id} data-gender={person.gender}
          data-focus={id === focus?.id} aria-pressed={selected === id} onClick={() => select(id)}>
          <span className="focus-card-top"><Avatar person={person} portrait={portraits.get(id)} />
            <span><strong>{personName(person)}</strong><small>{lifeYears(person)}</small></span></span>
          {roles.map(role => <small className="focus-role" key={role}>{role}</small>)}
          {episodes.map(episode => <small className="focus-role" key={episode.id}>{episodeText(episode)}</small>)}
        </button>
      })}</div> : unknown.length === 0 && <p className="muted">Keine Personen erfasst</p>}
      {unknown.map(role => <p className="muted" key={role}>{role}</p>)}
    </section>)}</div> : <p className="panel-message">Wähle im Steckbrief eine Person als Fokus.</p>}
  </section>
}
