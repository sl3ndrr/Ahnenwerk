import { describe, expect, it } from 'vitest'
import { demoDocument } from '../src/domain/demo'
import { documentByteLimit } from '../src/domain/schema'
import { backupJson, readBackup } from '../src/storage/backup'

describe('JSON-Datensicherung', () => {
  it('prüft die Eingabegröße vor dem Lesen', async () => {
    const unreadable = { size: documentByteLimit + 1 } as Blob
    await expect(readBackup(unreadable)).rejects.toThrow('64 MiB')
  })

  it('meldet ungültiges UTF-8 und JSON getrennt', async () => {
    await expect(readBackup(new Blob([new Uint8Array([0xff])]))).rejects.toThrow('UTF-8')
    await expect(readBackup(new Blob(['{']))).rejects.toThrow('JSON')
  })

  it('sichert alle Tabellen in stabiler Reihenfolge und bewahrt Umlaute', async () => {
    const document = { ...demoDocument(), title: 'Äste und Zweige' }
    const json = backupJson(document)
    expect(await readBackup(new Blob([json]))).toEqual(JSON.parse(json))
    expect(backupJson({ ...document, persons: [...document.persons].reverse() })).toBe(json)
  })
})
