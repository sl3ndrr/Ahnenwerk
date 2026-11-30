import type { FamilyDate } from '../domain/model'
import { familyDateSchema } from '../domain/schema'

export function parseDateInput(input: string, label: string): FamilyDate | null {
  const value = input.trim()
  if (!value) return null
  const approximate = /^ca\.\s*(\d{1,4})$/i.exec(value)
  const localDay = /^(\d{1,2})\.(\d{1,2})\.(\d{1,4})$/.exec(value)
  const iso = localDay
    ? `${localDay[3].padStart(4, '0')}-${localDay[2].padStart(2, '0')}-${localDay[1].padStart(2, '0')}` : value
  const candidate = approximate ? { precision: 'circa', year: Number(approximate[1]) }
    : /^\d{1,4}$/.test(value) ? { precision: 'year', year: Number(value) } : { precision: 'day', iso }
  const result = familyDateSchema.safeParse(candidate)
  if (!result.success) throw new Error(`${label}: Gültiges Datum, Jahr oder ca. Jahr eingeben.`)
  return result.data
}
