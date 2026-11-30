import { buildIndices } from './indices'
import type { ParentEdge } from './indices'
import { asciiCompare, personName } from './model'
import type { FamilyDocument, ParentKind, Partnership, Person, PersonId } from './model'

export type KinshipStep = { from: PersonId; to: PersonId } & (
  { direction: 'up' | 'down'; edge: ParentEdge } | { direction: 'pair'; episode: Partnership }
)
export interface Relationship {
  label: string
  steps: KinshipStep[]
  detail?: string
}
export interface Kinship extends Relationship {
  others: Relationship[]
}
interface Candidate extends Relationship { priority: number }
interface Ancestor { distance: number; previous?: KinshipStep; first: Set<PersonId> }
type Indices = ReturnType<typeof buildIndices>

const kindOrder: Record<ParentKind, number> = { biological: 0, adoptive: 1, foster: 2 }
const statusOrder: Record<Partnership['status']['state'], number> = { current: 0, separated: 1, divorced: 1, widowed: 2, unknown: 3 }

function gendered(person: Person, female: string, male: string, neutral: string) {
  return person.gender === 'female' ? female : person.gender === 'male' ? male : neutral
}

function parentWord(person: Person, role?: ParentEdge['role']) {
  if (role === 'mother') return 'Mutter'
  if (role === 'father') return 'Vater'
  return gendered(person, 'Mutter', 'Vater', 'Elternteil')
}

function childWord(person: Person) { return gendered(person, 'Tochter', 'Sohn', 'Kind') }
function siblingWord(person: Person) { return gendered(person, 'Schwester', 'Bruder', 'Geschwisterperson') }
function partnerWord(person: Person, married: boolean) {
  return married ? gendered(person, 'Ehefrau', 'Ehemann', 'Eheperson') : gendered(person, 'Partnerin', 'Partner', 'Partnerperson')
}

function prefix(word: string, beginning: string) {
  return beginning + word[0].toLocaleLowerCase('de') + word.slice(1)
}

function parentStep(edge: ParentEdge, direction: 'up' | 'down'): KinshipStep {
  return direction === 'up' ? { direction, edge, from: edge.childId, to: edge.personId }
    : { direction, edge, from: edge.personId, to: edge.childId }
}

function episodeRank(step: KinshipStep) { return step.direction === 'pair' ? statusOrder[step.episode.status.state] : 0 }

function stepId(step: KinshipStep) {
  return step.direction === 'pair' ? step.episode.id : step.edge.unionId
}

function compareSteps(a: KinshipStep, b: KinshipStep) {
  return asciiCompare(a.to, b.to) || asciiCompare(stepId(a), stepId(b)) || asciiCompare(a.direction, b.direction)
}

function compareCandidates(a: Candidate, b: Candidate) {
  return a.priority - b.priority || a.steps.length - b.steps.length
    || a.steps.reduce((sum, step) => sum + episodeRank(step), 0) - b.steps.reduce((sum, step) => sum + episodeRank(step), 0)
    || asciiCompare(a.steps.map(step => [step.to, stepId(step)]).join('|'), b.steps.map(step => [step.to, stepId(step)]).join('|'))
}

function episodeLabel(label: string, episode: Partnership) {
  switch (episode.status.state) {
    case 'separated':
    case 'divorced': return label + ' (ehemalig)'
    case 'widowed': return label + ' (über die verstorbene Person)'
    case 'unknown': return label + ' (Status ungeklärt)'
    default: return label
  }
}

export function stepLabel(step: KinshipStep, person: Person) {
  if (step.direction === 'pair') return episodeLabel(partnerWord(person, step.episode.form === 'marriage'), step.episode)
  const word = step.direction === 'up' ? parentWord(person, step.edge.role) : childWord(person)
  if (step.edge.kind === 'adoptive') return prefix(word, 'Adoptiv')
  if (step.edge.kind === 'foster') return prefix(word, 'Pflege')
  return word
}

function ancestors(start: PersonId, up: (id: PersonId) => KinshipStep[]) {
  const queue = [start]
  const found = new Map<PersonId, Ancestor>([[start, { distance: 0, first: new Set() }]])
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    const node = found.get(id)!
    for (const step of up(id)) {
      const distance = node.distance + 1
      if (!found.has(step.to)) {
        found.set(step.to, { distance, previous: step, first: new Set() })
        queue.push(step.to)
      }
      const parent = found.get(step.to)!
      if (parent.distance === distance) {
        // BFS processes all predecessors in the preceding layer before the parent.
        for (const first of node.distance ? node.first : [step.to]) parent.first.add(first)
      }
    }
  }
  return found
}

function ancestorPath(index: Map<PersonId, Ancestor>, id: PersonId) {
  const steps: KinshipStep[] = []
  for (let step = index.get(id)?.previous; step; step = index.get(step.from)?.previous) steps.push(step)
  return steps.reverse()
}

function collateral(person: Person, a: number, b: number) {
  if (b === 1) {
    if (a === 2) return gendered(person, 'Tante', 'Onkel', 'Geschwisterperson eines Elternteils')
    return gendered(person, 'Ur'.repeat(a - 3) + 'Großtante', 'Ur'.repeat(a - 3) + 'Großonkel',
      'Geschwisterperson eines ' + 'Ur'.repeat(a - 3) + 'Großelternteils')
  }
  if (a === 1) {
    if (b === 2) return gendered(person, 'Nichte', 'Neffe', 'Kind der Geschwisterperson')
    return gendered(person, 'Ur'.repeat(b - 3) + 'Großnichte', 'Ur'.repeat(b - 3) + 'Großneffe',
      'Ur'.repeat(b - 3) + 'Enkelkind der Geschwisterperson')
  }
  const grade = gendered(person, 'Cousine', 'Cousin', 'Cousin/Cousine') + ` ${Math.min(a, b) - 1}. Grades`
  const difference = Math.abs(a - b)
  return difference ? `${grade}, ${difference} ${difference === 1 ? 'Generation' : 'Generationen'} ${a > b ? 'oberhalb' : 'unterhalb'}` : grade
}

export function createKinship(document: Pick<FamilyDocument, 'persons' | 'unions' | 'childLinks'>, focus: PersonId | null) {
  const indices = buildIndices(document)
  const { persons, parentsByChild, childrenByParent, partnershipsByPerson } = indices
  const label = (id: PersonId) => personName(persons.get(id)!)
  const up = (id: PersonId) => (parentsByChild.get(id) ?? []).map(edge => parentStep(edge, 'up')).sort(compareSteps)
  const down = (id: PersonId) => (childrenByParent.get(id) ?? []).map(edge => parentStep(edge, 'down')).sort(compareSteps)
  const paired = (id: PersonId): KinshipStep[] => (partnershipsByPerson.get(id) ?? []).map(episode => ({
    direction: 'pair', from: id, to: episode.partners.find(partner => partner !== id)!, episode,
  }))
  const biologicalUp = (id: PersonId) => up(id).filter(step => step.direction === 'up' && step.edge.kind === 'biological')
  const focusIndex = focus ? ancestors(focus, biologicalUp) : new Map<PersonId, Ancestor>()
  const cache = new Map<PersonId, Kinship>()
  const focusParents = focus ? up(focus) : []
  const biologicalFocusParents = new Set(focus ? biologicalUp(focus).map(step => step.to) : [])
  const focusChildren = focus ? down(focus) : []
  const focusPartners = focus ? paired(focus) : []

  function compute(target: PersonId): Kinship {
    const none = { label: 'Keine bekannte Verbindung', steps: [], others: [] }
    const person = persons.get(target)
    if (!focus || !person || !persons.has(focus)) return none
    if (focus === target) return { label: 'Ich', steps: [], others: [] }

    const candidates: Candidate[] = []
    function add(priority: number, label: string, steps: KinshipStep[], detail?: string) {
      candidates.push({ priority, label, steps, detail })
    }
    const targetParents = up(target)
    const targetChildren = down(target)
    const targetPartners = paired(target)
    for (const step of [...focusParents, ...focusChildren]) {
      if (step.direction !== 'pair' && step.to === target) add(kindOrder[step.edge.kind], stepLabel(step, person), [step])
    }
    for (const step of focusPartners) if (step.to === target) add(3, stepLabel(step, person), [step])

    const siblings = focusParents.flatMap(left => targetParents.filter(right => left.to === right.to)
      .map(right => [left, right] as const))
    const biologicalTargetParents = new Set(biologicalUp(target).map(step => step.to))
    const shared = [...biologicalFocusParents].filter(id => biologicalTargetParents.has(id)).length
    const complete = persons.get(focus)!.biologicalParentsComplete && person.biologicalParentsComplete
    const full = complete && shared === biologicalFocusParents.size && shared === biologicalTargetParents.size
    const half = complete && shared === 1 && biologicalFocusParents.size === 2 && biologicalTargetParents.size === 2
    for (const [left, right] of siblings) {
      if (left.direction === 'pair' || right.direction === 'pair') continue
      const path = [left, parentStep(right.edge, 'down')]
      if (left.edge.kind === 'adoptive' || right.edge.kind === 'adoptive') add(4, prefix(siblingWord(person), 'Adoptiv'), path)
      if (left.edge.kind === 'foster' || right.edge.kind === 'foster') add(4, prefix(siblingWord(person), 'Pflege'), path)
      if (left.edge.kind !== 'biological' || right.edge.kind !== 'biological') continue
      add(4, half ? prefix(siblingWord(person), 'Halb') : siblingWord(person), path,
        full || half ? undefined : 'Weitere Elternschaft ungeklärt')
    }

    const targetIndex = ancestors(target, biologicalUp)
    const aDirect = focusIndex.get(target)?.distance
    const bDirect = targetIndex.get(focus)?.distance
    if (aDirect && aDirect > 1) add(5, 'Ur'.repeat(aDirect - 2) + gendered(person, 'Großmutter', 'Großvater', 'Großelternteil'), ancestorPath(focusIndex, target))
    if (bDirect && bDirect > 1) add(5, 'Ur'.repeat(bDirect - 2) + gendered(person, 'Enkelin', 'Enkel', 'Enkelkind'),
      ancestorPath(targetIndex, focus).reverse().map(reverse))

    function viaEpisode(word: string, steps: KinshipStep[]) {
      if (new Set([focus, ...steps.map(step => step.to)]).size !== steps.length + 1) return
      const episode = steps.find(step => step.direction === 'pair')!
      if (episode.direction === 'pair') add(6, episodeLabel(word, episode.episode), steps)
    }
    for (const step of focusParents) {
      for (const pair of paired(step.to)) {
        if (pair.to === target && !focusParents.some(parent => parent.to === target)) viaEpisode(prefix(parentWord(person), 'Stief'), [step, pair])
        if (!siblings.length) for (const child of targetParents) {
          if (child.to === pair.to) viaEpisode(prefix(siblingWord(person), 'Stief'), [step, pair, reverse(child)])
        }
      }
    }
    for (const pair of focusPartners) {
      if (!focusChildren.some(child => child.to === target)) {
        for (const parent of targetParents) if (parent.to === pair.to) viaEpisode(prefix(childWord(person), 'Stief'), [pair, reverse(parent)])
      }
      for (const child of targetChildren) if (child.to === pair.to && pair.direction === 'pair' && pair.episode.form === 'marriage') {
        viaEpisode(prefix(parentWord(person, child.direction === 'down' ? child.edge.role : undefined), 'Schwieger'), [pair, reverse(child)])
      }
    }
    for (const child of focusChildren) for (const pair of targetPartners) {
      if (child.to === pair.to && pair.direction === 'pair' && pair.episode.form === 'marriage') {
        viaEpisode(gendered(person, 'Schwiegertochter', 'Schwiegersohn', 'Schwiegerkind'), [child, reverse(pair)])
      }
    }

    if (!aDirect && !bDirect) {
      const common = [...focusIndex].flatMap(([id, left]) => {
        const right = targetIndex.get(id)
        return right ? [{ id, a: left.distance, b: right.distance, first: left.first }] : []
      }).sort((a, b) => a.a + a.b - b.a - b.b || Math.max(a.a, a.b) - Math.max(b.a, b.b) || asciiCompare(a.id, b.id))
      const best = common[0]
      if (best && (best.a > 1 || best.b > 1)) {
        const tied = common.filter(row => row.a + row.b === best.a + best.b && Math.max(row.a, row.b) === Math.max(best.a, best.b))
        const first = [...new Set(tied.flatMap(row => [...row.first]))].sort(asciiCompare)
        const firstRoles = new Set(biologicalUp(focus).flatMap(step => step.to === first[0] && step.direction === 'up' ? [step.edge.role] : []))
        const side = first.length === 1
          ? firstRoles.size === 1 && firstRoles.has('mother') ? ' mütterlicherseits'
            : firstRoles.size === 1 && firstRoles.has('father') ? ' väterlicherseits' : ` über ${label(first[0])}`
          : ''
        const detail = first.length > 1 ? `Über ${first.map(label).join(' und ')}` : undefined
        const seen = new Set<string>()
        for (const {id, a, b} of tied) {
          const name = collateral(person, a, b) + side
          if (seen.has(name)) continue
          seen.add(name)
          add(7, name, [...ancestorPath(focusIndex, id), ...ancestorPath(targetIndex, id).reverse().map(reverse)], detail)
        }
      }
    }

    if (!candidates.length) {
      const path = shortestPath(focus, target, id => [...up(id), ...down(id), ...paired(id)].sort(compareSteps))
      if (path) add(8, ['Ich', ...path.map(step => `${stepLabel(step, persons.get(step.to)!)} ${label(step.to)}`)].join(' → '), path)
    }
    candidates.sort(compareCandidates)
    const unique = new Map<string, Relationship>()
    for (const { priority: _, ...result } of candidates) if (!unique.has(result.label)) unique.set(result.label, result)
    const [main, ...others] = unique.values()
    return main ? { ...main, others } : none
  }

  return (target: PersonId) => {
    if (!cache.has(target)) cache.set(target, compute(target))
    return cache.get(target)!
  }
}

function reverse(step: KinshipStep): KinshipStep {
  if (step.direction === 'pair') return { ...step, to: step.from, from: step.to }
  return parentStep(step.edge, step.direction === 'up' ? 'down' : 'up')
}

function shortestPath(from: PersonId, to: PersonId, neighbours: (id: PersonId) => KinshipStep[]) {
  const queue = [from]
  const previous = new Map<PersonId, KinshipStep | undefined>([[from, undefined]])
  for (let i = 0; i < queue.length && !previous.has(to); i++) {
    for (const step of neighbours(queue[i])) {
      if (previous.has(step.to)) continue
      previous.set(step.to, step)
      queue.push(step.to)
    }
  }
  if (!previous.has(to)) return undefined
  const steps: KinshipStep[] = []
  for (let step = previous.get(to); step; step = previous.get(step.from)) steps.push(step)
  return steps.reverse()
}
