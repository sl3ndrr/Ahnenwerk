import { asciiCompare } from '../domain/model'
import type { FamilyDocument } from '../domain/model'
import { DocumentError, documentByteLimit, validateDocument } from '../domain/schema'
import { verifyPortrait } from './photo'

export async function readBackup(file: Blob): Promise<FamilyDocument> {
  if (file.size > documentByteLimit) throw new DocumentError('Datei', 'Das Backup überschreitet 64 MiB')
  const bytes = await file.arrayBuffer()
  let json: unknown
  let decoded: string
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new DocumentError('Datei', 'Das Backup enthält ungültiges UTF-8') }
  try { json = JSON.parse(decoded) }
  catch { throw new DocumentError('Datei', 'Das Backup enthält ungültiges JSON') }
  const document = validateDocument(json)
  for (const portrait of document.portraits) await verifyPortrait(portrait)
  return document
}

export function backupJson(document: FamilyDocument): string {
  return JSON.stringify({
    ...document,
    persons: [...document.persons].sort((a, b) => asciiCompare(a.id, b.id)),
    unions: [...document.unions].sort((a, b) => asciiCompare(a.id, b.id)),
    childLinks: [...document.childLinks].sort((a, b) => asciiCompare(a.unionId, b.unionId) || asciiCompare(a.childId, b.childId)),
    portraits: [...document.portraits].sort((a, b) => asciiCompare(a.personId, b.personId)),
  })
}

export function downloadBackup(family: FamilyDocument, filename = 'ahnenwerk-backup.json'): void {
  const url = URL.createObjectURL(new Blob([backupJson(family)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
