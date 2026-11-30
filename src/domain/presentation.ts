import type { FamilyDate, Gender, ParentKind, ParentRole, Partnership, Person } from './model'

export const genders: Record<Gender, string> = { unknown: 'Offen', female: 'Weiblich', male: 'Männlich', diverse: 'Divers' }
export const kinds: Record<ParentKind, string> = { biological: 'Biologisch', adoptive: 'Adoptiv', foster: 'Pflege' }
export const roles: Record<ParentRole, string> = { mother: 'Mutter', father: 'Vater', parent: 'Elternteil' }
export const statuses: Record<Partnership['status']['state'], string> = {
  current: 'Aktuell', separated: 'Getrennt', divorced: 'Geschieden', widowed: 'Verwitwet', unknown: 'Unbekannt',
}
export const forms: Record<Partnership['form'], string> = { marriage: 'Ehe', partnership: 'Partnerschaft' }

export function dateYear(date: FamilyDate | null): string {
  if (!date) return ''
  if (date.precision === 'day') return String(Number(date.iso.slice(0, 4)))
  return date.precision === 'circa' ? `ca. ${date.year}` : String(date.year)
}

export function dateText(date: FamilyDate | null): string {
  if (date?.precision !== 'day') return dateYear(date)
  const [year, month, day] = date.iso.split('-')
  return `${day}.${month}.${year}`
}

export function dateInput(date: FamilyDate | null): string {
  return date?.precision === 'day' ? date.iso : dateYear(date)
}

export function initials(person: Person): string {
  return [person.givenName, person.familyName].map(name => [...name.trim()][0] ?? '').join('').toLocaleUpperCase('de') || '?'
}

export function lifeYears(person: Person): string {
  const birth = dateYear(person.birth.date)
  const death = dateYear(person.death.date)
  return death || person.deceased ? `${birth || '?'} – ${death || '?'}` : birth ? `* ${birth}` : 'Lebensdaten offen'
}

export function searchText(value: string): string {
  return value.toLocaleLowerCase('de').normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('ß', 'ss')
}
