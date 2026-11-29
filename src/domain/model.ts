export type PersonId = `p_${string}`
export type UnionId = `u_${string}`
export type Gender = 'female' | 'male' | 'diverse' | 'unknown'
export type ParentKind = 'biological' | 'adoptive' | 'foster'
export type ParentRole = 'mother' | 'father' | 'parent'

export type FamilyDate =
  | { precision: 'day'; iso: string }
  | { precision: 'year' | 'circa'; year: number }

export interface LifeEvent {
  date: FamilyDate | null
  place: string
}

export interface ExtraField {
  key: string
  value: string
}

export interface Person {
  id: PersonId
  givenName: string
  familyName: string
  birthName: string
  gender: Gender
  birth: LifeEvent
  death: LifeEvent
  deceased: boolean
  occupation: string
  biographyMd: string
  notesMd: string
  extra: ExtraField[]
  biologicalParentsComplete: boolean
}

export interface ParentSlot {
  personId: PersonId | null
  kind: ParentKind
  role: ParentRole
}

export interface ParentUnion {
  id: UnionId
  type: 'parentage'
  parents: ParentSlot[]
}

export type PartnershipStatus =
  | { state: 'current' | 'separated' | 'divorced' | 'unknown' }
  | { state: 'widowed'; deceasedId: PersonId }

export interface Partnership {
  id: UnionId
  type: 'partnership'
  partners: [PersonId, PersonId]
  form: 'marriage' | 'partnership'
  status: PartnershipStatus
  start: FamilyDate | null
  end: FamilyDate | null
}

export type Union = ParentUnion | Partnership

export interface ChildLink {
  unionId: UnionId
  childId: PersonId
}

export interface Portrait {
  personId: PersonId
  mime: 'image/jpeg'
  width: number
  height: number
  base64: string
}

export interface FamilyDocument {
  format: 'ahnenwerk'
  schemaVersion: 1
  title: string
  focusId: PersonId | null
  persons: Person[]
  unions: Union[]
  childLinks: ChildLink[]
  portraits: Portrait[]
}

export interface LocalMeta {
  key: 'active'
  schemaVersion: 1
  title: string
  focusId: PersonId | null
  revision: number
  pristineDemo: boolean
}

export function asciiCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export function personName(person: Person): string {
  return [person.givenName.trim(), person.familyName.trim()].filter(Boolean).join(' ') || 'Unbekannt'
}

export function emptyDocument(): FamilyDocument {
  return {
    format: 'ahnenwerk', schemaVersion: 1, title: 'Mein Stammbaum', focusId: null,
    persons: [], unions: [], childLinks: [], portraits: [],
  }
}

export function newPerson(givenName: string, familyName: string, id: PersonId = `p_${crypto.randomUUID()}`): Person {
  return {
    id, givenName, familyName, birthName: '', gender: 'unknown',
    birth: { date: null, place: '' }, death: { date: null, place: '' }, deceased: false,
    occupation: '', biographyMd: '', notesMd: '', extra: [], biologicalParentsComplete: false,
  }
}
