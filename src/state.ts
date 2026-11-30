import { useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import { applyCommand } from './domain/commands'
import type { FamilyCommand } from './domain/commands'
import { emptyDocument } from './domain/model'
import type { FamilyDocument } from './domain/model'
import { RevisionConflict, loadFamily, openFamilyDb, saveFamily } from './storage/db'
import type { FamilyDb, FamilyDraft, SavedFamily } from './storage/db'

type StorageMode = 'loading' | 'local' | 'memory' | 'conflict' | 'newer'
type SaveStatus = 'Speichert' | 'Gespeichert' | 'Ungespeichert'

interface State {
  draft: FamilyDraft | null
  mode: StorageMode
  status: SaveStatus
  commandError: string | null
  storageError: string | null
  immediate: boolean
  undo: FamilyDocument[]
  group: string | undefined
}

type Action =
  | { type: 'loaded'; saved: SavedFamily }
  | { type: 'command'; document: FamilyDocument; commandType: FamilyCommand['type']; immediate: boolean; group?: string }
  | { type: 'command-error'; message: string }
  | { type: 'undo' }
  | { type: 'dismiss-error' }
  | { type: 'saved'; document: FamilyDocument }
  | { type: 'failed'; conflict: boolean }
  | { type: 'unavailable' }
  | { type: 'newer' }
  | { type: 'retry' }

const initialState: State = {
  draft: null, mode: 'loading', status: 'Speichert', commandError: null, storageError: null, immediate: false,
  undo: [], group: undefined,
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loaded':
      return { ...initialState, draft: action.saved, mode: 'local', status: 'Gespeichert' }
    case 'newer':
      return { ...state, mode: 'newer', status: 'Ungespeichert', undo: [], group: undefined, storageError: 'Der lokale Speicher benötigt eine neuere Version von Ahnenwerk. Aktualisiere die App und lade sie neu.' }
    case 'unavailable':
      return {
        ...state, mode: 'memory', status: 'Ungespeichert',
        draft: state.draft ?? { document: emptyDocument(), pristineDemo: false },
        storageError: 'Der lokale Speicher konnte nicht gelesen werden. Änderungen bleiben in diesem Tab.',
      }
    case 'failed':
      return {
        ...state, mode: action.conflict ? 'conflict' : state.mode, status: 'Ungespeichert',
        undo: action.conflict ? [] : state.undo, group: undefined,
        storageError: action.conflict
          ? 'Ein anderer Tab hat den gespeicherten Stammbaum geändert. Sichere bei Bedarf deinen Entwurf und lade die Seite neu.'
          : 'Der lokale Speicher konnte die Änderung nicht sichern. Erneut versuchen oder den Entwurf herunterladen.',
      }
    case 'retry':
      return { ...state, status: 'Speichert', storageError: null }
    case 'saved':
      return state.mode === 'local' && state.draft?.document === action.document
        ? { ...state, status: 'Gespeichert', storageError: null }
        : state
    case 'dismiss-error':
      return { ...state, commandError: null }
    case 'command-error':
      return { ...state, commandError: action.message }
    case 'undo': {
      const document = state.undo.at(-1)
      if (!state.draft || !document || state.mode === 'newer') return state
      return {
        ...state, undo: state.undo.slice(0, -1), group: undefined, commandError: null,
        draft: { document, pristineDemo: false }, immediate: true,
        status: state.mode === 'local' ? 'Speichert' : 'Ungespeichert',
      }
    }
    case 'command': {
      if (!state.draft || state.mode === 'newer') return state
      const { document, commandType, group } = action
      if (document === state.draft.document) return state.commandError ? { ...state, commandError: null } : state
      const reset = state.mode === 'conflict' || commandType === 'replace-tree' || commandType === 'clear'
      const undo = reset ? [] : group && group === state.group ? state.undo : [...state.undo.slice(-14), state.draft.document]
      return {
        ...state, commandError: null, undo, group: reset ? undefined : group,
        draft: { document, pristineDemo: state.draft.pristineDemo && commandType === 'set-focus' },
        status: state.mode === 'local' ? 'Speichert' : 'Ungespeichert', immediate: action.immediate,
      }
    }
  }
}

function autosave(db: FamilyDb, initial: SavedFamily, report: (action: Action) => void) {
  let committed = initial
  let pending: FamilyDraft | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let writing = false
  let stopped = false

  function cancelTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  async function flush(): Promise<void> {
    cancelTimer()
    if (stopped || writing || !pending) return

    const draft = pending
    pending = undefined
    writing = true
    let written = false
    try {
      committed = await saveFamily(db, committed, draft)
      written = true
      if (!stopped) report({ type: 'saved', document: draft.document })
    } catch (error) {
      pending ??= draft
      const conflict = error instanceof RevisionConflict
      if (!stopped) report({ type: 'failed', conflict })
      if (conflict) stop()
    } finally {
      writing = false
      if (!stopped && pending && timer === undefined && (written || pending !== draft)) void flush()
    }
  }

  function schedule(draft: FamilyDraft, immediate: boolean) {
    if (stopped || (!writing && !pending && draft.document === committed.document)) return
    pending = draft
    cancelTimer()
    if (immediate) void flush()
    else timer = setTimeout(() => void flush(), 350)
  }

  function stop() {
    stopped = true
    cancelTimer()
  }

  return { schedule, flush, stop }
}

export function useFamily() {
  const [state, dispatch] = useReducer(reducer, initialState)
  const queue = useRef<ReturnType<typeof autosave> | null>(null)
  const working = useRef<FamilyDocument | undefined>(undefined)

  useEffect(() => {
    let active = true
    let db: FamilyDb | undefined
    let versionChanged = false

    async function start() {
      try {
        db = await openFamilyDb(() => {
          versionChanged = true
          queue.current?.stop()
          if (active) dispatch({ type: 'newer' })
        })
        if (!active) return db.close()
        const saved = await loadFamily(db)
        if (!active || versionChanged) return
        queue.current = autosave(db, saved, dispatch)
        dispatch({ type: 'loaded', saved })
      } catch (error) {
        db?.close()
        if (active && !versionChanged) {
          dispatch({ type: error instanceof DOMException && error.name === 'VersionError' ? 'newer' : 'unavailable' })
        }
      }
    }

    void start()
    return () => {
      active = false
      queue.current?.stop()
      queue.current = null
      db?.close()
    }
  }, [])

  useLayoutEffect(() => {
    working.current = state.draft?.document
    if (state.mode === 'local' && state.draft) queue.current?.schedule(state.draft, state.immediate)
  }, [state.draft, state.immediate, state.mode])

  function execute(command: FamilyCommand, immediate = true, group?: string): string | null {
    if (!working.current || state.mode === 'newer') return 'Der Stammbaum kann derzeit nicht bearbeitet werden.'
    try {
      const document = applyCommand(working.current, command)
      working.current = document
      dispatch({ type: 'command', document, commandType: command.type, immediate, group })
      if (immediate) void queue.current?.flush()
      return null
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Änderung ist ungültig.'
      dispatch({ type: 'command-error', message })
      return message
    }
  }

  function flush() {
    void queue.current?.flush()
  }

  function retry() {
    dispatch({ type: 'retry' })
    flush()
  }

  return { state, execute, flush, retry, undo: () => dispatch({ type: 'undo' }), dismissError: () => dispatch({ type: 'dismiss-error' }) }
}
