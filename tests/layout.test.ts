import { expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { demoDocument } from '../src/domain/demo'
import { buildIndices } from '../src/domain/indices'
import { anchoredZoom, moveGesture } from '../src/graph/gestures'
import { createLayout } from '../src/graph/layout'
import { project, revealPath } from '../src/graph/projection'
import type { Scene } from '../src/graph/scene'
import { largeFamily, phase3Family } from './phase3-fixtures'

const { Worker: ElkWorker } = createRequire(import.meta.url)('elkjs/lib/elk-worker.min.js') as { Worker: new () => Worker }

function assertGeometry(scene: Scene, count: number) {
  const persons = scene.nodes.filter(node => node.type === 'person')
  expect(persons).toHaveLength(count)
  const overlaps: string[] = []
  for (const [index, a] of persons.entries()) for (let i = index + 1; i < persons.length; i++) {
    const b = persons[i]
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) overlaps.push(`${a.id}/${b.id}`)
  }
  expect(overlaps).toEqual([])
  const crossings: string[] = []
  const epsilon = 0.001
  for (const edge of scene.edges) for (const section of edge.sections) for (let i = 1; i < section.length; i++) {
    const a = section[i - 1], b = section[i]
    expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(epsilon)
    for (const node of persons) {
      if (node.id === edge.source || node.id === edge.target) continue
      if (Math.max(a.x, b.x) > node.x + epsilon && Math.min(a.x, b.x) < node.x + node.width - epsilon
        && Math.max(a.y, b.y) > node.y + epsilon && Math.min(a.y, b.y) < node.y + node.height - epsilon) crossings.push(`${edge.id}/${node.id}`)
    }
  }
  expect(crossings).toEqual([])
}

it('vermeidet Kartenüberlappungen und Routen durch fremde Karten in der Demo und bei 500 Personen', async () => {
  const layout = createLayout({ workerFactory: () => Object.assign(new ElkWorker(), { terminate() {} }) })
  try {
    for (const document of [demoDocument(), phase3Family(), largeFamily()]) {
      const scene = await layout.arrange(project(document))
      assertGeometry(scene, document.persons.length)
      if (document.focusId === 'p_ida') {
        const ida = scene.nodes.find(node => node.id === 'p_ida')!
        const leo = scene.nodes.find(node => node.id === 'p_leo')!
        expect(ida.y).toBeCloseTo(leo.y)
      }
    }
  } finally { layout.dispose() }
}, 30_000)

it('behält Nachkommen an einem zweiten offenen Pfad und öffnet einen Wurzelpfad bei Bedarf', () => {
  const family = phase3Family()
  const indices = buildIndices(family)
  const folded = new Set(['u_ida'] as const)
  const projection = project(family, folded, indices, family.focusId)
  expect(projection.nodes.some(node => node.id === 'p_lia')).toBe(true)
  expect(projection.edges.some(edge => edge.source === 'u_ida' && edge.target === 'p_lia')).toBe(false)
  expect(projection.edges.some(edge => edge.source === 'u_lia_pflege' && edge.target === 'p_lia')).toBe(true)
  const both = new Set(['u_ida', 'u_lia_pflege'] as const)
  expect(project(family, both, indices, family.focusId).nodes.some(node => node.id === 'p_lia')).toBe(false)
  const revealed = revealPath(indices, 'p_lia', both)
  expect(revealed.size).toBe(1)
  expect(project(family, revealed, indices).nodes.some(node => node.id === 'p_lia')).toBe(true)
})

it('hält die Weltkoordinate bei Zoom am Cursor und bei wanderndem Pinch-Mittelpunkt fest', () => {
  const camera = { x: 0, y: 0, scale: 1 }
  expect(anchoredZoom(camera, 2, { x: 50, y: 20 })).toEqual({ x: -50, y: -20, scale: 2 })
  const touches = new Map([[1, { x: 0, y: 20 }], [2, { x: 100, y: 20 }]])
  expect(moveGesture(camera, touches, 2, { x: 200, y: 20 })).toEqual({ x: 0, y: -20, scale: 2 })
  expect(anchoredZoom(camera, 100, { x: 0, y: 0 }).scale).toBe(4)
  expect(anchoredZoom(camera, 0, { x: 0, y: 0 }).scale).toBe(.15)
})
