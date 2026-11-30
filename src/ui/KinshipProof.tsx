import { useEffect, useRef, useState } from 'react'
import { createKinship, stepLabel } from '../domain/kinship'
import type { Relationship } from '../domain/kinship'
import { personName } from '../domain/model'
import type { FamilyDocument, Person, PersonId } from '../domain/model'
import { dateText, forms, kinds, statuses } from '../domain/presentation'
import type { KinshipRequest, KinshipResponse } from '../graph/kinship.worker'

type Source = Extract<KinshipRequest, { type: 'graph' }>['document']
const pageSize = 24

export function useKinship(graph: Source, focus: FamilyDocument['focusId'], target: PersonId | null, visible: PersonId[]) {
  const worker = useRef<Worker | null>(null)
  const revision = useRef(0)
  const [answer, setAnswer] = useState<(KinshipResponse & { graph: Source }) | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    try {
      const instance = new Worker(new URL('../graph/kinship.worker.ts', import.meta.url), { type: 'module' })
      worker.current = instance
      instance.onerror = () => setFailed(true)
      return () => { instance.terminate(); worker.current = null }
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    const message: KinshipRequest = { type: 'graph', revision: ++revision.current, document: graph }
    worker.current?.postMessage(message)
  }, [graph])

  useEffect(() => {
    const instance = worker.current
    if (!instance || !target || !focus || failed) return
    const version = revision.current
    const onResult = ({ data }: MessageEvent<KinshipResponse>) => {
      if (data.revision === version && data.focus === focus && data.target === target) setAnswer({ ...data, graph })
    }
    instance.addEventListener('message', onResult)
    const message: KinshipRequest = { type: 'targets', revision: version, focus, targets: [target] }
    instance.postMessage(message)
    return () => instance.removeEventListener('message', onResult)
  }, [graph, focus, target, failed])

  useEffect(() => {
    if (!worker.current || !focus || failed) return
    const version = revision.current
    const timer = window.setTimeout(() => {
      const message: KinshipRequest = { type: 'targets', revision: version, focus,
        targets: visible.filter(id => id !== target).slice(0, pageSize) }
      if (message.targets.length) worker.current?.postMessage(message)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [graph, focus, target, visible, failed])

  if (!focus || !target) return undefined
  if (failed) return createKinship(graph, focus)(target)
  return answer?.graph === graph && answer.focus === focus && answer.target === target ? answer.result : undefined
}

export function KinshipProof({ relationship, persons, select }: {
  relationship: Relationship; persons: ReadonlyMap<PersonId, Person>; select: (id: PersonId) => void
}) {
  return <>
    {relationship.detail && <p className="muted">{relationship.detail}</p>}
    {relationship.steps.length > 0 && <ol className="kinship-path" aria-label="Belegter Weg">
      <li>Ich · {personName(persons.get(relationship.steps[0].from)!)}</li>
      {relationship.steps.map((step, index) => {
        const person = persons.get(step.to)!
        const episode = step.direction === 'pair' ? step.episode : null
        const evidence = episode ? [forms[episode.form], statuses[episode.status.state], dateText(episode.start), dateText(episode.end)].filter(Boolean).join(' · ')
          : step.direction === 'pair' ? '' : kinds[step.edge.kind]
        return <li key={index}><button className="text-button" type="button" onClick={() => select(step.to)}>{personName(person)}</button>
          <small>{stepLabel(step, person)} · {evidence}</small></li>
      })}
    </ol>}
  </>
}
