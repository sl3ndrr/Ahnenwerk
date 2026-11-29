import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import { demoDocument } from '../domain/demo'
import type { ChildLink, FamilyDocument, LocalMeta, Person, PersonId, Portrait, Union, UnionId } from '../domain/model'
import { localMetaSchema, validateDocument } from '../domain/schema'

type StoredPortrait = Omit<Portrait, 'base64'> & { blob: Blob }

interface AhnenwerkDb extends DBSchema {
  meta: { key: 'active'; value: LocalMeta }
  persons: { key: PersonId; value: Person }
  unions: { key: UnionId; value: Union }
  childLinks: { key: [UnionId, PersonId]; value: ChildLink }
  portraits: { key: PersonId; value: StoredPortrait }
}

const stores = ['meta', 'persons', 'unions', 'childLinks', 'portraits'] as const

export interface FamilyDraft {
  document: FamilyDocument
  pristineDemo: boolean
}

export interface SavedFamily extends FamilyDraft {
  revision: number
}

export type FamilyDb = IDBPDatabase<AhnenwerkDb>

export class RevisionConflict extends Error {
  constructor() {
    super('Der Stammbaum wurde in einem anderen Tab geändert.')
    this.name = 'RevisionConflict'
  }
}

export function openFamilyDb(onVersionChange: () => void): Promise<FamilyDb> {
  const connection = openDB<AhnenwerkDb>('ahnenwerk', 1, {
    upgrade(db) {
      db.createObjectStore('meta', { keyPath: 'key' })
      db.createObjectStore('persons', { keyPath: 'id' })
      db.createObjectStore('unions', { keyPath: 'id' })
      db.createObjectStore('childLinks', { keyPath: ['unionId', 'childId'] })
      db.createObjectStore('portraits', { keyPath: 'personId' })
    },
    blocking() {
      void connection.then(db => db.close())
      onVersionChange()
    },
  })
  return connection
}

function metaFor(draft: SavedFamily): LocalMeta {
  const { schemaVersion, title, focusId } = draft.document
  return { key: 'active', schemaVersion, title, focusId, revision: draft.revision, pristineDemo: draft.pristineDemo }
}

function portraitForStore({ base64, ...portrait }: Portrait): StoredPortrait {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  return { ...portrait, blob: new Blob([bytes], { type: portrait.mime }) }
}

async function portraitFromStore({ blob, ...portrait }: StoredPortrait): Promise<Portrait> {
  if (!(blob instanceof Blob) || blob.type !== 'image/jpeg' || blob.size > 32768) {
    throw new Error(`Porträt ${portrait.personId} konnte nicht gelesen werden.`)
  }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { ...portrait, base64: btoa(String.fromCharCode(...bytes)) }
}

export async function loadFamily(db: FamilyDb): Promise<SavedFamily> {
  // Reading and seeding under one write lock lets two first-start tabs share the same seed.
  const tx = db.transaction(stores, 'readwrite')
  try {
    const record = await tx.objectStore('meta').get('active')
    if (record === undefined) {
      const document = demoDocument()
      const saved = { document, pristineDemo: true, revision: 0 }
      await Promise.all([
        ...document.persons.map(person => tx.objectStore('persons').put(person)),
        ...document.unions.map(union => tx.objectStore('unions').put(union)),
        ...document.childLinks.map(link => tx.objectStore('childLinks').put(link)),
        ...document.portraits.map(portrait => tx.objectStore('portraits').put(portraitForStore(portrait))),
        tx.objectStore('meta').put(metaFor(saved)), tx.done,
      ])
      return saved
    }

    const meta = localMetaSchema.parse(record)
    const [persons, unions, childLinks, storedPortraits] = await Promise.all([
      tx.objectStore('persons').getAll(), tx.objectStore('unions').getAll(),
      tx.objectStore('childLinks').getAll(), tx.objectStore('portraits').getAll(), tx.done,
    ])
    const portraits = await Promise.all(storedPortraits.map(portraitFromStore))
    const { schemaVersion, title, focusId, pristineDemo, revision } = meta
    const document = validateDocument({ format: 'ahnenwerk', schemaVersion, title, focusId, persons, unions, childLinks, portraits })
    return { document, pristineDemo, revision }
  } catch (error) {
    await abortTransaction(tx)
    throw error
  }
}

async function abortTransaction(tx: { abort: () => void; done: Promise<void> }): Promise<void> {
  try {
    tx.abort()
  } catch {
    // The transaction may already have committed or aborted.
  }
  await tx.done.catch(() => undefined)
}

function writeChanges<Row, Key>(
  previous: Row[], next: Row[], key: (row: Row) => Key,
  put: (row: Row) => Promise<unknown>, remove: (key: Key) => Promise<unknown>,
): Promise<unknown>[] {
  if (previous === next) return []
  const oldRows = new Map(previous.map(row => [JSON.stringify(key(row)), row]))
  const writes: Promise<unknown>[] = []
  for (const row of next) {
    const id = JSON.stringify(key(row))
    const old = oldRows.get(id)
    if (old !== row && (old === undefined || JSON.stringify(old) !== JSON.stringify(row))) writes.push(put(row))
    oldRows.delete(id)
  }
  for (const row of oldRows.values()) writes.push(remove(key(row)))
  return writes
}

export async function saveFamily(db: FamilyDb, previous: SavedFamily, draft: FamilyDraft): Promise<SavedFamily> {
  const tx = db.transaction(stores, 'readwrite')
  try {
    const meta = tx.objectStore('meta')
    const current = await meta.get('active')
    if (current?.revision !== previous.revision) throw new RevisionConflict()
    const saved = { ...draft, revision: previous.revision + 1 }
    const before = previous.document
    const after = draft.document
    const persons = tx.objectStore('persons')
    const unions = tx.objectStore('unions')
    const links = tx.objectStore('childLinks')
    const portraits = tx.objectStore('portraits')

    await Promise.all([
      ...writeChanges(before.persons, after.persons, row => row.id, row => persons.put(row), key => persons.delete(key)),
      ...writeChanges(before.unions, after.unions, row => row.id, row => unions.put(row), key => unions.delete(key)),
      ...writeChanges(before.childLinks, after.childLinks, row => [row.unionId, row.childId] as [UnionId, PersonId],
        row => links.put(row), key => links.delete(key)),
      ...writeChanges(before.portraits, after.portraits, row => row.personId,
        row => portraits.put(portraitForStore(row)), key => portraits.delete(key)),
      meta.put(metaFor(saved)), tx.done,
    ])
    return saved
  } catch (error) {
    await abortTransaction(tx)
    throw error
  }
}
