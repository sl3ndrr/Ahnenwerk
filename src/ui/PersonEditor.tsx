import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { FamilyCommand } from '../domain/commands'
import type { Gender, Person, PersonId, Portrait } from '../domain/model'
import { dateInput, genders } from '../domain/presentation'
import { preparePortrait } from '../storage/photo'
import { Avatar } from './Avatar'
import { parseDateInput } from './dateField'

const Markdown = lazy(() => import('./Markdown'))
export type Commit = (command: FamilyCommand, immediate?: boolean, group?: string) => string | null

function MarkdownField({ label, name, value, onChange }: {
  label: string; name: string; value: string; onChange: (value: string) => void
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(false)
  const selection = useRef<[number, number] | null>(null)
  useLayoutEffect(() => {
    if (selection.current && area.current) {
      area.current.setSelectionRange(...selection.current)
      selection.current = null
    }
  }, [value])

  function format(prefix: string, suffix = '') {
    const textarea = area.current!
    const { selectionStart: start, selectionEnd: end } = textarea
    const text = value.slice(start, end) || 'Text'
    textarea.focus()
    selection.current = [start + prefix.length, start + prefix.length + text.length]
    onChange(value.slice(0, start) + prefix + text + suffix + value.slice(end))
  }

  return <section className="markdown-field">
    <label className="field" htmlFor={name}>{label}</label>
    <div className="format-tools">
      <button type="button" aria-label={`${label} fett formatieren`} onClick={() => format('**', '**')} disabled={preview}><b>Fett</b></button>
      <button type="button" aria-label={`${label} kursiv formatieren`} onClick={() => format('*', '*')} disabled={preview}><em>Kursiv</em></button>
      <button type="button" aria-label={`${label} als Liste formatieren`} onClick={() => format('\n- ')} disabled={preview}>Liste</button>
      <button type="button" aria-label={`${label} Vorschau`} aria-pressed={preview} onClick={() => setPreview(value => !value)}>Vorschau</button>
    </div>
    {preview ? <div className="format-preview"><Suspense fallback="Vorschau lädt …"><Markdown text={value || 'Noch kein Text.'} /></Suspense></div>
      : <textarea ref={area} id={name} name={name} rows={4} value={value} onChange={event => onChange(event.target.value)} />}
  </section>
}

export function PersonEditor({ person, existing, portrait, target, commit, flush, close, done }: {
  person: Person; existing: boolean; portrait?: Portrait; target?: 'birth' | 'death'
  commit: Commit; flush: () => void; close: () => void; done: (id: PersonId) => void
}) {
  const [draft, setDraft] = useState(person)
  const [dates, setDates] = useState({ birth: dateInput(person.birth.date), death: dateInput(person.death.date) })
  const [image, setImage] = useState(portrait)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const visit = useRef<string | undefined>(undefined)
  const live = useRef(true)
  useLayoutEffect(() => () => { live.current = false }, [])

  function persist(next: Person, rawDates: typeof dates, immediate: boolean): boolean {
    try {
      const birth = parseDateInput(rawDates.birth, 'Geburtsdatum')
      const death = parseDateInput(rawDates.death, 'Sterbedatum')
      const candidate = {
        ...next, birth: { ...next.birth, date: birth }, death: { ...next.death, date: death },
        deceased: next.deceased || !!death || !!next.death.place.trim(),
        extra: next.extra.filter(field => field.key.trim()).map(field => ({ ...field, key: field.key.trim() })),
      }
      const command: FamilyCommand = existing ? { type: 'update-person', person: candidate }
        : image ? { type: 'batch', commands: [{ type: 'add-person', person: candidate }, { type: 'set-portrait', id: person.id, portrait: image }] }
          : { type: 'add-person', person: candidate }
      const message = commit(command, immediate, immediate ? undefined : visit.current)
      setError(message)
      return !message
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Die Angaben sind ungültig.')
      return false
    }
  }

  function update(next: Person, rawDates = dates, immediate = false) {
    setDraft(next)
    setDates(rawDates)
    if (existing) persist(next, rawDates, immediate)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy && persist(draft, dates, true)) {
      flush()
      done(person.id)
    }
  }

  function setPortrait(next: Portrait | undefined) {
    if (existing) {
      const message = commit({ type: 'set-portrait', id: person.id, portrait: next ?? null })
      setPhotoError(message)
      if (message) return
    }
    setImage(next)
  }

  async function loadPhoto(file: File) {
    setBusy(true)
    setPhotoError(null)
    try {
      const photo = await preparePortrait(file, person.id)
      if (live.current) setPortrait(photo)
    } catch (cause) {
      if (live.current) setPhotoError(cause instanceof Error ? cause.message : 'Das Bild konnte nicht verarbeitet werden.')
    } finally { if (live.current) setBusy(false) }
  }

  return <form className="modal-form" onSubmit={submit} onFocusCapture={event => {
    if (event.target.matches('input, textarea, select')) visit.current = crypto.randomUUID()
  }} onBlurCapture={existing ? flush : undefined}>
    <div className="modal-content editor-content">
      <div className="form-grid">
        <label className="field">Vorname<input data-autofocus={!target ? '' : undefined} name="givenName" value={draft.givenName}
          onChange={event => update({ ...draft, givenName: event.target.value })} /></label>
        <label className="field">Nachname<input name="familyName" value={draft.familyName}
          onChange={event => update({ ...draft, familyName: event.target.value })} /></label>
        <label className="field">Geburtsname<input name="birthName" value={draft.birthName}
          onChange={event => update({ ...draft, birthName: event.target.value })} /></label>
        <label className="field">Geschlecht<select name="gender" value={draft.gender}
          onChange={event => update({ ...draft, gender: event.target.value as Gender }, dates, true)}>
          {Object.entries(genders).map(([value, text]) => <option value={value} key={value}>{text}</option>)}
        </select></label>
        <label className="field">Geburtsdatum<input data-autofocus={target === 'birth' ? '' : undefined} name="birth" placeholder="TT.MM.JJJJ, Jahr oder ca. Jahr"
          value={dates.birth} onChange={event => update(draft, { ...dates, birth: event.target.value })} /></label>
        <label className="field">Geburtsort<input name="birthPlace" value={draft.birth.place}
          onChange={event => update({ ...draft, birth: { ...draft.birth, place: event.target.value } })} /></label>
        <label className="field">Sterbedatum<input data-autofocus={target === 'death' ? '' : undefined} name="death" placeholder="TT.MM.JJJJ, Jahr oder ca. Jahr"
          value={dates.death} onChange={event => update(draft, { ...dates, death: event.target.value })} /></label>
        <label className="field">Sterbeort<input name="deathPlace" value={draft.death.place}
          onChange={event => update({ ...draft, death: { ...draft.death, place: event.target.value } })} /></label>
        <label className="check"><input name="deceased" type="checkbox" checked={draft.deceased || !!dates.death.trim() || !!draft.death.place.trim()}
          disabled={!!dates.death.trim() || !!draft.death.place.trim()}
          onChange={event => update({ ...draft, deceased: event.target.checked }, dates, true)} /> Verstorben</label>
        <label className="field">Beruf<input name="occupation" value={draft.occupation}
          onChange={event => update({ ...draft, occupation: event.target.value })} /></label>
      </div>
      <section className="photo-editor">
        <Avatar person={draft} portrait={image} large />
        <label className="field">Profilfoto<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void loadPhoto(file) }} /></label>
        {image && <button type="button" disabled={busy} onClick={() => setPortrait(undefined)}>Foto entfernen</button>}
        {busy && <span role="status">Foto wird verarbeitet …</span>}
        {photoError && <p className="error" role="alert">{photoError}</p>}
      </section>
      <MarkdownField label="Biografie" name="biography" value={draft.biographyMd} onChange={biographyMd => update({ ...draft, biographyMd })} />
      <MarkdownField label="Notizen" name="notes" value={draft.notesMd} onChange={notesMd => update({ ...draft, notesMd })} />
      <fieldset className="extra-fields">
        <legend>Zusatzfelder</legend>
        {draft.extra.map((field, index) => <div className="extra-row" key={index}>
          <label className="field">Feldname<input value={field.key} onChange={event => update({ ...draft,
            extra: draft.extra.map((row, i) => i === index ? { ...row, key: event.target.value } : row),
          })} /></label>
          <label className="field">Wert<input value={field.value} onChange={event => update({ ...draft,
            extra: draft.extra.map((row, i) => i === index ? { ...row, value: event.target.value } : row),
          })} /></label>
          <button type="button" className="icon" aria-label={`Zusatzfeld ${index + 1} entfernen`}
            onClick={() => update({ ...draft, extra: draft.extra.filter((_, i) => i !== index) }, dates, true)}>×</button>
        </div>)}
        <button type="button" onClick={() => setDraft({ ...draft, extra: [...draft.extra, { key: '', value: '' }] })}>+ Zusatzfeld</button>
      </fieldset>
    </div>
    {error && <p className="form-error error" role="alert">{error}</p>}
    <footer className="modal-actions">
      <button type="button" onClick={close}>{existing ? 'Schließen' : 'Abbrechen'}</button>
      <button type="submit" className="primary" disabled={busy}>Übernehmen</button>
    </footer>
  </form>
}
