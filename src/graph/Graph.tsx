import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointer } from 'react'
import { personName } from '../domain/model'
import type { FamilyDocument, Person, PersonId, Portrait } from '../domain/model'
import { forms, initials, lifeYears, statuses } from '../domain/presentation'
import { portraitUrl } from '../storage/photo'
import { createLayout } from './layout'
import { project } from './projection'
import type { Projection } from './projection'
import type { Scene, SceneNode } from './scene'

interface Camera { x: number; y: number; scale: number }
const limitZoom = (scale: number) => Math.min(4, Math.max(0.15, scale))

function PersonCard({ node, person, portrait, active, focused, warned, select }: {
  node: SceneNode; person: Person; portrait?: Portrait; active: boolean; focused: boolean; warned: boolean
  select: () => void
}) {
  const clip = useId()
  const name = personName(person)
  return <g className="graph-card" data-gender={person.gender} data-selected={active}
    data-person-id={person.id} role="button" tabIndex={0} aria-label={name} aria-pressed={active}
    transform={`translate(${node.x} ${node.y})`} onClick={select}
    onKeyDown={event => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      select()
    }}>
    <rect className="card-halo" x="-4" y="-4" width="204" height="92" rx="15" />
    <rect className="card-body" width="196" height="84" rx="12" />
    <rect className="card-stripe" x="0" y="9" width="4" height="66" rx="2" />
    <circle className="card-avatar" cx="34" cy="42" r="19" />
    {portrait ? <>
      <clipPath id={clip}><circle cx="34" cy="42" r="19" /></clipPath>
      <image href={portraitUrl(portrait)} x="15" y="23" width="38" height="38" clipPath={`url(#${clip})`} />
    </> : <text className="card-initials" x="34" y="47" textAnchor="middle">{initials(person)}</text>}
    <foreignObject x="63" y={person.birth.place ? 18 : 25} width="123" height="54" pointerEvents="none">
      <div className="card-name ellipsis">{name}</div>
      <div className="card-life ellipsis">{lifeYears(person)}</div>
      {person.birth.place && <div className="card-place ellipsis">{person.birth.place}</div>}
    </foreignObject>
    {focused && <g className="card-focus"><rect x="160" y="-9" width="30" height="17" rx="8" /><text x="175" y="3" textAnchor="middle">Ich</text></g>}
    {person.notesMd.trim() && <g aria-label="Notiz vorhanden"><title>Notiz vorhanden</title><text className="card-indicator" x="175" y="73">▤</text></g>}
    {warned && <g aria-label="Plausibilitätshinweis"><title>Plausibilitätshinweis</title><text className="card-indicator" x="181" y="54">!</text></g>}
  </g>
}

export function Graph({ family, selected, warnings, onSelect, onAdd, readOnly, mobile }: {
  family: FamilyDocument; selected: PersonId | null; warnings: ReadonlySet<PersonId>
  onSelect: (id: PersonId) => void; onAdd: () => void; readOnly: boolean; mobile: boolean
}) {
  const [scene, setScene] = useState<Scene>()
  const [failure, setFailure] = useState(false)
  const [arrangement, setArrangement] = useState(0)
  const [scale, setScale] = useState(1)
  const svg = useRef<SVGSVGElement>(null)
  const world = useRef<SVGGElement>(null)
  const camera = useRef<Camera>({ x: 0, y: 0, scale: 1 })
  const frame = useRef(0)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const worker = useRef<ReturnType<typeof createLayout> | undefined>(undefined)
  const signature = useMemo(() => JSON.stringify(project(family)), [family.persons, family.unions, family.childLinks])
  const persons = useMemo(() => new Map(family.persons.map(person => [person.id, person])), [family.persons])
  const portraits = useMemo(() => new Map(family.portraits.map(portrait => [portrait.personId, portrait])), [family.portraits])
  const unions = useMemo(() => new Map(family.unions.map(union => [union.id, union])), [family.unions])
  const sceneRef = useRef<Scene | undefined>(undefined)

  function paint(next: Camera) {
    camera.current = next
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const { x, y, scale: zoom } = camera.current
      world.current?.setAttribute('transform', `translate(${x} ${y}) scale(${zoom})`)
      setScale(zoom)
    })
  }

  function fit(nextScene = sceneRef.current) {
    if (!svg.current || !nextScene) return
    const { width, height } = svg.current.getBoundingClientRect()
    const bounds = nextScene.bounds
    const zoom = limitZoom(Math.min((width - 44) / bounds.width, (height - 90) / bounds.height, 1.1))
    paint({ scale: zoom, x: (width - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: (height - bounds.height * zoom) / 2 - bounds.y * zoom })
  }

  function zoomAt(value: number, x: number, y: number) {
    const current = camera.current
    const zoom = limitZoom(value)
    const ratio = zoom / current.scale
    paint({ scale: zoom, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio })
  }

  function zoomCenter(value: number) {
    const rect = svg.current?.getBoundingClientRect()
    if (rect) zoomAt(value, rect.width / 2, rect.height / 2)
  }

  useEffect(() => () => {
    worker.current?.dispose()
    worker.current = undefined
    cancelAnimationFrame(frame.current)
  }, [])

  useEffect(() => {
    let current = true
    const projection = JSON.parse(signature) as Projection
    async function update() {
      setFailure(false)
      if (!projection.nodes.length) {
        sceneRef.current = undefined
        setScene(undefined)
        return
      }
      try {
        worker.current ??= createLayout()
        const result = await worker.current.arrange(projection)
        if (current) setScene(result)
      } catch {
        if (current) setFailure(true)
      }
    }
    void update()
    return () => { current = false }
  }, [signature, arrangement])

  const fittedArrangement = useRef(-1)
  useLayoutEffect(() => {
    const first = !sceneRef.current
    sceneRef.current = scene
    if (scene && (first || fittedArrangement.current !== arrangement)) fit(scene)
    fittedArrangement.current = arrangement
  }, [scene])

  useEffect(() => {
    const stage = svg.current!
    let last = stage.getBoundingClientRect()
    const observer = new ResizeObserver(() => {
      const next = stage.getBoundingClientRect()
      if (last.width > 0 && last.height > 0 && sceneRef.current) {
        const current = camera.current
        paint({ ...current, x: current.x + (next.width - last.width) / 2, y: current.y + (next.height - last.height) / 2 })
      }
      last = next
    })
    function wheel(event: WheelEvent) {
      if (!sceneRef.current) return
      event.preventDefault()
      const rect = stage.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1)
      zoomAt(camera.current.scale * Math.exp(-delta * 0.0015), event.clientX - rect.left, event.clientY - rect.top)
    }
    stage.addEventListener('wheel', wheel, { passive: false })
    observer.observe(stage)
    return () => { observer.disconnect(); stage.removeEventListener('wheel', wheel) }
  }, [])

  function begin(event: ReactPointer<SVGSVGElement>) {
    if (event.button !== 0 || drag.current || (event.target as Element).closest('.graph-card')) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event: ReactPointer<SVGSVGElement>) {
    const previous = drag.current
    if (previous?.id !== event.pointerId) return
    paint({ ...camera.current, x: camera.current.x + event.clientX - previous.x, y: camera.current.y + event.clientY - previous.y })
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  const related = new Set(scene?.edges.filter(edge => edge.source === selected || edge.target === selected)
    .flatMap(edge => [edge.source, edge.target]))
  return <section className="stage" aria-label="Gesamtbaum">
    <svg className="graph-stage" ref={svg} aria-label="Familiengraph" onPointerDown={begin} onPointerMove={move}
      onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) drag.current = null }}>
      <g ref={world}>
        {scene?.edges.flatMap(edge => edge.sections.map((section, index) => {
          const points = section.map(({ x, y }) => `${x},${y}`).join(' ')
          const highlighted = related.has(edge.source) || related.has(edge.target)
          return <g key={`${edge.id}:${index}`} className={`edge edge-${edge.kind}`} data-highlighted={highlighted}>
            <polyline points={points} />
            {edge.kind === 'marriage' && <polyline className="edge-inner" points={points} />}
          </g>
        }))}
        {scene?.nodes.map(node => {
          if (node.type === 'person') {
            const person = persons.get(node.id)
            return person && <PersonCard key={node.id} node={node} person={person} portrait={portraits.get(node.id)}
              active={selected === node.id} focused={family.focusId === node.id} warned={warnings.has(node.id)}
              select={() => onSelect(node.id)} />
          }
          const union = unions.get(node.id)
          return <g key={node.id} className="graph-union" transform={`translate(${node.x} ${node.y})`}>
            {node.type === 'parentage' ? <>
              <title>{node.unknown || 'Elterngruppe'}</title>
              <path className="union-diamond" d={`M${node.width / 2} 2 l10 10 -10 10 -10 -10 z`} />
              {node.unknown && <foreignObject x="0" y="26" width={node.width} height="20">
                <div className="unknown-slot ellipsis">{node.unknown}</div>
              </foreignObject>}
            </> : union?.type === 'partnership' && <>
              <rect width={node.width} height={node.height} rx="8" />
              <text x={node.width / 2} y="20" textAnchor="middle">{forms[union.form]} · {statuses[union.status.state]}</text>
            </>}
          </g>
        })}
      </g>
    </svg>
    {!family.persons.length && <div className="stage-message"><h2>Dein Stammbaum ist leer</h2>
      {!readOnly && <button type="button" className="primary" onClick={onAdd}>Erste Person anlegen</button>}</div>}
    {family.persons.length > 0 && !scene && !failure && <p className="stage-message" role="status">Baum wird angeordnet …</p>}
    {failure && <p className="stage-message" role="alert">Der Baum konnte nicht angeordnet werden.</p>}
    {family.persons.length > 0 && <details className="graph-legend" open={!mobile}>
      <summary>Legende</summary>
      <ul><li><i className="legend-line edge-biological" /> Biologisch</li><li><i className="legend-line edge-adoptive" /> Adoption</li>
        <li><i className="legend-line edge-foster" /> Pflege</li><li><i className="legend-line edge-marriage" /> Ehe</li>
        <li><i className="legend-line edge-partnership" /> Partnerschaft</li></ul>
    </details>}
    <div className="graph-tools" aria-label="Baumwerkzeuge">
      {!readOnly && <button type="button" className="primary" onClick={onAdd}>+ Person</button>}
      <button type="button" disabled={!scene && !failure} onClick={() => { fit(); setArrangement(value => value + 1) }}>Anordnen</button>
      <button type="button" aria-label="Verkleinern" disabled={!scene} onClick={() => zoomCenter(scale / 1.2)}>−</button>
      <input type="range" aria-label="Zoom" min="15" max="400" value={Math.round(scale * 100)} disabled={!scene}
        onChange={event => zoomCenter(Number(event.target.value) / 100)} />
      <output aria-label="Zoomstufe">{Math.round(scale * 100)} %</output>
      <button type="button" aria-label="Vergrößern" disabled={!scene} onClick={() => zoomCenter(scale * 1.2)}>+</button>
      <button type="button" disabled={!scene} onClick={() => fit()}>Alles zeigen</button>
    </div>
  </section>
}
