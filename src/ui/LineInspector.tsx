import type { buildIndices } from '../domain/indices'
import { personName } from '../domain/model'
import type { PersonId } from '../domain/model'
import { dateText, forms, kinds, roles, statuses } from '../domain/presentation'
import type { GraphEdge } from '../graph/projection'
import type { Relation } from './Profile'

export function LineInspector({ edge, indices, readOnly, close, edit, select, showClose = true }: {
  edge: GraphEdge; indices: ReturnType<typeof buildIndices>; readOnly: boolean
  close: () => void; edit: (person: PersonId, relation: Relation) => void; select: (id: PersonId) => void; showClose?: boolean
}) {
  const union = [...indices.unions.values()].find(union => union.id === edge.source || union.id === edge.target)
  const label = (id: PersonId) => personName(indices.persons.get(id)!)
  const nameButton = (id: PersonId) => <button type="button" className="text-button" onClick={() => select(id)}>{label(id)}</button>
  const children = union?.type === 'parentage' ? indices.childrenByUnion.get(union.id) ?? [] : []
  const selectedChildren = edge.kind === 'child' ? children.filter(id => id === edge.target) : children
  const pairs = union?.type === 'parentage' ? selectedChildren.flatMap(childId => union.parents.flatMap((slot, index) => {
    if (edge.slotIndex !== undefined && edge.slotIndex !== index) return []
    return [{ slot, index, childId }]
  })) : []
  return <div className="profile line-inspector">
    <div className="line-inspector-title"><h2>Beziehung</h2>
      {showClose && <button type="button" onClick={close}>Zum Steckbrief</button>}</div>
    {union?.type === 'partnership' && <section className="profile-section">
      <h3>{forms[union.form]} · {statuses[union.status.state]}</h3>
      <ul className="relatives">{union.partners.map(id => <li key={id}>{nameButton(id)}</li>)}</ul>
      <p>{dateText(union.start) || 'Beginn unbekannt'} – {dateText(union.end) || 'Ende offen'}</p>
      {union.status.state === 'widowed' && <p>Verstorben · {label(union.status.deceasedId)}</p>}
      {!readOnly && <button type="button" onClick={() => edit(union.partners[0], { type: 'episode', episode: union })}>Episode bearbeiten</button>}
    </section>}
    {union?.type === 'parentage' && <section className="profile-section">
      <h3>{pairs.length > 1 ? 'Kind und Elternrolle wählen' : 'Elternrolle'}</h3>
      <ul className="relatives">{pairs.map(({ slot, index, childId }) => <li key={`${childId}:${index}`}>
        <div>{nameButton(childId)}<small>{roles[slot.role]} · {kinds[slot.kind]}</small>
          {slot.personId ? nameButton(slot.personId) : <small>Elternperson unbekannt</small>}</div>
        {!readOnly && <button type="button" className="icon"
          aria-label={`Elternrolle ${slot.personId ? label(slot.personId) : 'Unbekannt'} für ${label(childId)} bearbeiten`}
          onClick={() => edit(childId, { type: 'slot', group: union, childId, index })}>✎</button>}
      </li>)}</ul>
    </section>}
    {!union && <p>Die Verbindung wurde bereits gelöst.</p>}
  </div>
}
