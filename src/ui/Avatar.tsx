import type { Person, Portrait } from '../domain/model'
import { initials } from '../domain/presentation'
import { portraitUrl } from '../storage/photo'

export function Avatar({ person, portrait, large = false }: { person: Person; portrait?: Portrait; large?: boolean }) {
  return <span className={large ? 'avatar avatar-large' : 'avatar'} data-gender={person.gender} aria-hidden="true">
    {portrait ? <img alt="" src={portraitUrl(portrait)} /> : initials(person)}
  </span>
}
