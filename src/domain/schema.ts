import { z } from 'zod'
import { asciiCompare, personName } from './model'
import type { FamilyDocument, LocalMeta, ParentKind, PersonId, Portrait, UnionId } from './model'
import { buildIndices } from './indices'

const personId = z.custom<PersonId>(value => typeof value === 'string' && value.startsWith('p_') && value.length > 2, 'Ungültige Personen-ID')
const unionId = z.custom<UnionId>(value => typeof value === 'string' && value.startsWith('u_') && value.length > 2, 'Ungültige Verbindungs-ID')

function gregorianDay(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.length !== 10) return false
  const [year, month, day] = iso.split('-').map(Number)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= monthLengths[month - 1]
}

export const familyDateSchema = z.discriminatedUnion('precision', [
  z.strictObject({ precision: z.literal('day'), iso: z.string().refine(gregorianDay, 'Ungültiges Kalenderdatum') }),
  z.strictObject({ precision: z.enum(['year', 'circa']), year: z.number().int().min(1).max(9999) }),
])

const lifeEvent = z.strictObject({ date: familyDateSchema.nullable(), place: z.string() })

const person = z.strictObject({
  id: personId,
  givenName: z.string(), familyName: z.string(), birthName: z.string(),
  gender: z.enum(['female', 'male', 'diverse', 'unknown']),
  birth: lifeEvent, death: lifeEvent, deceased: z.boolean(),
  occupation: z.string(), biographyMd: z.string(), notesMd: z.string(),
  extra: z.array(z.strictObject({ key: z.string(), value: z.string() })),
  biologicalParentsComplete: z.boolean(),
})

const parentage = z.strictObject({
  id: unionId, type: z.literal('parentage'),
  parents: z.array(z.strictObject({
    personId: personId.nullable(), kind: z.enum(['biological', 'adoptive', 'foster']),
    role: z.enum(['mother', 'father', 'parent']),
  })),
})

const partnership = z.strictObject({
  id: unionId, type: z.literal('partnership'), partners: z.tuple([personId, personId]),
  form: z.enum(['marriage', 'partnership']),
  status: z.discriminatedUnion('state', [
    z.strictObject({ state: z.enum(['current', 'separated', 'divorced', 'unknown']) }),
    z.strictObject({ state: z.literal('widowed'), deceasedId: personId }),
  ]),
  start: familyDateSchema.nullable(), end: familyDateSchema.nullable(),
})

const portrait: z.ZodType<Portrait> = z.strictObject({
  personId, mime: z.literal('image/jpeg'),
  width: z.number().int().min(1).max(320), height: z.number().int().min(1).max(320),
  base64: z.string().min(4).max(4 * Math.ceil(32768 / 3)),
}).refine(value => value.width === value.height, { path: ['height'], message: 'Das Porträt muss quadratisch sein' })

const documentShape: z.ZodType<FamilyDocument> = z.strictObject({
  format: z.literal('ahnenwerk'), schemaVersion: z.literal(1), title: z.string(), focusId: personId.nullable(),
  persons: z.array(person), unions: z.array(z.discriminatedUnion('type', [parentage, partnership])),
  childLinks: z.array(z.strictObject({ unionId, childId: personId })), portraits: z.array(portrait),
})

export const localMetaSchema: z.ZodType<LocalMeta> = z.strictObject({
  key: z.literal('active'), schemaVersion: z.literal(1), title: z.string(), focusId: personId.nullable(),
  revision: z.number().int().min(0), pristineDemo: z.boolean(),
})

export const documentByteLimit = 64 * 1024 * 1024
const encoder = new TextEncoder()

function jsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).byteLength
}

const rowSizes = new WeakMap<object, number>()

// Commands preserve unchanged rows by reference. Only new rows need UTF-8 encoding.
function tableBytes(rows: object[]): number {
  let bytes = Math.max(0, rows.length - 1)
  for (const row of rows) {
    let size = rowSizes.get(row)
    if (size === undefined) {
      size = jsonBytes(row)
      rowSizes.set(row, size)
    }
    bytes += size
  }
  return bytes
}

export function documentBytes(document: FamilyDocument): number {
  const { persons, unions, childLinks, portraits, ...header } = document
  return jsonBytes({ ...header, persons: [], unions: [], childLinks: [], portraits: [] })
    + tableBytes(persons) + tableBytes(unions) + tableBytes(childLinks) + tableBytes(portraits)
}

export class DocumentError extends Error {
  constructor(public readonly field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'DocumentError'
  }
}

function requireRule(condition: unknown, field: string, message: string): asserts condition {
  if (!condition) throw new DocumentError(field, message)
}

function addUnique<T>(set: Set<T>, key: T, field: string, message: string): void {
  requireRule(!set.has(key), field, message)
  set.add(key)
}

const kindLabels: Record<ParentKind, string> = { biological: 'biologisch', adoptive: 'adoptiv', foster: 'Pflege' }

function assertAcyclic(document: FamilyDocument): void {
  const { persons, parentsByChild, childrenByParent } = buildIndices(document)
  const sortedIds = [...persons.keys()].sort(asciiCompare)
  const indegree = new Map(sortedIds.map(id => [id, new Set(parentsByChild.get(id)?.map(edge => edge.personId)).size]))
  const queue = sortedIds.filter(id => indegree.get(id) === 0)

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const children = new Set(childrenByParent.get(queue[cursor])?.map(edge => edge.childId))
    for (const child of children) {
      const remaining = indegree.get(child)! - 1
      indegree.set(child, remaining)
      if (remaining === 0) queue.push(child)
    }
  }

  if (queue.length === sortedIds.length) return

  // A remaining vertex can be downstream of a cycle. Follow remaining parents until an actual cycle repeats.
  let child = sortedIds.find(id => indegree.get(id)! > 0)!
  const seen = new Set<PersonId>()
  while (!seen.has(child)) {
    seen.add(child)
    child = parentsByChild.get(child)!.find(edge => indegree.get(edge.personId)! > 0)!.personId
  }
  const edge = parentsByChild.get(child)!.find(candidate => indegree.get(candidate.personId)! > 0)!
  throw new DocumentError(`childLinks[${edge.unionId},${edge.childId}]`,
    `Abstammungszyklus bei ${personName(persons.get(edge.personId)!)} (${edge.personId}) → ${personName(persons.get(edge.childId)!)} (${edge.childId}, ${kindLabels[edge.kind]}).`)
}

function assertFamilyRules(document: FamilyDocument): void {
  const personIds = new Set<PersonId>()
  for (const person of document.persons) {
    const field = `persons[${person.id}]`
    addUnique(personIds, person.id, field, 'Personen-ID ist mehrfach vergeben')
    const birth = person.birth.date
    const death = person.death.date
    requireRule(birth?.precision !== 'day' || death?.precision !== 'day' || birth.iso <= death.iso,
      `${field}.death.date`, 'Sterbedatum liegt vor dem Geburtsdatum')
    requireRule(person.deceased || (!death && !person.death.place.trim()),
      `${field}.deceased`, 'Sterbedatum oder Sterbeort setzt voraus, dass die Person als verstorben erfasst ist')
    const keys = new Set<string>()
    for (const { key } of person.extra) addUnique(keys, key, `${field}.extra`, `Doppelter Feldschlüssel „${key}“`)
  }
  requireRule(document.focusId === null || personIds.has(document.focusId), 'focusId', 'Fokusperson fehlt')

  const persons = new Map(document.persons.map(person => [person.id, person]))
  const unionIds = new Set<UnionId>()
  const parentUnions = new Map(document.unions.flatMap(union => union.type === 'parentage' ? [[union.id, union] as const] : []))
  for (const union of document.unions) {
    const field = `unions[${union.id}]`
    addUnique(unionIds, union.id, field, 'Verbindungs-ID ist mehrfach vergeben')
    if (union.type === 'parentage') {
      requireRule(union.parents.some(slot => slot.personId !== null), `${field}.parents`, 'Mindestens ein bekannter Elternteil ist erforderlich')
      for (const [index, slot] of union.parents.entries()) {
        requireRule(slot.personId === null || personIds.has(slot.personId), `${field}.parents[${index}].personId`, `Elternperson ${slot.personId} fehlt`)
      }
      continue
    }
    const [first, second] = union.partners
    requireRule(first !== second, `${field}.partners`, 'Eine Partnerschaft braucht zwei verschiedene Personen')
    requireRule(personIds.has(first) && personIds.has(second), `${field}.partners`, `Partnerperson ${personIds.has(first) ? second : first} fehlt`)
    const { status, form, end } = union
    requireRule(status.state !== 'divorced' || form === 'marriage', `${field}.status`, 'Eine Scheidung setzt eine Ehe voraus')
    requireRule(status.state !== 'current' || end === null, `${field}.end`, 'Eine aktuelle Episode darf kein Ende haben')
    if (status.state === 'widowed') {
      const deceasedId = status.deceasedId
      requireRule(union.partners.includes(deceasedId) && persons.get(deceasedId)?.deceased,
        `${field}.status.deceasedId`, 'Die verstorbene Person muss zur Partnerschaft gehören und als verstorben erfasst sein')
    }
  }

  const usedUnions = new Set<UnionId>()
  const childLinks = new Set<string>()
  const facts = new Set<string>()
  for (const { unionId, childId } of document.childLinks) {
    const field = `childLinks[${unionId},${childId}]`
    addUnique(childLinks, JSON.stringify([unionId, childId]), field, 'Kindverknüpfung ist doppelt')
    const child = persons.get(childId)
    const union = parentUnions.get(unionId)
    requireRule(child, field, `Kind ${childId} fehlt`)
    requireRule(union, field, `Eltern-Union ${unionId} fehlt`)
    usedUnions.add(unionId)
    for (const slot of union.parents) {
      if (slot.personId === null) {
        requireRule(slot.kind !== 'biological' || !child.biologicalParentsComplete, field,
          'Ein unbekannter biologischer Elternteil schließt vollständige Elternangaben aus')
        continue
      }
      requireRule(slot.personId !== childId, field, `Person ${childId} darf kein eigener Elternteil sein`)
      addUnique(facts, JSON.stringify([slot.personId, childId, slot.kind]), field,
        `Elternbeziehung ${slot.personId} → ${childId} (${kindLabels[slot.kind]}) ist doppelt`)
    }
  }
  for (const id of parentUnions.keys()) requireRule(usedUnions.has(id), `unions[${id}]`, 'Eltern-Union hat kein Kind')

  const portraitIds = new Set<PersonId>()
  for (const { personId } of document.portraits) {
    const field = `portraits[${personId}]`
    addUnique(portraitIds, personId, field, 'Person hat mehrere Porträts')
    requireRule(personIds.has(personId), field, 'Person zum Porträt fehlt')
  }
  assertAcyclic(document)
}

function parseShape(value: unknown): FamilyDocument {
  const result = documentShape.safeParse(value)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new DocumentError(issue.path.join('.') || 'Dokument', issue.message)
  }
  return result.data
}

function assertDocumentRules(document: FamilyDocument): void {
  assertFamilyRules(document)
  requireRule(documentBytes(document) <= documentByteLimit, 'Dokument', 'Der Stammbaum überschreitet 64 MiB')
}

export function validateDocument(value: unknown): FamilyDocument {
  const version = typeof value === 'object' && value !== null && 'schemaVersion' in value ? value.schemaVersion : undefined
  requireRule(version === 1, 'schemaVersion', version === undefined ? 'Dokumentversion fehlt' : 'Diese Dokumentversion wird nicht unterstützt')
  const document = parseShape(value)
  assertDocumentRules(document)
  return document
}

export function validateCandidate(document: FamilyDocument): void {
  parseShape(document)
  assertDocumentRules(document)
}
