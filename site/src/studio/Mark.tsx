import type { Group } from './api'

/** The sign of a state: a colour and a shape, so that neither is needed alone. A ring means "on the site now". */
export function Mark({ group, live, phone }: { group: Group; live?: boolean; phone?: boolean }) {
  // The outline of a phone, with the same colours and signs in it.
  if (phone)
    return (
      <svg className={`mark ${group}`} viewBox='0 0 24 24' aria-hidden>
        <rect x='6' y='3.4' width='12' height='17.2' rx='3' />
        {group === 'redo' && <path className='sign' d='M12 8.8 15.2 12 12 15.2 8.8 12z' />}
        {group === 'keep' && <path className='sign' d='M8.7 12.2l2.4 2.4 4.3-5' />}
        {group === 'out' && <path className='sign' d='M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2' />}
      </svg>
    )
  return (
    <svg className={`mark ${group}`} viewBox='0 0 24 24' aria-hidden>
      {live && <circle className='live' cx='12' cy='12' r='10.4' />}
      {group === 'look' && <circle cx='12' cy='12' r='7' />}
      {group === 'redo' && <path d='M12 4.2 19.8 12 12 19.8 4.2 12z' />}
      {group === 'keep' && <><circle cx='12' cy='12' r='7' /><path className='sign' d='M8.7 12.2l2.4 2.4 4.3-5' /></>}
      {group === 'out' && <><circle cx='12' cy='12' r='7' /><path className='sign' d='M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2' /></>}
      {group === 'later' && <circle className='hollow' cx='12' cy='12' r='5.6' />}
      {group === 'phone' && <rect x='7.4' y='5.4' width='9.2' height='13.2' rx='2.4' />}
    </svg>
  )
}
