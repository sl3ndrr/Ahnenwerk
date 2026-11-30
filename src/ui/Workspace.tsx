import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { deletionImpact } from '../domain/commands'
import { generations } from '../domain/generations'
import { buildIndices } from '../domain/indices'
import { newPerson, personName } from '../domain/model'
import type { FamilyDocument, Person, PersonId } from '../domain/model'
import { plausibility } from '../domain/plausibility'
import { Graph } from '../graph/Graph'
import type { GraphEdge } from '../graph/projection'
import type { useFamily } from '../state'
import { downloadBackup } from '../storage/backup'
import { Modal } from './Modal'
import { FocusView } from './FocusView'
import { TimelineView } from './TimelineView'
import { useKinship } from './KinshipProof'
import { LineInspector } from './LineInspector'
import { PersonEditor } from './PersonEditor'
import { PersonList } from './PersonList'
import type { ListSort } from './PersonList'
import { Profile } from './Profile'
import type { Relation } from './Profile'
import { RelationEditor, relationTitle } from './RelationEditor'
import { TransferDialog } from './TransferDialog'

const mobileQuery = '(max-width: 960px)'
const themeKey = 'ahnenwerk.ui.theme'
type Theme = 'system' | 'light' | 'dark'
const views = { tree: 'Gesamtbaum', focus: 'Fokus-Ansicht', timeline: 'Zeitstrahl' } as const
type View = keyof typeof views
type Panel =
  | { type: 'editor'; person: Person; existing: boolean; target?: 'birth' | 'death' }
  | { type: 'relation'; person: Person; relation: Relation }
  | { type: 'delete'; person: Person }
  | { type: 'clear' | 'hints' | 'transfer' | 'examples' }

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* Local storage may be unavailable in private mode. */ }
  return 'system'
}

export function Workspace({ state, execute, undo, dismissError, flush, retry, family, pristineDemo }:
  ReturnType<typeof useFamily> & { family: FamilyDocument; pristineDemo: boolean }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [mobile, setMobile] = useState(() => matchMedia(mobileQuery).matches)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ListSort>('generation')
  const [selectedId, setSelectedId] = useState<PersonId | null>(null)
  const [view, setView] = useState<View>('tree')
  const [line, setLine] = useState<GraphEdge | null>(null)
  const [reveal, setReveal] = useState<{ id: PersonId }>()
  const [visible, setVisible] = useState<PersonId[]>([])
  const [treeVersion, setTreeVersion] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const titleVisit = useRef<string | undefined>(undefined)
  const listButton = useRef<HTMLButtonElement>(null)
  const sheetOpener = useRef<HTMLElement | SVGElement | null>(null)
  const indices = useMemo(() => buildIndices(family), [family.persons, family.unions, family.childLinks])
  const generation = useMemo(() => generations(indices), [indices])
  const hints = useMemo(() => plausibility(indices), [indices])
  const warningIds = useMemo(() => new Set(hints.map(hint => hint.personId)), [hints])
  const portraits = useMemo(() => new Map(family.portraits.map(portrait => [portrait.personId, portrait])), [family.portraits])
  const selected = (selectedId && indices.persons.get(selectedId)) || (family.focusId && indices.persons.get(family.focusId)) || undefined
  const focusPerson = family.focusId ? indices.persons.get(family.focusId) : undefined
  const kinshipGraph = useMemo(() => ({
    persons: family.persons, unions: family.unions, childLinks: family.childLinks,
  }), [family.persons, family.unions, family.childLinks])
  const kinship = useKinship(kinshipGraph, family.focusId, selected?.id ?? null, visible)
  const visibleChange = useCallback((ids: PersonId[]) => setVisible(ids), [])
  const readOnly = state.mode === 'newer'

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      if (theme === 'system') localStorage.removeItem(themeKey)
      else localStorage.setItem(themeKey, theme)
    } catch { /* Keep the session preference when storage is unavailable. */ }
  }, [theme])

  useEffect(() => {
    const viewport = matchMedia(mobileQuery)
    function resize() { setMobile(viewport.matches) }
    viewport.addEventListener('change', resize)
    return () => viewport.removeEventListener('change', resize)
  }, [])

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z'
        && !(event.target as Element | null)?.closest('input, textarea, select, [contenteditable], dialog')) {
        if (!state.undo.length || readOnly) return
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [undo, state.undo.length, readOnly])

  function openSheet() {
    if (!sheet) {
      const opener = drawer ? listButton.current : document.activeElement
      if (opener instanceof HTMLElement || opener instanceof SVGElement) sheetOpener.current = opener
    }
    setDrawer(false)
    setSheet(true)
  }

  function select(id: PersonId) {
    setLine(null)
    setSelectedId(id)
    openSheet()
  }

  function showInTree(id: PersonId) {
    setView('tree')
    setSheet(false)
    setReveal({ id })
  }

  function closePanel() {
    dismissError()
    setPanel(null)
  }

  function show(panel: Panel) {
    dismissError()
    setPanel(panel)
  }

  function clear() {
    if (execute({ type: 'clear' })) return
    setSelectedId(null)
    setQuery('')
    setSheet(false)
    setLine(null)
    setView('tree')
    setTreeVersion(value => value + 1)
    closePanel()
  }

  function replace(document: FamilyDocument) {
    const message = execute({ type: 'replace-tree', document })
    if (!message) {
      setSelectedId(null)
      setQuery('')
      setSheet(false)
      setLine(null)
      setView('tree')
      setTreeVersion(value => value + 1)
    }
    return message
  }

  const list = <PersonList persons={family.persons} portraits={portraits} generation={generation} focusId={family.focusId}
    selected={selected?.id ?? null} query={query} setQuery={setQuery} sort={sort} setSort={setSort} select={select} />
  const profile = selected && <Profile key={selected.id} person={selected} portrait={portraits.get(selected.id)} focusId={family.focusId}
    readOnly={readOnly} indices={indices} hints={hints.filter(hint => hint.personId === selected.id)} kinship={kinship} select={select}
    focus={() => execute({ type: 'set-focus', id: selected.id })}
    showInTree={() => showInTree(selected.id)}
    edit={target => show({ type: 'editor', person: selected, existing: true, target })}
    relation={relation => show({ type: 'relation', person: selected, relation })}
    remove={() => show({ type: 'delete', person: selected })}
    setComplete={biologicalParentsComplete => execute({
      type: 'set-parents', childId: selected.id, biologicalParentsComplete,
      groups: (indices.parentUnionsByChild.get(selected.id) ?? []).map(group => group.id),
    })} />
  const lineProfile = line && <LineInspector edge={line} indices={indices} readOnly={readOnly} close={() => setLine(null)}
    showClose={!mobile} select={select} edit={(id, relation) => show({ type: 'relation', person: indices.persons.get(id)!, relation })} />

  const impact = panel?.type === 'delete' ? deletionImpact(family, panel.person.id) : null
  const impactedIds = impact && panel?.type === 'delete'
    ? [...new Set([...impact.parents.map(edge => edge.personId), ...impact.children.map(edge => edge.childId),
      ...impact.partnerships.flatMap(episode => episode.partners).filter(id => id !== panel.person.id)])] : []

  return <div className="app">
    <header className="site-header">
      <div className="brand"><h1>Ahnenwerk</h1>
        <label><span className="sr-only">Baumname</span><input className="tree-title" value={family.title} disabled={readOnly}
          placeholder="Baumname" onFocus={() => { titleVisit.current = crypto.randomUUID() }} onBlur={flush}
          onChange={event => execute({ type: 'set-title', title: event.target.value }, false, titleVisit.current)} /></label>
      </div>
      <nav className="view-switch" aria-label="Ansichten">
        {(Object.keys(views) as View[]).map(id => <button key={id} type="button" aria-pressed={view === id}
          onClick={() => { setView(id); setLine(null) }}>{views[id]}</button>)}
      </nav>
      <div className="header-actions">
        {mobile && <button type="button" ref={listButton} onClick={() => { setSheet(false); setDrawer(true) }}>Liste</button>}
        <button type="button" disabled={readOnly || !state.undo.length} onClick={undo} title="Strg/Cmd + Z">↶ Rückgängig</button>
        <button type="button" className={hints.length ? 'plausibility warning' : 'plausibility'}
          onClick={() => show({ type: 'hints' })}>Plausibilität <span>{hints.length}</span></button>
        <button type="button" disabled={readOnly} onClick={() => show({ type: 'examples' })}>Beispiele</button>
        {family.persons.length > 0 && !readOnly && <button type="button"
          onClick={() => pristineDemo ? clear() : show({ type: 'clear' })}>{pristineDemo ? 'Demo leeren' : 'Stammbaum leeren'}</button>}
        <label className="theme"><span className="sr-only">Farbschema</span>
          <select value={theme} onChange={event => setTheme(event.target.value as Theme)}>
            <option value="system">Automatisch</option><option value="light">Hell</option><option value="dark">Dunkel</option>
          </select></label>
        <button type="button" onClick={() => show({ type: 'transfer' })}>Import / Export</button>
      </div>
    </header>
    {state.storageError && <div className="storage-notice" role="alert"><p>{state.storageError}</p>
      <button type="button" onClick={() => downloadBackup(family, 'ahnenwerk-entwurf.json')}>Entwurf herunterladen</button>
      {state.mode === 'local' ? <button type="button" onClick={retry}>Erneut speichern</button>
        : <button type="button" onClick={() => window.location.reload()}>Neu laden</button>}
    </div>}
    {state.commandError && !panel && <p className="storage-notice error" role="alert">{state.commandError}</p>}
    <main className="workspace">
      {!mobile && <aside className="directory">{list}</aside>}
      <div className="work-area">
        <Graph key={treeVersion} family={family} indices={indices} selected={selected?.id ?? null} warnings={warningIds}
          onSelect={select} mobile={mobile} visible={view === 'tree'} reveal={reveal} kinship={kinship}
          activeLine={line?.id} onLine={edge => { setLine(edge); openSheet() }} onVisible={visibleChange}
          onAdd={() => show({ type: 'editor', existing: false, person: newPerson('', '') })}
          onRelation={(id, type) => show({ type: 'relation', person: indices.persons.get(id)!, relation: { type } })} readOnly={readOnly} />
        {view === 'focus' && <FocusView indices={indices} portraits={portraits} focus={focusPerson} selected={selected?.id ?? null} select={select} />}
        {view === 'timeline' && <TimelineView persons={family.persons} portraits={portraits} generation={generation}
          selected={selected?.id ?? null} select={select} />}
      </div>
      {!mobile && <aside className="inspector" aria-label="Inspektor">
        {lineProfile || profile || <p className="panel-message">Wähle eine Person für den Steckbrief.</p>}
      </aside>}
    </main>
    <footer className="status-bar"><span className="storage-status" role="status" data-status={state.status}>{state.status}</span>
      {family.focusId && <span className="ellipsis">Fokus · {personName(indices.persons.get(family.focusId)!)}</span>}
    </footer>
    {mobile && drawer && <Modal title="Personen" className="drawer" returnFocus={listButton.current} close={() => setDrawer(false)}>{list}</Modal>}
    {mobile && sheet && (selected || line) && <Modal title={line ? 'Linieninspektor' : 'Steckbrief'} className="sheet"
      returnFocus={sheetOpener.current} close={() => { setSheet(false); setLine(null) }}>
      <div className="modal-content sheet-content">{lineProfile || profile}</div>
    </Modal>}
    {panel?.type === 'editor' && <Modal title={panel.existing ? 'Person bearbeiten' : 'Neue Person'} className="form-dialog" close={closePanel}>
      <PersonEditor key={panel.person.id} {...panel} portrait={portraits.get(panel.person.id)} commit={execute} flush={flush}
        close={closePanel} done={id => { select(id); closePanel() }} />
    </Modal>}
    {panel?.type === 'relation' && <Modal title={relationTitle(panel.relation)} className="form-dialog" close={closePanel}>
      <RelationEditor person={panel.person} relation={panel.relation} indices={indices} commit={execute} close={closePanel} />
    </Modal>}
    {(panel?.type === 'transfer' || panel?.type === 'examples') && <TransferDialog family={family}
      examples={panel.type === 'examples'} readOnly={readOnly} close={closePanel} replace={replace} />}
    {panel?.type === 'hints' && <Modal title="Plausibilität" close={closePanel}>
      <div className="modal-content editor-content">{hints.length ? <ul className="hint-list">{hints.map(hint => {
        const person = indices.persons.get(hint.personId)!
        return <li key={`${hint.personId}:${hint.message}`}><button type="button" className="hint-link" disabled={readOnly} onClick={() => {
          select(person.id)
          show({ type: 'editor', person, existing: true, target: hint.field })
        }}>{hint.message}</button></li>
      })}</ul> : <p>Keine Plausibilitätshinweise.</p>}</div>
    </Modal>}
    {panel?.type === 'clear' && <Modal title="Stammbaum leeren" close={closePanel}>
      <div className="modal-content editor-content"><p>Alle Personen, Beziehungen und Fotos in diesem Stammbaum werden gelöscht.</p></div>
      <footer className="modal-actions"><button type="button" onClick={closePanel}>Abbrechen</button>
        <button type="button" className="danger" onClick={clear}>Stammbaum endgültig leeren</button></footer>
    </Modal>}
    {panel?.type === 'delete' && impact && <Modal title="Person löschen" close={closePanel}>
      <div className="modal-content editor-content">
        <p>{personName(panel.person)} und alle Verknüpfungen dieser Person werden gelöscht.</p>
        {impactedIds.length > 0 && <><p>Betroffene Verwandte</p><ul>{impactedIds.map(id =>
          <li key={id}>{personName(indices.persons.get(id)!)}</li>)}</ul></>}
        <p>{impact.parents.length} Elternbeziehungen · {impact.children.length} Kindbeziehungen · {impact.partnerships.length} Partnerschaften
          {impact.portrait && ' · 1 Foto'}</p>
        {state.commandError && <p className="error" role="alert">{state.commandError}</p>}
      </div>
      <footer className="modal-actions">
        <button type="button" onClick={closePanel}>Abbrechen</button>
        <button type="button" className="danger" onClick={() => {
          if (!execute({ type: 'delete-person', id: panel.person.id })) { setSheet(false); closePanel() }
        }}>Person endgültig löschen</button>
      </footer>
    </Modal>}
  </div>
}
