import { useEffect } from 'react'
import { useFamily } from './state'
import { Workspace } from './ui/Workspace'

export function App() {
  const family = useFamily()
  const { state } = family

  useEffect(() => {
    if (!state.draft || state.status === 'Gespeichert' || state.mode === 'newer') return
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [state.draft, state.status, state.mode])

  if (!state.draft) return <main className="startup"><h1>Ahnenwerk</h1>
    {state.storageError ? <><p role="alert">{state.storageError}</p>
      <button type="button" onClick={() => window.location.reload()}>Neu laden</button></> : <p role="status">Lädt …</p>}
  </main>

  return <Workspace {...family} family={state.draft.document} pristineDemo={state.draft.pristineDemo} />
}
