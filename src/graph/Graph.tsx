import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointer } from 'react'
import type { buildIndices } from '../domain/indices'
import type { Kinship } from '../domain/kinship'
import { personName } from '../domain/model'
import type { FamilyDocument, Person, PersonId, Portrait, UnionId } from '../domain/model'
import { forms, initials, kinds, lifeYears, statuses } from '../domain/presentation'
import { portraitUrl } from '../storage/photo'
import { GraphLegend, Minimap } from '../ui/GraphTools'
import type { Filter } from '../ui/GraphTools'
import { anchoredZoom, limitZoom, moveGesture } from './gestures'
import type { Camera, Point } from './gestures'
import { createLayout } from './layout'
import { project, revealPath, visiblePeople } from './projection'
import type { GraphEdge, Projection } from './projection'
import type { Scene, SceneNode, SceneEdge } from './scene'

function PersonCard({ node, person, portrait, active, focused, warned, select, reorder }: {
  node: SceneNode; person: Person; portrait?: Portrait; active: boolean; focused: boolean; warned: boolean
  select: () => void; reorder: (direction: -1 | 1) => void
}) {
  const clip = useId()
  const name = personName(person)
  return <g className="graph-card" data-gender={person.gender} data-selected={active}
    data-person-id={person.id} data-node-id={node.id} role="button" tabIndex={0} aria-label={name} aria-pressed={active}
    aria-keyshortcuts="ArrowLeft ArrowRight" aria-description="Mit Pfeiltasten nach links oder rechts in der Ebene verschieben"
    transform={`translate(${node.x} ${node.y})`} onClick={select}
    onKeyDown={event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        reorder(event.key === 'ArrowLeft' ? -1 : 1)
        return
      }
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

type Addition = 'parent' | 'partner' | 'child'
type PersonNode = Extract<SceneNode, { type: 'person' }>
interface Viewport { width: number; height: number }
interface LayoutResult { scene: Scene; previous?: Scene; job: number }
interface CardDrag { pointer: number; id: PersonId; start: Point; moved: boolean }
interface Drop { id: PersonId; target: PersonId; before: boolean; x: number; y: number }

const grips: { type: Addition; label: string; x: number; y: number }[] = [
  { type: 'parent', label: 'Elternteil hinzufügen', x: 98, y: -6 },
  { type: 'partner', label: 'Partner:in hinzufügen', x: 202, y: 42 },
  { type: 'child', label: 'Kind hinzufügen', x: 98, y: 90 },
]
const reducedMotion = '(prefers-reduced-motion: reduce)'

function activate(event: React.KeyboardEvent, action: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  action()
}

function isPerson(node: SceneNode): node is PersonNode { return node.type === 'person' }
function middle(node: SceneNode) { return node.y + node.height / 2 }
function sameRow(a: SceneNode, b: SceneNode) { return Math.abs(middle(a) - middle(b)) < 1 }

function viewBounds(camera: Camera, size: Viewport) {
  return { left: (-camera.x - size.width) / camera.scale, right: (-camera.x + 2 * size.width) / camera.scale,
    top: (-camera.y - size.height) / camera.scale, bottom: (-camera.y + 2 * size.height) / camera.scale }
}

function drawLine(edge: SceneEdge, highlight: boolean, dimmed: boolean, step: boolean,
  press?: () => void, label?: string, active?: boolean, ended = false) {
  return edge.sections.map((section, index) => {
    const points = section.map(({ x, y }) => `${x},${y}`).join(' ')
    let slash: Point | undefined
    if (ended && index === 0 && section.length > 1) {
      const segments = section.slice(1).map((point, i) => ({ a: section[i], b: point }))
      const longest = segments.reduce((best, next) => Math.hypot(next.b.x - next.a.x, next.b.y - next.a.y)
        > Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y) ? next : best)
      slash = { x: (longest.a.x + longest.b.x) / 2, y: (longest.a.y + longest.b.y) / 2 }
    }
    return <g key={`${edge.id}:${index}`} className={`edge edge-${edge.kind}`}
      data-highlighted={highlight} data-dimmed={dimmed} data-step={step} data-active={active}
      onClick={press} onKeyDown={press ? event => activate(event, press) : undefined}
      role={press && index === 0 ? 'button' : undefined} tabIndex={press && index === 0 ? 0 : undefined}
      aria-label={index === 0 ? label : undefined} aria-pressed={press && index === 0 ? active : undefined} data-edge-id={edge.id}>
      <polyline points={points} />
      {edge.kind === 'marriage' && <polyline className="edge-inner" points={points} />}
      {press && <polyline className="edge-hit" points={points} />}
      {slash && <line className="edge-ended" x1={slash.x - 4} y1={slash.y + 5} x2={slash.x + 4} y2={slash.y - 5} />}
    </g>
  })
}

export function Graph({ family, indices, selected, warnings, onSelect, onAdd, onRelation, onLine, activeLine, onVisible,
  readOnly, mobile, visible, reveal, kinship }: {
  family: FamilyDocument; indices: ReturnType<typeof buildIndices>; selected: PersonId | null; warnings: ReadonlySet<PersonId>
  onSelect: (id: PersonId) => void; onAdd: () => void; onRelation: (id: PersonId, type: Addition) => void
  onLine: (edge: GraphEdge) => void; activeLine?: string; onVisible: (ids: PersonId[]) => void
  readOnly: boolean; mobile: boolean; visible: boolean; reveal?: { id: PersonId }; kinship?: Kinship
}) {
  const [layout, setLayout] = useState<LayoutResult>()
  const [failure, setFailure] = useState(false)
  const [arrangement, setArrangement] = useState(0)
  const [order, setOrder] = useState<string[]>([])
  const [collapsed, setCollapsed] = useState<ReadonlySet<UnionId>>(() => new Set())
  const [filter, setFilter] = useState<Filter | null>(null)
  const [drop, setDrop] = useState<Drop>()
  const [feedback, setFeedback] = useState('')
  const [view, setView] = useState<Camera>({ x: 0, y: 0, scale: 1 })
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0 })
  const svg = useRef<SVGSVGElement>(null)
  const world = useRef<SVGGElement>(null)
  const camera = useRef(view)
  const frame = useRef(0)
  const flight = useRef(0)
  const pointers = useRef(new Map<number, Point>())
  const cardDrag = useRef<CardDrag | null>(null)
  const dropRef = useRef<Drop | undefined>(undefined)
  const suppressClick = useRef(false)
  const worker = useRef<ReturnType<typeof createLayout> | undefined>(undefined)
  const request = useRef(0)
  const result = useRef<Scene | undefined>(undefined)
  const pendingReveal = useRef<PersonId | null>(null)
  const handledReveal = useRef(reveal)
  const previousFocus = useRef(family.focusId)
  const lastShownLayout = useRef<Scene | undefined>(undefined)
  const [animateLines, setAnimateLines] = useState(false)
  const scene = layout?.scene
  const { persons, unions } = indices
  const signature = useMemo(() => JSON.stringify(project(family, collapsed, indices, family.focusId)),
    [family.persons, family.unions, family.childLinks, collapsed, indices, family.focusId])
  const portraits = useMemo(() => new Map(family.portraits.map(portrait => [portrait.personId, portrait])), [family.portraits])
  const nodeById = useMemo(() => new Map(scene?.nodes.map(node => [node.id, node])), [scene])

  function paint(next: Camera) {
    camera.current = next
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const next = camera.current
      world.current?.setAttribute('transform', `translate(${next.x} ${next.y}) scale(${next.scale})`)
      setView(next)
    })
  }

  function stopFlight() {
    cancelAnimationFrame(flight.current)
    flight.current = 0
  }

  function fit(nextScene = result.current) {
    if (!svg.current || !nextScene) return false
    const { width, height } = svg.current.getBoundingClientRect()
    if (!width || !height) return false
    stopFlight()
    const bounds = nextScene.bounds
    const top = 26
    const bottom = mobile ? 104 : 138
    const usableHeight = height - top - bottom
    const zoom = limitZoom(Math.min((width - 56) / bounds.width, usableHeight / bounds.height, 1.1))
    paint({ scale: zoom, x: (width - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: top + (usableHeight - bounds.height * zoom) / 2 - bounds.y * zoom })
    return true
  }

  function center(point: Point, animate = false) {
    const rect = svg.current?.getBoundingClientRect()
    if (!rect?.width || !rect.height) return
    stopFlight()
    const before = camera.current
    const next = { scale: before.scale, x: rect.width / 2 - point.x * before.scale, y: rect.height / 2 - point.y * before.scale }
    if (!animate || matchMedia(reducedMotion).matches) { paint(next); return }
    const start = performance.now()
    function step(now: number) {
      const position = Math.min(1, (now - start) / 240)
      const eased = 1 - (1 - position) ** 3
      paint({ scale: before.scale, x: before.x + (next.x - before.x) * eased, y: before.y + (next.y - before.y) * eased })
      flight.current = position < 1 ? requestAnimationFrame(step) : 0
    }
    flight.current = requestAnimationFrame(step)
  }

  function zoomCenter(value: number) {
    const rect = svg.current?.getBoundingClientRect()
    if (!rect) return
    stopFlight()
    paint(anchoredZoom(camera.current, value, { x: rect.width / 2, y: rect.height / 2 }))
  }

  useEffect(() => () => {
    worker.current?.dispose()
    worker.current = undefined
    cancelAnimationFrame(frame.current)
    cancelAnimationFrame(flight.current)
    frame.current = 0
  }, [])

  useEffect(() => {
    const projection = JSON.parse(signature) as Projection
    if (!projection.nodes.length) {
      request.current++
      result.current = undefined
      setLayout(undefined)
      setFailure(false)
      return
    }
    const job = ++request.current
    svg.current?.setAttribute('data-layout-jobs', String(job))
    setFailure(false)
    let active = true
    async function update() {
      try {
        worker.current ??= createLayout()
        const scene = await worker.current.arrange(projection, order)
        if (!active || job !== request.current) return
        const previous = result.current
        result.current = scene
        setLayout({ scene, job, previous })
      } catch {
        if (active && job === request.current) setFailure(true)
      }
    }
    void update()
    return () => { active = false }
  }, [signature, arrangement, order])

  const fitted = useRef(-1)
  useLayoutEffect(() => {
    if (!visible || !scene) return
    if (fitted.current !== arrangement && fit(scene)) fitted.current = arrangement
    if (lastShownLayout.current === scene) return
    lastShownLayout.current = scene
    if (!layout?.previous || matchMedia(reducedMotion).matches) return
    const previousNodes = new Map(layout.previous.nodes.map(node => [node.id, node]))
    for (const element of svg.current?.querySelectorAll<SVGGElement>('[data-node-id]') ?? []) {
      const id = element.getAttribute('data-node-id')!
      const old = previousNodes.get(id as PersonId | UnionId)
      const next = nodeById.get(id as PersonId)
      if (old && next && (old.x !== next.x || old.y !== next.y)) element.animate(
        [{ transform: `translate(${old.x}px, ${old.y}px)` }, { transform: `translate(${next.x}px, ${next.y}px)` }],
        { duration: 180, easing: 'ease-out' },
      )
    }
    setAnimateLines(true)
    const timer = window.setTimeout(() => setAnimateLines(false), 180)
    return () => { clearTimeout(timer); setAnimateLines(false) }
  }, [layout, nodeById, visible])

  useLayoutEffect(() => {
    if (family.focusId !== previousFocus.current) {
      previousFocus.current = family.focusId
      const id = family.focusId
      if (id && !visiblePeople(indices, collapsed).has(id)) {
        setCollapsed(revealPath(indices, id, collapsed))
        if (visible) pendingReveal.current = id
      }
    }
    if (reveal && reveal !== handledReveal.current) {
      handledReveal.current = reveal
      pendingReveal.current = reveal.id
      if (!visiblePeople(indices, collapsed).has(reveal.id)) {
        const next = revealPath(indices, reveal.id, collapsed)
        if (next !== collapsed) { setCollapsed(next); return }
      }
    }
    const node = pendingReveal.current ? nodeById.get(pendingReveal.current) : undefined
    if (visible && node && layout?.job === request.current) {
      pendingReveal.current = null
      center({ x: node.x + node.width / 2, y: node.y + node.height / 2 }, true)
    }
  }, [visible, layout, nodeById, reveal, indices, family.focusId, collapsed])

  const selectedRef = useRef(selected)
  selectedRef.current = selected
  useEffect(() => {
    const stage = svg.current!
    let last: Viewport | undefined
    const observer = new ResizeObserver(() => {
      const { width, height } = stage.getBoundingClientRect()
      if (!width || !height) return
      setSize({ width, height })
      if (last && result.current && (last.width !== width || last.height !== height)) {
        const current = camera.current
        let x = current.x + (width - last.width) / 2
        let y = current.y + (height - last.height) / 2
        const node = result.current.nodes.find(node => node.id === selectedRef.current)
        if (node) {
          const centerX = node.x + node.width / 2
          const centerY = node.y + node.height / 2
          const oldX = centerX * current.scale + current.x
          const oldY = centerY * current.scale + current.y
          if (oldX > 0 && oldX < last.width && oldY > 0 && oldY < last.height) {
            const insetX = Math.min(width / 2, node.width * current.scale / 2 + 12)
            const insetY = Math.min(height / 2, node.height * current.scale / 2 + 12)
            x = Math.max(insetX, Math.min(width - insetX, centerX * current.scale + x)) - centerX * current.scale
            y = Math.max(insetY, Math.min(height - insetY, centerY * current.scale + y)) - centerY * current.scale
          }
        }
        paint({ ...current, x, y })
      }
      last = { width, height }
    })
    function wheel(event: WheelEvent) {
      if (!result.current) return
      event.preventDefault()
      stopFlight()
      const rect = stage.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1)
      paint(anchoredZoom(camera.current, camera.current.scale * Math.exp(-delta * 0.0015),
        { x: event.clientX - rect.left, y: event.clientY - rect.top }))
    }
    stage.addEventListener('wheel', wheel, { passive: false })
    observer.observe(stage)
    return () => { observer.disconnect(); stage.removeEventListener('wheel', wheel) }
  }, [])

  function stagePoint(event: ReactPointer<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function begin(event: ReactPointer<SVGSVGElement>) {
    if (event.button !== 0 || pointers.current.size === 2) return
    const element = event.target as Element
    const card = element.closest<SVGGElement>('.graph-card')
    const point = stagePoint(event)
    if (card && event.pointerType !== 'touch' && !pointers.current.size) {
      cardDrag.current = { pointer: event.pointerId, id: card.dataset.personId as PersonId, start: point, moved: false }
      return
    }
    if (element.closest('.edge, .graph-control')) return
    stopFlight()
    pointers.current.set(event.pointerId, point)
    if (!card || pointers.current.size === 2) event.currentTarget.setPointerCapture(event.pointerId)
  }

  function cardRow(node: PersonNode) {
    return (scene?.nodes ?? []).filter(isPerson).filter(other => sameRow(node, other)).sort((a, b) => a.x - b.x)
  }

  function place(id: PersonId, target: PersonId, before: boolean) {
    const node = nodeById.get(id)
    if (!node || !isPerson(node) || !scene) return
    const row = cardRow(node).map(other => other.id)
    const moved = row.filter(other => other !== id)
    const position = moved.indexOf(target)
    if (position < 0) return
    moved.splice(position + (before ? 0 : 1), 0, id)
    if (moved.every((person, index) => person === row[index])) return
    let index = 0
    const all = [...scene.nodes].sort((a, b) => a.x - b.x || middle(a) - middle(b))
    const organized = all.map(other => isPerson(other) && sameRow(node, other) ? moved[index++] : other.id)
    const visibleIds = new Set<string>(organized)
    setOrder(previous => {
      let next = 0
      const merged = previous.flatMap(id => visibleIds.has(id) ? [organized[next++]] : [id])
      return [...merged, ...organized.slice(next)]
    })
    setFeedback(`${personName(persons.get(id)!)} · Platz ${moved.indexOf(id) + 1} von ${row.length}`)
  }

  function byKey(node: PersonNode, direction: -1 | 1) {
    const row = cardRow(node)
    const neighbour = row[row.findIndex(other => other.id === node.id) + direction]
    if (neighbour) place(node.id, neighbour.id, direction < 0)
  }

  function move(event: ReactPointer<SVGSVGElement>) {
    const point = stagePoint(event)
    const drag = cardDrag.current
    if (drag?.pointer === event.pointerId) {
      if (!drag.moved) {
        if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < 6) return
        drag.moved = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      const node = nodeById.get(drag.id)
      if (!node || !isPerson(node)) return
      const current = camera.current
      const x = (point.x - current.x) / current.scale
      const y = (point.y - current.y) / current.scale
      const peers = cardRow(node).filter(other => other.id !== drag.id)
      const target = y >= node.y - 25 && y <= node.y + node.height + 25 ?
        peers.reduce<PersonNode | undefined>((closest, other) => !closest
          || Math.abs(other.x + other.width / 2 - x) < Math.abs(closest.x + closest.width / 2 - x) ? other : closest, undefined) : undefined
      const before = target ? x < target.x + target.width / 2 : false
      const next = target ? { id: drag.id, target: target.id, before, x: target.x + (before ? -12 : target.width + 12), y: target.y } : undefined
      dropRef.current = next
      setDrop(next)
      return
    }
    const next = moveGesture(camera.current, pointers.current, event.pointerId, point)
    if (next) paint(next)
  }

  function end(event: ReactPointer<SVGSVGElement>, cancelled = false) {
    pointers.current.delete(event.pointerId)
    const drag = cardDrag.current
    if (drag?.pointer !== event.pointerId) return
    cardDrag.current = null
    if (drag.moved) {
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 0)
      const proposed = dropRef.current
      if (proposed && !cancelled) place(proposed.id, proposed.target, proposed.before)
    }
    dropRef.current = undefined
    setDrop(undefined)
  }

  const related = useMemo(() => new Set(scene?.edges.filter(edge => edge.source === selected || edge.target === selected)
    .map(edge => edge.kind === 'child' ? edge.source : edge.target)), [scene, selected])
  const stepEdges = useMemo(() => {
    const edges = new Set<string>()
    if (!kinship?.label.startsWith('Stief')) return edges
    for (const step of kinship.steps) {
      if (step.direction === 'pair') {
        for (const id of step.episode.partners) edges.add(JSON.stringify([id, step.episode.id]))
      } else {
        const { edge } = step
        const group = unions.get(edge.unionId)
        if (group?.type !== 'parentage') continue
        const index = group.parents.findIndex(slot => slot.personId === edge.personId && slot.kind === edge.kind && slot.role === edge.role)
        edges.add(JSON.stringify([edge.personId, edge.unionId, index]))
        edges.add(JSON.stringify([edge.unionId, edge.childId]))
      }
    }
    return edges
  }, [kinship, unions])

  const bounds = viewBounds(view, size)
  const cull = (scene?.nodes.length ?? 0) > 180 && !!size.width
  const { shownNodes, shownEdges } = useMemo(() => {
    const { left, right, top, bottom } = viewBounds(view, size)
    const shownNodes = scene?.nodes.filter(node => !cull || node.id === selected
      || (node.x + node.width >= left && node.x <= right && node.y + node.height >= top && node.y <= bottom)) ?? []
    const shownEdges = scene?.edges.filter(edge => !cull || edge.sections.some(section => section.slice(1).some((point, i) => {
      const prev = section[i]
      return Math.max(prev.x, point.x) >= left && Math.min(prev.x, point.x) <= right
        && Math.max(prev.y, point.y) >= top && Math.min(prev.y, point.y) <= bottom
    }))) ?? []
    return { shownNodes, shownEdges }
  }, [scene, cull, view, size, selected])
  const visibleKey = shownNodes.flatMap(node => isPerson(node) && (!cull ||
    (node.x >= bounds.left + size.width / view.scale && node.x <= bounds.right - size.width / view.scale
      && node.y >= bounds.top + size.height / view.scale && node.y <= bounds.bottom - size.height / view.scale)) ? [node.id] : []).join(' ')
  useEffect(() => {
    if (visible) onVisible(visibleKey ? visibleKey.split(' ') as PersonId[] : [])
  }, [visibleKey, visible, onVisible])

  function edgeLabel(edge: SceneEdge) {
    const label = (id: string) => {
      const person = persons.get(id as PersonId)
      return person ? personName(person) : 'Unbekannt'
    }
    const union = unions.get(edge.target as UnionId)
    if (union?.type === 'partnership') return `${forms[union.form]} · ${statuses[union.status.state]} · ${union.partners.map(label).join(' und ')}`
    if (edge.kind === 'child') return `Kindverbindung · ${label(edge.target)}`
    if (edge.kind === 'marriage' || edge.kind === 'partnership') return forms[edge.kind]
    return `${kinds[edge.kind]} · ${label(edge.source)}`
  }

  return <section className="stage" aria-label="Gesamtbaum" hidden={!visible}>
    <svg className="graph-stage" ref={svg} aria-label="Familiengraph" tabIndex={0} onPointerDown={begin} onPointerMove={move}
      onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}
      onKeyDown={event => {
        if (event.key === 'Escape' && cardDrag.current) { cardDrag.current = null; dropRef.current = undefined; setDrop(undefined) }
        if (event.target !== event.currentTarget) return
        const offset: Record<string, Point> = { ArrowLeft: { x: 64, y: 0 }, ArrowRight: { x: -64, y: 0 },
          ArrowUp: { x: 0, y: 64 }, ArrowDown: { x: 0, y: -64 } }
        const delta = offset[event.key]
        if (delta) {
          event.preventDefault()
          stopFlight()
          const current = camera.current
          paint({ ...current, x: current.x + delta.x, y: current.y + delta.y })
        }
      }}>
      <g ref={world}>
        {animateLines && !cull && <g className="edges-old" aria-hidden="true" key={`old:${layout?.job}`}>
          {layout?.previous?.edges.flatMap(edge => drawLine(edge, false, false, false))}
        </g>}
        <g className={animateLines && !cull ? 'edges-new' : undefined} key={layout?.job}>
          {shownEdges.flatMap(edge => {
            const union = unions.get(edge.target as UnionId)
            const state = union?.type === 'partnership' ? union.status.state : null
            const step = stepEdges.has(edge.id)
            const matches = filter === 'step' ? step : filter === edge.kind
            return drawLine(edge, related.has(edge.source) || related.has(edge.target) || matches,
              !!filter && !matches, step, () => onLine(edge), edgeLabel(edge), activeLine === edge.id, state === 'divorced' || state === 'separated')
          })}
        </g>
        {shownNodes.map(node => {
          if (node.type === 'person') {
            const person = persons.get(node.id)
            return person && <PersonCard key={node.id} node={node} person={person} portrait={portraits.get(node.id)}
              active={selected === node.id} focused={family.focusId === node.id} warned={warnings.has(node.id)}
              select={() => { if (!suppressClick.current) onSelect(node.id) }} reorder={direction => byKey(node, direction)} />
          }
          const id = node.id
          const union = unions.get(id)
          const closed = collapsed.has(id)
          const childCount = indices.childrenByUnion.get(id)?.length ?? 0
          const parentNames = union?.type === 'parentage' ? union.parents.flatMap(slot => {
            const person = slot.personId && persons.get(slot.personId)
            return person ? [personName(person)] : []
          }).join(' und ') : ''
          function toggle() {
            const next = new Set(collapsed)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            setCollapsed(next)
          }
          const chooseEpisode = () => {
            const edge = scene?.edges.find(edge => edge.target === node.id)
            if (edge) onLine(edge)
          }
          return <g key={node.id} data-node-id={node.id} className="graph-union" transform={`translate(${node.x} ${node.y})`}>
            {node.type === 'parentage' ? <>
              <g className="graph-control fold-button" role={childCount ? 'button' : undefined} tabIndex={childCount ? 0 : undefined}
                aria-expanded={childCount ? !closed : undefined}
                aria-label={childCount ? [closed ? 'Zweig öffnen' : 'Zweig einklappen', parentNames].filter(Boolean).join(' · ') : undefined}
                onClick={childCount ? toggle : undefined} onKeyDown={childCount ? event => activate(event, toggle) : undefined}>
                <title>{closed ? 'Zweig öffnen' : 'Zweig einklappen'}</title>
                <circle className="control-hit" cx={node.width / 2} cy="12" r="16" />
                <path className="union-diamond" d={`M${node.width / 2} 2 l10 10 -10 10 -10 -10 z`} />
                {childCount > 0 && <text x={node.width / 2} y="16" textAnchor="middle">{closed ? '+' : '−'}</text>}
              </g>
              {node.unknown && <foreignObject x="0" y="26" width={node.width} height="20">
                <div className="unknown-slot ellipsis" title={node.unknown}>{node.unknown}</div>
              </foreignObject>}
            </> : union?.type === 'partnership' && <g className="graph-control" role="button" tabIndex={0}
              aria-label={`Episode · ${forms[union.form]} · ${statuses[union.status.state]} · ${union.partners.map(id => personName(persons.get(id)!)).join(' und ')}`}
              onClick={chooseEpisode} onKeyDown={event => activate(event, chooseEpisode)}>
              <rect width={node.width} height={node.height} rx="8" />
              <text x={node.width / 2} y="20" textAnchor="middle">{forms[union.form]} · {statuses[union.status.state]}</text>
            </g>}
          </g>
        })}
        {!readOnly && selected && (() => {
          const node = nodeById.get(selected)
          return node && grips.map(({ type, label, x, y }) => {
            const open = () => onRelation(selected, type)
            const touchScale = mobile ? 1 / view.scale : 1
            const inset = mobile ? 13 * touchScale : 6
            const gripX = type === 'partner' ? node.width + inset : x
            const gripY = type === 'parent' ? -inset : type === 'child' ? node.height + inset : y
            return <g key={type} className="graph-control relation-grip" role="button" tabIndex={0}
              transform={`translate(${node.x + gripX} ${node.y + gripY}) scale(${touchScale})`} aria-label={label}
              onClick={open} onKeyDown={event => activate(event, open)}>
              <title>{label}</title><circle className="control-hit" r={mobile ? 22 : 18} /><circle className="grip-face" r="10" />
              <path d="M-4 0H4M0 -4V4" />
            </g>
          })
        })()}
        {drop && <line className="card-drop" x1={drop.x} x2={drop.x} y1={drop.y - 4} y2={drop.y + 88} />}
      </g>
    </svg>
    {!family.persons.length && <div className="stage-message"><h2>Dein Stammbaum ist leer</h2>
      {!readOnly && <button type="button" className="primary" onClick={onAdd}>Erste Person anlegen</button>}</div>}
    {family.persons.length > 0 && !scene && !failure && <p className="stage-message" role="status">Baum wird angeordnet …</p>}
    {failure && <p className="stage-message" role="alert">Der Baum konnte nicht angeordnet werden.</p>}
    {family.persons.length > 0 && <GraphLegend key={String(mobile)} mobile={mobile} filter={filter} setFilter={setFilter} />}
    {!mobile && scene && <Minimap scene={scene} camera={view} size={size} center={center} />}
    <div className="graph-tools" aria-label="Baumwerkzeuge">
      {!readOnly && <button type="button" className="primary" onClick={onAdd}>+ Person</button>}
      <button type="button" disabled={!scene && !failure} onClick={() => { setOrder([]); setArrangement(value => value + 1) }}>Anordnen</button>
      <button type="button" aria-label="Verkleinern" disabled={!scene} onClick={() => zoomCenter(camera.current.scale / 1.2)}>−</button>
      <input type="range" aria-label="Zoom" min="15" max="400" value={Math.round(view.scale * 100)} disabled={!scene}
        onChange={event => zoomCenter(Number(event.target.value) / 100)} />
      <output aria-label="Zoomstufe">{Math.round(view.scale * 100)} %</output>
      <button type="button" aria-label="Vergrößern" disabled={!scene} onClick={() => zoomCenter(camera.current.scale * 1.2)}>+</button>
      <button type="button" disabled={!scene} onClick={() => fit()}>Alles zeigen</button>
    </div>
    <p className="sr-only" role="status">{feedback}</p>
  </section>
}
