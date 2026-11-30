import { useState } from 'react'
import type { PointerEvent } from 'react'
import type { Camera, Point } from '../graph/gestures'
import type { EdgeKind } from '../graph/projection'
import type { Scene } from '../graph/scene'

export type Filter = Exclude<EdgeKind, 'child'> | 'step'
const filterLabels: Record<Filter, string> = {
  biological: 'Biologisch', adoptive: 'Adoption', foster: 'Pflege',
  marriage: 'Ehe', partnership: 'Partnerschaft', step: 'Stiefbeziehung',
}

export function GraphLegend({ mobile, filter, setFilter }: {
  mobile: boolean; filter: Filter | null; setFilter: (filter: Filter | null) => void
}) {
  const [opened, setOpened] = useState(!mobile)
  return <details className="graph-legend" open={opened} onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>Legende &amp; Filter</summary>
    <ul>{(Object.keys(filterLabels) as Filter[]).map(kind => <li key={kind}>
      <button type="button" aria-pressed={filter === kind} onClick={() => setFilter(filter === kind ? null : kind)}>
        <i className={`legend-line edge-${kind}`} /> {filterLabels[kind]}
      </button>
    </li>)}</ul>
  </details>
}

export function Minimap({ scene, camera, size, center }: {
  scene: Scene; camera: Camera; size: { width: number; height: number }; center: (point: Point) => void
}) {
  const { bounds } = scene
  const scale = Math.min(164 / bounds.width, 104 / bounds.height)
  const x = (176 - bounds.width * scale) / 2 - bounds.x * scale
  const y = (116 - bounds.height * scale) / 2 - bounds.y * scale
  const viewport = {
    x: x - camera.x * scale / camera.scale, y: y - camera.y * scale / camera.scale,
    width: size.width * scale / camera.scale, height: size.height * scale / camera.scale,
  }
  function navigate(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    // The map's SVG viewport has fixed CSS dimensions.
    center({ x: (event.clientX - rect.left - x) / scale, y: (event.clientY - rect.top - y) / scale })
  }
  return <svg className="graph-minimap" aria-label="Minikarte" aria-description="Mit den Pfeiltasten im Baum verschieben"
    role="group" tabIndex={0} width="176" height="116"
    onPointerDown={event => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      navigate(event)
    }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) navigate(event) }}
    onKeyDown={event => {
      const offsets: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }
      const offset = offsets[event.key]
      if (!offset) return
      event.preventDefault()
      center({ x: (size.width / 2 - camera.x + 80 * offset.x) / camera.scale,
        y: (size.height / 2 - camera.y + 80 * offset.y) / camera.scale })
    }}>
    <g transform={`translate(${x} ${y}) scale(${scale})`} aria-hidden="true">
      {scene.nodes.map(node => node.type === 'person' && <rect className="minimap-person" key={node.id}
        x={node.x} y={node.y} width={node.width} height={node.height} rx="6" />)}
    </g>
    <rect className="minimap-viewport" {...viewport} aria-hidden="true" />
  </svg>
}
