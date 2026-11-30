import { useState } from 'react'
import type { FormEvent } from 'react'
import type { FamilyCommand } from '../domain/commands'
import { newPerson, personName } from '../domain/model'
import type { ParentKind, ParentRole, ParentSlot, ParentUnion, Partnership, Person, PersonId, UnionId } from '../domain/model'
import { buildIndices } from '../domain/indices'
import { dateInput, forms, kinds, roles, statuses } from '../domain/presentation'
import { comparePeople } from './PersonList'
import type { Commit } from './PersonEditor'
import type { Relation } from './Profile'
import { parseDateInput } from './dateField'

export function relationTitle(relation: Relation): string {
  switch (relation.type) {
    case 'parent': return 'Elternteil hinzufügen'
    case 'partner': return 'Partner:in hinzufügen'
    case 'child': return 'Kind hinzufügen'
    case 'slot': return 'Elternrolle bearbeiten'
    case 'episode': return 'Partnerschaft bearbeiten'
  }
}

export function RelationEditor({ person, relation, indices, commit, close }: {
  person: Person; relation: Relation; indices: ReturnType<typeof buildIndices>; commit: Commit; close: () => void
}) {
  const slotEdit = relation.type === 'slot' ? relation : null
  const episode = relation.type === 'episode' ? relation.episode : null
  const isPartnership = relation.type === 'partner' || !!episode
  const isAddition = !slotEdit && !episode
  const ownRole = person.gender === 'female' ? 'mother' : person.gender === 'male' ? 'father' : 'parent'
  const [mode, setMode] = useState<'existing' | 'new' | 'unknown'>('existing')
  const [names, setNames] = useState({ given: '', family: '' })
  const [target, setTarget] = useState<PersonId | ''>('')
  const [groupId, setGroupId] = useState<UnionId | ''>('')
  const previous = slotEdit?.group.parents[slotEdit.index]
  const [slot, setSlot] = useState<{ kind: ParentKind; role: ParentRole }>({
    kind: previous?.kind ?? 'biological', role: previous?.role ?? (relation.type === 'child' ? ownRole : 'parent'),
  })
  const [slotPerson, setSlotPerson] = useState<PersonId | null>(previous?.personId ?? null)
  const [form, setForm] = useState<Partnership['form']>(episode?.form ?? 'partnership')
  const [status, setStatus] = useState<Partnership['status']['state']>(episode?.status.state ?? 'current')
  const [deceasedId, setDeceasedId] = useState<PersonId | ''>(episode?.status.state === 'widowed' ? episode.status.deceasedId : '')
  const [start, setStart] = useState(dateInput(episode?.start ?? null))
  const [end, setEnd] = useState(dateInput(episode?.end ?? null))
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const selectionChild = relation.type === 'child' ? (mode === 'existing' ? target : '') : person.id
  const selectableGroups = selectionChild ? indices.parentUnionsByChild.get(selectionChild) ?? [] : []
  const candidates = [...indices.persons.values()].sort(comparePeople)
  const label = (id: PersonId) => personName(indices.persons.get(id)!)
  const related = episode ? episode.partners.map(id => indices.persons.get(id)!) : [person, ...(target && mode === 'existing' ? [indices.persons.get(target)!] : [])]
  const childName = slotEdit ? label(slotEdit.childId) : undefined

  function parentCommand(child: Person, group: ParentUnion | undefined, parents: ParentSlot[], removedBiological: boolean): FamilyCommand {
    const kept = (indices.parentUnionsByChild.get(child.id) ?? []).filter(row => row.id !== group?.id).map(row => row.id)
    const unknownBiological = parents.some(row => row.personId === null && row.kind === 'biological')
    const groups = [...kept, ...(parents.length ? [parents] : [])]
    return { type: 'set-parents', childId: child.id, groups,
      biologicalParentsComplete: child.biologicalParentsComplete && !removedBiological && !unknownBiological }
  }

  function change(remove = false) {
    try {
      let command: FamilyCommand
      let newRelative: Person | undefined
      if (isAddition && mode === 'new') newRelative = newPerson(names.given.trim(), names.family.trim())
      const other = newRelative?.id ?? (mode === 'existing' ? target || null : null)

      if (isPartnership) {
        if (remove && episode) command = { type: 'remove-partnership', id: episode.id }
        else {
          if (!episode && !other) throw new Error('Bitte wähle eine Partnerperson.')
          const dates = { start: parseDateInput(start, 'Beginn'), end: status === 'current' ? null : parseDateInput(end, 'Ende') }
          if (status === 'widowed' && !deceasedId) throw new Error('Bitte wähle die verstorbene Partnerperson.')
          const partnership: Partnership = {
            id: episode?.id ?? `u_${crypto.randomUUID()}`, type: 'partnership', partners: episode?.partners ?? [person.id, other!],
            form, status: status === 'widowed' ? { state: 'widowed', deceasedId: deceasedId as PersonId } : { state: status }, ...dates,
          }
          command = { type: episode ? 'update-partnership' : 'add-partnership', partnership }
        }
      } else if (slotEdit && previous) {
        const child = indices.persons.get(slotEdit.childId)!
        const rows = slotEdit.group.parents.flatMap((row, index) => index !== slotEdit.index ? [row]
          : remove ? [] : [{ ...slot, personId: slotPerson }])
        const removedBiological = previous.personId !== null && previous.kind === 'biological'
          && (remove || slot.kind !== 'biological' || previous.personId !== slotPerson)
        command = parentCommand(child, slotEdit.group, remove && !rows.some(row => row.personId) ? [] : rows, removedBiological)
      } else {
        if (!other && mode !== 'unknown') throw new Error('Bitte wähle eine Person.')
        const child = relation.type === 'child' ? newRelative ?? (other ? indices.persons.get(other) : undefined) : person
        if (!child) throw new Error('Bitte wähle ein Kind.')
        const group = selectableGroups.find(row => row.id === groupId)
        const parentId = relation.type === 'child' ? person.id : other
        if (!parentId && !group) throw new Error('Wähle für den unbekannten Elternteil eine Gruppe mit bekannten Eltern.')
        command = parentCommand(child, group, [...(group?.parents ?? []), { ...slot, personId: parentId }], false)
      }
      if (newRelative && (command.type === 'set-parents' || command.type === 'add-partnership')) {
        command = { type: 'batch', commands: [{ type: 'add-person', person: newRelative }, command] }
      }
      const message = commit(command)
      setError(message)
      if (!message) close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Die Beziehung ist ungültig.')
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    change(removing)
  }

  return <form className="modal-form" onSubmit={submit}>
    <div className="modal-content editor-content">
      <p className="relationship-for">{childName ?? personName(person)}</p>
      {removing ? <p>Diese Beziehung wird gelöst. Die beteiligten Personen bleiben im Stammbaum.</p> : <>
        {isAddition && <>
          <fieldset className="mode-options">
            <legend>Person</legend>
            <label className="check"><input type="radio" name="relation-mode" checked={mode === 'existing'}
              onChange={() => { setMode('existing'); setGroupId('') }} /> Vorhandene Person verknüpfen</label>
            <label className="check"><input type="radio" name="relation-mode" checked={mode === 'new'}
              onChange={() => { setMode('new'); setGroupId(''); setDeceasedId('') }} /> Neu anlegen</label>
            {relation.type === 'parent' && selectableGroups.length > 0 && <label className="check">
              <input type="radio" name="relation-mode" checked={mode === 'unknown'}
                onChange={() => { setMode('unknown'); setGroupId('') }} /> Unbekannter Elternteil</label>}
          </fieldset>
          {mode === 'existing' && <label className="field">Vorhandene Person<select value={target} required
            onChange={event => { setTarget(event.target.value as PersonId | ''); setGroupId(''); setDeceasedId('') }}>
            <option value="">Person wählen</option>
            {candidates.filter(row => row.id !== person.id).map(row => <option key={row.id} value={row.id}>{personName(row)} · {row.id}</option>)}
          </select></label>}
          {mode === 'new' && <div className="form-grid">
            <label className="field">Vorname<input value={names.given} onChange={event => setNames({ ...names, given: event.target.value })} /></label>
            <label className="field">Nachname<input value={names.family} onChange={event => setNames({ ...names, family: event.target.value })} /></label>
          </div>}
          {!isPartnership && selectableGroups.length > 0 && <label className="field">Elterngruppe<select value={groupId}
            onChange={event => setGroupId(event.target.value as UnionId | '')}>
            <option value="">{mode === 'unknown' ? 'Gruppe wählen' : 'Neue Elterngruppe'}</option>
            {selectableGroups.map(group => <option key={group.id} value={group.id}>
              {group.parents.map(row => `${row.personId ? label(row.personId) : 'Unbekannt'} (${kinds[row.kind]})`).join(', ')}
            </option>)}
          </select></label>}
        </>}
        {slotEdit && <label className="field">Elternperson<select value={slotPerson ?? ''}
          onChange={event => setSlotPerson(event.target.value as PersonId || null)}>
          <option value="">Unbekannt</option>
          {candidates.filter(row => row.id !== slotEdit.childId).map(row =>
            <option key={row.id} value={row.id}>{personName(row)} · {row.id}</option>)}
        </select></label>}
        {isPartnership ? <div className="form-grid">
          <label className="field">Form<select value={form} onChange={event => setForm(event.target.value as Partnership['form'])}>
            {Object.entries(forms).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
          <label className="field">Status<select value={status} onChange={event => setStatus(event.target.value as typeof status)}>
            {Object.entries(statuses).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
          {status === 'widowed' && <label className="field">Verstorbene Person<select value={deceasedId}
            onChange={event => setDeceasedId(event.target.value as PersonId | '')}>
            <option value="">Person wählen</option>
            {related.filter(row => row.deceased).map(row => <option key={row.id} value={row.id}>{personName(row)}</option>)}
          </select></label>}
          <label className="field">Beginn<input value={start} placeholder="Datum, Jahr oder ca. Jahr" onChange={event => setStart(event.target.value)} /></label>
          {status !== 'current' && <label className="field">Ende<input value={end} placeholder="Datum, Jahr oder ca. Jahr"
            onChange={event => setEnd(event.target.value)} /></label>}
        </div> : <div className="form-grid">
          <label className="field">Elternschaft<select value={slot.kind} onChange={event => setSlot({ ...slot, kind: event.target.value as ParentKind })}>
            {Object.entries(kinds).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
          <label className="field">Rolle<select value={slot.role} onChange={event => setSlot({ ...slot, role: event.target.value as ParentRole })}>
            {Object.entries(roles).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
        </div>}
      </>}
    </div>
    {error && <p className="form-error error" role="alert">{error}</p>}
    <footer className="modal-actions">
      {!isAddition && !removing && <button type="button" className="danger" onClick={() => { setError(null); setRemoving(true) }}>Beziehung lösen</button>}
      <button type="button" onClick={removing ? () => setRemoving(false) : close}>Abbrechen</button>
      <button type="submit" className={removing ? 'danger' : 'primary'}>{removing ? 'Lösen bestätigen' : 'Übernehmen'}</button>
    </footer>
  </form>
}
