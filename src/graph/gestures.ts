export interface Point { x: number; y: number }
export interface Camera extends Point { scale: number }

export const limitZoom = (scale: number) => Math.min(4, Math.max(0.15, scale))

export function anchoredZoom(camera: Camera, scale: number, before: Point, after = before): Camera {
  const zoom = limitZoom(scale)
  const ratio = zoom / camera.scale
  return { scale: zoom, x: after.x - (before.x - camera.x) * ratio, y: after.y - (before.y - camera.y) * ratio }
}

export function moveGesture(camera: Camera, points: Map<number, Point>, id: number, next: Point): Camera | undefined {
  const previous = points.get(id)
  if (!previous) return undefined
  const other = [...points].find(([pointer]) => pointer !== id)?.[1]
  points.set(id, next)
  if (!other) return { ...camera, x: camera.x + next.x - previous.x, y: camera.y + next.y - previous.y }
  const distance = Math.hypot(previous.x - other.x, previous.y - other.y)
  const nextDistance = Math.hypot(next.x - other.x, next.y - other.y)
  const midpoint = (point: Point) => ({ x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 })
  return anchoredZoom(camera, camera.scale * (distance ? nextDistance / distance : 1), midpoint(previous), midpoint(next))
}
