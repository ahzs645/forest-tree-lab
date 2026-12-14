import { revision } from './treegen'
import { withBase } from './url'
export async function load() {
  const data = await fetch(withBase('/treegen/catalog.json'))
  if (!data.ok || !data.headers.get('Content-Type')?.includes('json'))
    throw Error('Build the optional TreeGen catalogue first.')
  const catalog = await data.json()
  if (catalog.revision !== revision) throw Error('Recompile the pinned TreeGen catalogue.')
  if (!window.TreeGen)
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = withBase('/treegen/generator.js')
      script.onload = resolve
      script.onerror = () => reject(Error('Generator missing'))
      document.head.appendChild(script)
    })
  if (window.TreeGen.revision !== revision) throw Error('Stale generator script. Rebuild and reload.')
  return catalog
}
export function preview(canvas) {
  const { THREE: T, createTree, glb } = window.TreeGen
  const renderer = new T.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true })
  renderer.setSize(440, 440, false)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(40, 1, 0.01, 5000)
  scene.background = new T.Color('#d9e3db')
  const sun = new T.DirectionalLight(0xfff2da, 3)
  scene.add(sun, new T.HemisphereLight(0xecf7ff, 0xb9af89, 1.5))
  let attached = false,
    tree,
    key = ''
  function draw(recipe, s, light) {
    const next = JSON.stringify(recipe)
    if (next !== key) {
      const fresh = createTree(recipe)
      if (tree) {
        scene.remove(tree)
        tree.dispose()
      }
      tree = fresh
      attached = !!tree.stats.leaves && window.TreeGen.getLeafTransforms(tree).length > 0
      scene.add(tree)
      key = next
    }
    const box = new T.Box3().setFromObject(tree),
      center = box.getCenter(new T.Vector3()),
      size = box.getSize(new T.Vector3())
    const a = (s.azimuth * Math.PI) / 180,
      e = (s.elevation * Math.PI) / 180
    const range =
      (Math.max(size.x, size.y, size.z) * s.distance) /
      (s.drawing.endsWith('Young') ? 8 : s.drawing === 'shrub' ? 3 : 22)
    camera.position
      .set(-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
      .multiplyScalar(range)
      .add(center)
    camera.lookAt(center)
    const elev = (light.elevationDegrees * Math.PI) / 180,
      az = (light.azimuthDegrees * Math.PI) / 180
    sun.position.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev))
    renderer.render(scene, camera)
    return renderer.info.render.triangles
  }
  return {
    draw,
    clear() {
      if (tree) {
        scene.remove(tree)
        tree.dispose()
        tree = undefined
        key = ''
        attached = false
      }
      renderer.render(scene, camera)
    },
    attached: () => attached,
    export: () => glb(tree),
    leaves: () => window.TreeGen.leafDocument(tree, { profile: 'full', count: 3, system: 'depth' }),
    dispose() {
      tree?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
export const presetDefaults = (species) => window.TreeGen.rules({ species })
