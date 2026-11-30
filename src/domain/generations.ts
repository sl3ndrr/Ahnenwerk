import { buildIndices } from './indices'
import type { PersonId } from './model'

export function generations(indices: ReturnType<typeof buildIndices>): Map<PersonId, number> {
  const { persons, parentsByChild, childrenByParent } = indices
  const pending = new Map([...persons.keys()].map(id => [id, new Set(parentsByChild.get(id)?.map(edge => edge.personId)).size]))
  const queue = [...pending.keys()].filter(id => pending.get(id) === 0)
  const result = new Map(queue.map(id => [id, 1]))
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i]
    for (const child of new Set(childrenByParent.get(parent)?.map(edge => edge.childId))) {
      result.set(child, Math.max(result.get(child) ?? 1, result.get(parent)! + 1))
      const remaining = pending.get(child)! - 1
      pending.set(child, remaining)
      if (remaining === 0) queue.push(child)
    }
  }
  return result
}
