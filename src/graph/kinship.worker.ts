import { createKinship } from '../domain/kinship'
import type { Kinship } from '../domain/kinship'
import type { FamilyDocument, PersonId } from '../domain/model'

export type KinshipRequest =
  | { type: 'graph'; revision: number; document: Pick<FamilyDocument, 'persons' | 'unions' | 'childLinks'> }
  | { type: 'targets'; revision: number; focus: PersonId | null; targets: PersonId[] }
export interface KinshipResponse { revision: number; focus: PersonId | null; target: PersonId; result: Kinship }

let revision = -1
let graph: Extract<KinshipRequest, { type: 'graph' }>['document']
const calculators = new Map<PersonId | null, ReturnType<typeof createKinship>>()

self.onmessage = ({ data }: MessageEvent<KinshipRequest>) => {
  if (data.type === 'graph') {
    graph = data.document
    revision = data.revision
    calculators.clear()
    return
  }
  if (data.revision !== revision) return
  let calculate = calculators.get(data.focus)
  if (!calculate) {
    calculate = createKinship(graph, data.focus)
    // Limit the number of cached perspectives per revision.
    if (calculators.size === 8) calculators.delete(calculators.keys().next().value ?? null)
    calculators.set(data.focus, calculate)
  }
  for (const target of data.targets) {
    const response: KinshipResponse = { revision, focus: data.focus, target, result: calculate(target) }
    self.postMessage(response)
  }
}
