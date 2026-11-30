import { lazy, Suspense } from 'react'
import { buildIndices } from '../domain/indices'
import type { Kinship } from '../domain/kinship'
import { personName } from '../domain/model'
import type { ParentUnion, Partnership, Person, PersonId, Portrait } from '../domain/model'
import { dateText, forms, genders, kinds, roles, statuses } from '../domain/presentation'
import type { PlausibilityHint } from '../domain/plausibility'
import { Avatar } from './Avatar'
import { KinshipProof } from './KinshipProof'

const Markdown = lazy(() => import('./Markdown'))
export type Relation =
  | { type: 'parent' | 'child' | 'partner' }
  | { type: 'slot'; childId: PersonId; group: ParentUnion; index: number }
  | { type: 'episode'; episode: Partnership }

export function Profile({ person, portrait, focusId, indices, readOnly, hints, kinship, select, focus, edit, relation, remove, showInTree, setComplete }: {
  person: Person; portrait?: Portrait; focusId: PersonId | null; indices: ReturnType<typeof buildIndices>
  readOnly: boolean; hints: PlausibilityHint[]; select: (id: PersonId) => void; focus: () => void
  edit: (target?: 'birth' | 'death') => void; relation: (relation: Relation) => void; remove: () => void
  setComplete: (complete: boolean) => void
  kinship?: Kinship; showInTree: () => void
}) {
  const parentGroups = indices.parentUnionsByChild.get(person.id) ?? []
  const children = indices.childrenByParent.get(person.id) ?? []
  const partners = indices.partnershipsByPerson.get(person.id) ?? []
  const focused = focusId === person.id
  const focusPerson = focusId ? indices.persons.get(focusId) : undefined
  const label = (id: PersonId) => personName(indices.persons.get(id)!)
  const birth = [dateText(person.birth.date), person.birth.place].filter(Boolean).join(' · ')
  const death = [dateText(person.death.date), person.death.place].filter(Boolean).join(' · ')
  const canMarkComplete = parentGroups.some(group => group.parents.some(slot => slot.kind === 'biological'))
    && !parentGroups.some(group => group.parents.some(slot => slot.kind === 'biological' && !slot.personId))

  return <div className="profile">
    <div className="profile-main">
      <Avatar person={person} portrait={portrait} large />
      <div className="profile-identity"><h2>{personName(person)}</h2>
        <p>{focused ? <span className="tag">Ich · Fokus</span> : focusPerson && <>Fokus · {personName(focusPerson)}</>}</p>
      </div>
    </div>
    <div className="profile-actions">
      {!readOnly && <><button type="button" className="primary" onClick={() => edit()}>Bearbeiten</button>
        <button type="button" disabled={focused} onClick={focus}>Fokussieren</button></>}
      <button type="button" onClick={showInTree}>Im Gesamtbaum zeigen</button>
    </div>
    {focusPerson && <section className="profile-section profile-kinship" aria-label="Verwandtschaft zum Fokus" aria-live="polite">
      <h3>Verwandtschaft zum Fokus</h3>
      {kinship ? <><strong>{kinship.label}</strong>
        <KinshipProof relationship={kinship} persons={indices.persons} select={select} />
        {kinship.others.length > 0 && <details><summary>Weitere Beziehungen</summary>
          {kinship.others.map(relation => <div key={relation.label}><strong>{relation.label}</strong>
            <KinshipProof relationship={relation} persons={indices.persons} select={select} /></div>)}
        </details>}
      </> : <p className="muted">Verwandtschaft wird ermittelt …</p>}
    </section>}
    <dl className="profile-facts">
      <dt>Geburt</dt><dd>{birth || 'Unbekannt'}</dd>
      {person.deceased && <><dt>Tod</dt><dd>{death || 'Datum unbekannt'}</dd></>}
      {person.birthName && <><dt>Geburtsname</dt><dd>{person.birthName}</dd></>}
      <dt>Geschlecht</dt><dd>{genders[person.gender]}</dd>
      {person.occupation && <><dt>Beruf</dt><dd>{person.occupation}</dd></>}
      {person.extra.map(field => <div className="profile-extra" key={field.key}><dt>{field.key}</dt><dd>{field.value}</dd></div>)}
    </dl>
    {hints.length > 0 && <section className="profile-section"><h3>Plausibilität</h3>
      {hints.map(hint => <button type="button" className="hint-link" key={hint.message} disabled={readOnly}
        onClick={() => edit(hint.field)}>{hint.message}</button>)}</section>}
    {[['Biografie', person.biographyMd], ['Notizen', person.notesMd]].map(([heading, text]) => text.trim() && <section className="profile-section" key={heading}>
      <h3>{heading}</h3><Suspense fallback="Text lädt …"><Markdown text={text} /></Suspense>
    </section>)}
    <section className="profile-section">
      <h3>Verwandte</h3>
      {!readOnly && <div className="relative-actions">
        <button type="button" onClick={() => relation({ type: 'parent' })}>+ Elternteil</button>
        <button type="button" onClick={() => relation({ type: 'partner' })}>+ Partner:in</button>
        <button type="button" onClick={() => relation({ type: 'child' })}>+ Kind</button>
      </div>}
      {parentGroups.length > 0 && <h4>Eltern</h4>}
      {parentGroups.map(group => <ul className="relatives" key={group.id}>{group.parents.map((slot, index) => <li key={index}>
        <div>{slot.personId ? <button type="button" className="text-button" onClick={() => select(slot.personId!)}>{label(slot.personId)}</button> : 'Unbekannt'}
          <small>{roles[slot.role]} · {kinds[slot.kind]}</small></div>
        {!readOnly && <button type="button" className="icon" aria-label={`Elternrolle ${slot.personId ? label(slot.personId) : 'Unbekannt'} bearbeiten`}
          onClick={() => relation({ type: 'slot', group, childId: person.id, index })}>✎</button>}
      </li>)}</ul>)}
      {(canMarkComplete || person.biologicalParentsComplete) && <label className="check complete-parents">
        <input type="checkbox" checked={person.biologicalParentsComplete} disabled={readOnly}
          onChange={event => setComplete(event.target.checked)} /> Biologische Eltern vollständig</label>}
      {partners.length > 0 && <h4>Partnerschaften</h4>}
      <ul className="relatives">{partners.map(episode => {
        const other = episode.partners.find(id => id !== person.id)!
        const interval = [dateText(episode.start), dateText(episode.end)].filter(Boolean).join(' – ')
        return <li key={episode.id}>
          <div><button type="button" className="text-button" onClick={() => select(other)}>{label(other)}</button>
            <small>{forms[episode.form]} · {statuses[episode.status.state]}{interval && ` · ${interval}`}</small></div>
          {!readOnly && <button type="button" className="icon" aria-label={`Partnerschaft mit ${label(other)} bearbeiten`}
            onClick={() => relation({ type: 'episode', episode })}>✎</button>}
        </li>
      })}</ul>
      {children.length > 0 && <h4>Kinder</h4>}
      <ul className="relatives">{children.map(edge => {
        const group = indices.unions.get(edge.unionId) as ParentUnion
        const index = group.parents.findIndex(slot => slot.personId === person.id && slot.kind === edge.kind)
        return <li key={`${edge.unionId}:${edge.childId}:${edge.kind}`}>
          <div><button type="button" className="text-button" onClick={() => select(edge.childId)}>{label(edge.childId)}</button>
            <small>{kinds[edge.kind]} · {roles[edge.role]}</small></div>
          {!readOnly && <button type="button" className="icon" aria-label={`Beziehung zu ${label(edge.childId)} bearbeiten`}
            onClick={() => relation({ type: 'slot', group, index, childId: edge.childId })}>✎</button>}
        </li>
      })}</ul>
      {parentGroups.length + children.length + partners.length === 0 && <p className="muted">Keine Beziehungen erfasst.</p>}
    </section>
    {!readOnly && <button className="danger" type="button" onClick={remove}>Person löschen</button>}
  </div>
}
