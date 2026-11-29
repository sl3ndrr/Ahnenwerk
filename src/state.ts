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
}

type Action =
  | { type: 'loaded'; saved: SavedFamily }
  | { type: 'command'; command: FamilyCommand; immediate: boolean }
  | { type: 'saved'; document: FamilyDocument }
  | { type: 'failed'; conflict: boolean }
  | { type: 'unavailable' }
  | { type: 'newer' }
  | { type: 'retry' }

const initialState: State = {
  draft: null, mode: 'loading', status: 'Speichert', commandError: null, storageError: null, immediate: false,
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loaded':
      return { ...initialState, draft: action.saved, mode: 'local', status: 'Gespeichert' }
    case 'newer':
      return { ...state, mode: 'newer', status: 'Ungespeichert', storageError: 'Der lokale Speicher benötigt eine neuere Version von Ahnenwerk. Aktualisiere die App und lade sie neu.' }
    case 'unavailable':
      return {
        ...state, mode: 'memory', status: 'Ungespeichert',
        draft: state.draft ?? { document: emptyDocument(), pristineDemo: false },
        storageError: 'Der lokale Speicher konnte nicht gelesen werden. Änderungen bleiben in diesem Tab.',
      }
    case 'failed':
      return {
        ...state, mode: action.conflict ? 'conflict' : state.mode, status: 'Ungespeichert',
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
    case 'command': {
      if (!state.draft || state.mode === 'newer') return state
      try {
        const document = applyCommand(state.draft.document, action.command)
        if (document === state.draft.document) return state.commandError ? { ...state, commandError: null } : state
        return {
          ...state, commandError: null,
          draft: { document, pristineDemo: state.draft.pristineDemo && action.command.type === 'set-focus' },
          status: state.mode === 'local' ? 'Speichert' : 'Ungespeichert', immediate: action.immediate,
        }
      } catch (error) {
        return { ...state, commandError: error instanceof Error ? error.message : 'Änderung ist ungültig.' }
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
    if (state.mode === 'local' && state.draft) queue.current?.schedule(state.draft, state.immediate)
  }, [state.draft, state.immediate, state.mode])

  function execute(command: FamilyCommand, immediate = true) {
    dispatch({ type: 'command', command, immediate })
  }

  function flush() {
    void queue.current?.flush()
  }

  function retry() {
    dispatch({ type: 'retry' })
    flush()
  }

  return { state, execute, flush, retry }
}
