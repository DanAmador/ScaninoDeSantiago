import './studio.css'

// Everything of the studio hangs on this class. scripts/check-public.mjs looks for its name, so keep it.
document.body.classList.add('camino-studio')

export { prepare } from './world'
export { default } from './Studio'
