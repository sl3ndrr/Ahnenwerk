import { useEffect, useRef, useState } from 'react'
import { exampleDocuments } from '../domain/demo'
import { personName } from '../domain/model'
import type { FamilyDocument } from '../domain/model'
import { downloadBackup, readBackup } from '../storage/backup'
import { Modal } from './Modal'

export function TransferDialog({ family, examples, readOnly, close, replace }: {
  family: FamilyDocument; examples: boolean; readOnly: boolean
  close: () => void; replace: (candidate: FamilyDocument) => string | null
}) {
  const [preview, setPreview] = useState<FamilyDocument>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = useRef(0)
  useEffect(() => () => { current.current += 1 }, [])
  const focus = preview?.persons.find(person => person.id === preview.focusId)

  async function load(file: File) {
    const request = ++current.current
    setPreview(undefined)
    setBusy(true)
    setError(null)
    try {
      const candidate = await readBackup(file)
      if (current.current === request) setPreview(candidate)
    } catch (cause) {
      if (current.current === request) setError(cause instanceof Error ? cause.message : 'Das Backup konnte nicht gelesen werden.')
    } finally { if (current.current === request) setBusy(false) }
  }

  function confirm() {
    if (!preview) return
    const message = replace(preview)
    if (message) setError(message)
    else close()
  }

  return <Modal title={examples ? 'Beispiele' : 'Import / Export'} close={close}>
    <div className="modal-content editor-content">
      {examples ? <div className="example-list">{exampleDocuments.map(example => <button type="button" key={example.name}
        disabled={readOnly} aria-pressed={preview?.title === example.name}
        onClick={() => { setError(null); setPreview(example.document()) }}>{example.name}</button>)}</div> : <>
        <h3>JSON-Datensicherung</h3>
        <p>Die Sicherung enthält alle Personen, Beziehungen, Fotos und den Fokus.</p>
        <div><button type="button" onClick={() => downloadBackup(family)}>JSON herunterladen</button></div>
        {!readOnly && <label className="field">JSON-Datei prüfen<input type="file" accept=".json,application/json"
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file) }} /></label>}
      </>}
      {busy && <p role="status">Datei wird geprüft …</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {preview && <section className="transfer-preview" aria-label="Vorschau">
        <h3>Vorschau · {preview.title || 'Stammbaum'}</h3>
        <p>{preview.persons.length} {preview.persons.length === 1 ? 'Person' : 'Personen'} · {preview.portraits.length} {preview.portraits.length === 1 ? 'Foto' : 'Fotos'}</p>
        {focus && <p>Fokus · {personName(focus)}</p>}
        <ul>{preview.persons.slice(0, 5).map(person => <li key={person.id}>{personName(person)}</li>)}</ul>
        {family.persons.length > 0 && <p>Die Übernahme ersetzt den aktuellen Stammbaum.</p>}
      </section>}
    </div>
    <footer className="modal-actions">
      {preview ? <button type="button" onClick={() => { setPreview(undefined); setError(null) }}>Vorschau verwerfen</button>
        : <button type="button" onClick={close}>Schließen</button>}
      {preview && <button type="button" className="primary" onClick={confirm}>{examples ? 'Beispiel übernehmen' : 'Backup übernehmen'}</button>}
    </footer>
  </Modal>
}
