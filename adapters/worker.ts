import { isolateSpray } from './geometry'
import { SPRAY_CELL_PIXELS } from '../src/pgmaps/treeSprays'
import { loadModel, checkedBytes } from '../src/bank'
export { splitMesh } from './geometry'

const q = new URLSearchParams(location.search)
const base = new URL('../bank/', location.href)
async function fetchShared() {
  const model = await loadModel(base, q.get('drawing')!, Number(q.get('variant')))
  if (model.row.sha256 !== q.get('sha256')) throw Error('Worker and viewer use different model banks')
  const { spray } = model
  const pixels = new Uint8Array(await checkedBytes(new URL('spray.rgba', base), spray.sha256))
  if (model.row.reference) return { ...model, ...isolateSpray(model.mesh, { ...spray, pixels }, SPRAY_CELL_PIXELS) }
  return { ...model, spray: { width: spray.width, height: spray.height, pixels } }
}
let loaded: ReturnType<typeof fetchShared> | undefined
export function loadShared() {
  return (loaded ??= fetchShared())
}
let sent = false
export function confirmShared(sha256: string) {
  if (!sent) self.postMessage({ type: 'lab-model-used', sha256 })
  sent = true
}
