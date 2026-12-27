import { timeZoneAt } from '../config'
import type { World } from '../journey'
import { rigRef } from '../world/Scene'
import { arrivalOf } from './words'

const dates = (tz: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz })

/** Shown for a few seconds where the path comes to the city it leads to, like the title of a day. */
export function Arrival({ world }: { world: World }) {
  const { stage, km } = arrivalOf(world)!
  const s = world.route.stages[stage]
  const { place, title } = world.words.arrival!
  return (
    <div className='title arrival'>
      <p>{place}</p>
      <h2>{title}</h2>
      <p>{dates(timeZoneAt(s.coordinates[0][1])).format(new Date(s.end))}, {Math.round(km)} km on foot</p>
    </div>
  )
}

/** Only addresses of pages and of mail: the file is written by hand. */
const LINK = /^(https?:\/\/|mailto:)/

/** The end of the walk, over the whole route: its numbers, what Dan may want to say (data/words.json), and where to go from here. */
export function End({ world }: { world: World }) {
  const { route, names, journey, words, places } = world
  const [first, last] = [route.stages[0], route.stages[route.stages.length - 1]]
  const [from, to] = [names[first.id]?.from, names[last.id]?.to]
  const { closing, contact } = words
  return (
    <section className='ended'>
      <div>
        <h2>{from && to ? `${from} to ${to}` : journey.title}</h2>
        <p>{dates(timeZoneAt(last.coordinates[0][1])).formatRange(new Date(first.start), new Date(last.end))}</p>
      </div>
      <div>
        <dl>
          <div><dt>On foot</dt><dd>{Math.round(route.km[route.km.length - 1])} km</dd></div>
          <div><dt>Days of walking</dt><dd>{route.stages.length}</dd></div>
          <div><dt>Places scanned</dt><dd>{places.filter((p) => p.splat).length}</dd></div>
        </dl>
        {closing && <p className='closing'>{closing}</p>}
        {contact?.text && LINK.test(contact.link) && <p className='contact'><a href={contact.link}>{contact.text}</a></p>}
        <div className='acts'>
          <button className='primary' onClick={() => rigRef.current?.jump(0)}>Walk again from the start</button>
          <button className='watch' onClick={() => rigRef.current?.toOverview()}>Whole route</button>
        </div>
      </div>
    </section>
  )
}
