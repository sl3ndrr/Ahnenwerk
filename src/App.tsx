import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { newPerson, personName } from './domain/model'
import type { FamilyDocument, Person, PersonId } from './domain/model'
import { useFamily } from './state'
import { initials, PersonList } from './ui/PersonList'

type Names = Pick<Person, 'givenName' | 'familyName'>

function NameFields({ names, onChange, onBlur, autoFocus = false }: {
  names: Names
  onChange: (names: Names) => void
  onBlur?: () => void
  autoFocus?: boolean
}) {
  return (
    <div className="name-fields">
      <label>
        Vorname
        <input name="givenName" value={names.givenName} autoFocus={autoFocus} onBlur={onBlur}
          onChange={event => onChange({ ...names, givenName: event.target.value })} />
      </label>
      <label>
        Nachname
        <input name="familyName" value={names.familyName} onBlur={onBlur}
          onChange={event => onChange({ ...names, familyName: event.target.value })} />
      </label>
    </div>
  )
}

function FocusEditor({ person, onRename, flush, readOnly }: {
  person: Person; onRename: (names: Names) => void; flush: () => void; readOnly: boolean
}) {
  const [names, setNames] = useState<Names>(() => ({ givenName: person.givenName, familyName: person.familyName }))

  return (
    <section className="panel focus-panel" aria-labelledby="focus-heading">
      <h2 id="focus-heading">Fokusperson</h2>
      <div className="focus-identity">
        <span className="avatar avatar-large" aria-hidden="true">{initials(person)}</span>
        <h3>{personName(person)}</h3>
      </div>
      {!readOnly && (
        <form aria-label="Namen bearbeiten" onSubmit={event => { event.preventDefault(); flush() }}>
          <NameFields names={names} onBlur={flush} onChange={next => { setNames(next); onRename(next) }} />
        </form>
      )}
    </section>
  )
}

function AddPerson({ create, cancel }: { create: (person: Person) => void; cancel: () => void }) {
  const [names, setNames] = useState<Names>({ givenName: '', familyName: '' })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    create(newPerson(names.givenName.trim(), names.familyName.trim()))
  }

  return (
    <section className="panel focus-panel" aria-labelledby="create-heading">
      <h2 id="create-heading">Neue Person</h2>
      <form className="create-form" onSubmit={submit} onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
        <NameFields names={names} onChange={setNames} autoFocus />
        <div className="form-actions">
          <button type="button" className="button button-secondary" onClick={cancel}>Abbrechen</button>
          <button type="submit" className="button button-primary">Person speichern</button>
        </div>
      </form>
    </section>
  )
}

function downloadDraft(document: FamilyDocument) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(document)], { type: 'application/json' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = 'ahnenwerk-entwurf.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function App() {
  const { state, execute, flush, retry } = useFamily()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [addedId, setAddedId] = useState<PersonId | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const document = state.draft?.document
  const focus = document?.persons.find(person => person.id === document.focusId)
  const readOnly = state.mode === 'newer'

  useEffect(() => {
    if (addedId && document?.persons.some(person => person.id === addedId)) {
      setAdding(false)
      setQuery('')
      setAddedId(null)
      addButton.current?.focus()
    }
  }, [addedId, document])

  useEffect(() => {
    if (!document || state.status === 'Gespeichert' || readOnly) return
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [document, readOnly, state.status])

  function clear() {
    if (!state.draft?.pristineDemo && !window.confirm('Möchtest du alle Personen und Beziehungen in diesem Stammbaum löschen?')) return
    execute({ type: 'clear' })
    setAdding(false)
    setQuery('')
    addButton.current?.focus()
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <div className="brand"><span className="brand-mark" aria-hidden="true">A</span>Ahnenwerk</div>
          {document && (
            <label className="search-field">
              <span className="search-icon" aria-hidden="true" />
              <span className="sr-only">Personen suchen</span>
              <input type="search" placeholder="Personen suchen" value={query} onChange={event => setQuery(event.target.value)} />
            </label>
          )}
          <div className="storage-status" role="status">
            <span className="status-dot" data-status={state.status} aria-hidden="true" />
            {state.mode === 'loading' ? 'Lädt …' : state.status}
          </div>
        </div>
      </header>
      <main className="workspace">
        {document && (
          <header className="tree-header">
            <div>
              <p className="tree-label">{state.draft?.pristineDemo ? 'Beispielstammbaum' : 'Lokaler Stammbaum'}</p>
              <h1>{document.title}</h1>
            </div>
            {!readOnly && (
              <div className="tree-actions">
                {document.persons.length > 0 && (
                  <button type="button" className="button button-secondary" onClick={clear}>
                    {state.draft?.pristineDemo ? 'Demo leeren' : 'Stammbaum leeren'}
                  </button>
                )}
                <button type="button" className="button button-primary" ref={addButton} onClick={() => setAdding(true)}>
                  <span className="plus" aria-hidden="true">+</span> Person anlegen
                </button>
              </div>
            )}
          </header>
        )}
        {state.storageError && (
          <div className="notice" role="alert">
            <p>{state.storageError}</p>
            <div className="notice-actions">
              {document && <button className="button button-secondary" type="button" onClick={() => downloadDraft(document)}>Entwurf herunterladen</button>}
              {state.mode === 'local' && <button className="button button-secondary" type="button" onClick={retry}>Erneut speichern</button>}
              {state.mode !== 'local' && <button className="button button-secondary" type="button" onClick={() => window.location.reload()}>Neu laden</button>}
            </div>
          </div>
        )}
        {state.commandError && <p className="notice" role="alert">{state.commandError}</p>}
        {document && (
          <div className="family-view">
            <PersonList persons={document.persons} query={query} focusId={document.focusId} readOnly={readOnly}
              onFocus={id => { execute({ type: 'set-focus', id }); setAdding(false) }} />
            {adding && !readOnly ? (
              <AddPerson create={person => { setAddedId(person.id); execute({ type: 'add-person', person }) }}
                cancel={() => { setAdding(false); addButton.current?.focus() }} />
            ) : focus && (
              <FocusEditor key={focus.id} person={focus} readOnly={readOnly} flush={flush}
                onRename={names => execute({ type: 'rename-person', id: focus.id, ...names }, false)} />
            )}
          </div>
        )}
      </main>
    </>
  )
}
