import { MercatorCoordinate } from 'maplibre-gl'
import { PerspectiveCamera, Matrix4 } from 'three'
import { createTreeLayer } from './pgmaps/treeLayer'
import { treeSunDirection, type TreeInstance } from './pgmaps/forest'
import { bakeTreeView } from './pgmaps/impostorBake'
import type { ImpostorAtlas } from './pgmaps/impostor'
import { fixture, station, type Settings } from './fixture'
import { specimen } from './assets'

// A compact one-drawing atlas for the production shader. Only the requested
// variant is packed. No change to the application's atlas layout or seeds.
function atlasFor(asset: ReturnType<typeof specimen>, views: number): ImpostorAtlas {
  const cellWidth = 58,
    cellHeight = 192,
    width = views * cellWidth
  const sheet = () => ({ width, height: cellHeight, data: new Uint8ClampedArray(width * cellHeight * 4) })
  const image = sheet(),
    surface = sheet()
  for (let i = 0; i < views; i++) {
    const v = bakeTreeView(asset.mesh, asset.drawing, (2 * Math.PI * i) / views, cellWidth, cellHeight)
    for (let y = 0; y < cellHeight; y++) {
      const start = y * cellWidth * 4,
        offset = (y * width + i * cellWidth) * 4
      image.data.set(v.colour.subarray(start, start + cellWidth * 4), offset)
      surface.data.set(v.surface.subarray(start, start + cellWidth * 4), offset)
    }
  }
  return {
    image,
    surface,
    cellWidth,
    cellHeight,
    columns: views,
    rows: 1,
    azimuths: views,
    blocks: 1,
    speciesRow: { [asset.drawing]: 0 } as ImpostorAtlas['speciesRow'],
    speciesBlock: { [asset.drawing]: 0 } as ImpostorAtlas['speciesBlock'],
  }
}

export function native(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw Error('WebGL2 required')
  const origin = MercatorCoordinate.fromLngLat(station)
  const unit = origin.meterInMercatorCoordinateUnits()
  function point(x: number, y: number) {
    return new MercatorCoordinate(origin.x + x * unit, origin.y - y * unit).toLngLat()
  }
  let key = '',
    layer: ReturnType<typeof createTreeLayer> | undefined
  function draw(s: Settings, views: number) {
    if (gl!.isContextLost()) throw Error('Lost the WebGL context. Reload this page.')
    const t = performance.now()
    const scene = fixture(s),
      [x, y, z] = scene.camera.position
    const id = [s.drawing, s.variant, s.branchlets, s.shared, views].join('/')
    const rebuild = key !== id
    if (rebuild) {
      layer?.onRemove()
      const asset = specimen(s.drawing, s.variant, s.branchlets, s.shared)
      layer = createTreeLayer(
        'lab',
        views
          ? { style: 'billboard', look: 'lit', atlas: atlasFor(asset, views) }
          : { style: 'solid', mesh: asset.mesh, look: 'lit', palette: asset.palette },
      )
      layer.onAdd(null, gl!)
      if (layer.error) throw Error(layer.error)
      key = id
    }
    const trees: TreeInstance[] = []
    const { fields, data, species } = scene.trees
    for (let i = 0; i < data.length; i += fields.length) {
      trees.push({
        ...point(data[i], data[i + 1]),
        elevationMeters: data[i + 2],
        species: species[data[i + 3]],
        heightMeters: data[i + 4],
        slenderness: data[i + 5] / data[i + 4],
        tone: data[i + 6],
        form: data[i + 10] === 1 ? 'young' : data[i + 10] === 2 ? 'shrub' : undefined,
        variant: s.variant,
      })
    }
    layer!.setTrees(trees)
    layer!.setEye({ ...point(x, y), altitudeMeters: z })
    layer!.setSun(treeSunDirection(scene.environment!.sunPosition))
    const cam = new PerspectiveCamera(scene.camera.verticalFovDegrees, canvas.width / canvas.height, 0.1, 4000)
    cam.up.set(0, 0, 1)
    cam.position.set(x, y, z)
    cam.lookAt(0, 0, 600 + data[4] / 2)
    cam.updateMatrixWorld()
    const matrix = new Matrix4()
      .makeScale(1 / unit, -1 / unit, 1 / unit)
      .multiply(new Matrix4().makeTranslation(-origin.x, -origin.y, 0))
    matrix.premultiply(cam.matrixWorldInverse).premultiply(cam.projectionMatrix)
    const g = gl!
    g.viewport(0, 0, canvas.width, canvas.height)
    g.clearColor(0.85, 0.89, 0.86, 1)
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT)
    layer!.render(g, { modelViewProjectionMatrix: matrix.elements })
    const pixel = new Uint8Array(4)
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, pixel)
    const error = g.getError()
    if (error) throw Error('WebGL error ' + error)
    return { ms: performance.now() - t, rebuild, triangles: layer!.trianglesPerTree * trees.length }
  }
  return {
    draw,
    dispose() {
      layer?.onRemove()
      gl!.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
