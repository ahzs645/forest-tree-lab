import { MercatorCoordinate } from 'maplibre-gl'
import { PerspectiveCamera, Matrix4 } from 'three'
import { createTreeLayer } from './pgmaps/treeLayer'
import { treeSunDirection, type TreeInstance } from './pgmaps/forest'
import { bakeTreeView } from './pgmaps/impostorBake'
import { TREE_DRAWINGS, type ImpostorAtlas } from './pgmaps/impostor'
import { fixture, station, type Settings } from './fixture'
import { describe, restoreMesh, specimen, selectedModel } from './assets'
import { compiledFrame, type BankModel } from './bank'
import { landscapePass } from './floor'
import { hasFloor, plotDrawings } from './habitat'
import { drawingSpecies } from './pgmaps/forest'
import { SPRAY_CELL_PIXELS } from './pgmaps/treeSprays'

// Pack one row per requested drawing. Each row uses the selected variant.
type Asset = Pick<ReturnType<typeof specimen>, 'drawing' | 'mesh'>
function atlasFor(assets: Asset[], views: number, compiled?: BankModel): ImpostorAtlas {
  const cellWidth = 58,
    cellHeight = 192,
    width = views * cellWidth,
    height = assets.length * cellHeight
  const sheet = () => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
  const image = sheet(),
    surface = sheet()
  const speciesRow = {} as ImpostorAtlas['speciesRow']
  for (const [row, asset] of assets.entries()) {
    speciesRow[asset.drawing] = row
    for (let i = 0; i < views; i++) {
      const v = compiled
        ? compiledFrame(compiled, views, i)
        : bakeTreeView(asset.mesh, asset.drawing, (2 * Math.PI * i) / views, cellWidth, cellHeight)
      for (let y = 0; y < cellHeight; y++) {
        const start = y * cellWidth * 4,
          offset = ((row * cellHeight + y) * width + i * cellWidth) * 4
        image.data.set(v.colour.subarray(start, start + cellWidth * 4), offset)
        surface.data.set(v.surface.subarray(start, start + cellWidth * 4), offset)
      }
    }
  }
  return {
    image,
    surface,
    cellWidth,
    cellHeight,
    columns: views,
    rows: assets.length,
    azimuths: views,
    blocks: 1,
    speciesRow,
  }
}

// One CPU atlas can supply both panes. The GL resources belong to their own contexts.
let lastAtlas: { key: string; value: ImpostorAtlas } | undefined
function cards(s: Settings, views: number, key: string, models: BankModel[]) {
  if (lastAtlas?.key === key) return lastAtlas.value
  const assets = s.plot
    ? plotDrawings(s.plot, s.understorey).map((species, i) => {
        if (!models.length) return specimen(species, s.variant, true)
        const model = models[i]
        if (
          model.row.drawing !== species ||
          model.row.species !== drawingSpecies(species) ||
          model.row.variant !== s.variant
        )
          throw Error('Invalid bank drawing for ' + describe(species).label)
        return { drawing: species, mesh: restoreMesh(model) }
      })
    : [specimen(s.drawing, s.variant, s.branchlets, s.shared)]
  const compiled = s.trial && !s.plot ? selectedModel(s) : undefined
  const value = atlasFor(assets, views, compiled)
  lastAtlas = { key, value }
  return value
}

export function native(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw Error('WebGL2 required')
  const origin = MercatorCoordinate.fromLngLat(station)
  const unit = origin.meterInMercatorCoordinateUnits()
  function point(x: number, y: number) {
    return new MercatorCoordinate(origin.x + x * unit, origin.y - y * unit).toLngLat()
  }
  let floor: ReturnType<typeof landscapePass> | undefined
  let detailSampler: WebGLSampler | null = null
  let key = '',
    layer: ReturnType<typeof createTreeLayer> | undefined
  function draw(s: Settings, views: number, models: BankModel[] = []) {
    if (gl!.isContextLost()) throw Error('Lost the WebGL context. Reload this page.')
    const t = performance.now()
    const scene = fixture(s),
      [x, y, z] = scene.camera.position
    const id = [
      s.plot ?? s.drawing,
      s.understorey,
      s.variant,
      s.branchlets,
      s.shared,
      s.trial,
      views,
      ...models.map((m) => m.row.sha256),
    ].join('/')
    const rebuild = key !== id
    if (rebuild) {
      layer?.onRemove()
      if (views)
        layer = createTreeLayer('lab', {
          style: 'billboard',
          look: 'lit',
          atlas: cards(s, views, id, models),
          crownBaseOf: (drawing) => TREE_DRAWINGS[drawing].crownBase,
        })
      else {
        const asset = specimen(s.drawing, s.variant, s.branchlets, s.shared)
        layer = createTreeLayer('lab', { style: 'solid', mesh: asset.mesh, look: 'lit', palette: asset.palette })
      }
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
        crownBase: s.plot && s.competition ? data[i + 7] : undefined,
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
    cam.lookAt(0, 0, z + s.distance * Math.sin((scene.camera.pitchDegrees * Math.PI) / 180))
    cam.updateMatrixWorld()
    const matrix = new Matrix4()
      .makeScale(1 / unit, -1 / unit, 1 / unit)
      .multiply(new Matrix4().makeTranslation(-origin.x, -origin.y, 0))
    matrix.premultiply(cam.matrixWorldInverse).premultiply(cam.projectionMatrix)
    const g = gl!
    g.viewport(0, 0, canvas.width, canvas.height)
    const landscape = hasFloor(s)
    let groundTriangles = 0
    if (landscape) {
      floor ??= landscapePass(g)
      groundTriangles = floor.begin(scene, s, cam)
    } else {
      g.clearColor(0.85, 0.89, 0.86, 1)
      g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT)
    }
    // On tiny sprays the last mip levels can put every texel below the
    // alpha cutoff. Test the sampler in isolation, keeping the PGMaps
    // shader, shared texture and the billboard sampler unchanged.
    const detail = s.limitMips && !views
    if (detail && !detailSampler) {
      detailSampler = g.createSampler()
      if (!detailSampler) throw Error('Unable to create foliage sampler')
      g.samplerParameteri(detailSampler, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE)
      g.samplerParameteri(detailSampler, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE)
      g.samplerParameteri(detailSampler, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR)
      g.samplerParameterf(detailSampler, g.TEXTURE_MAX_LOD, Math.log2(SPRAY_CELL_PIXELS / 6))
    }
    if (detail) g.bindSampler(0, detailSampler)
    try {
      layer!.render(g, { modelViewProjectionMatrix: matrix.elements })
    } finally {
      if (detail) g.bindSampler(0, null)
    }
    if (landscape) floor!.finish(scene, s, cam)
    const pixel = new Uint8Array(4)
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, pixel)
    const error = g.getError()
    if (error) throw Error('WebGL error ' + error)
    return {
      ms: performance.now() - t,
      rebuild,
      groundTriangles,
      triangles: layer!.trianglesPerTree * trees.length + groundTriangles,
    }
  }
  return {
    draw,
    dispose() {
      gl!.deleteSampler(detailSampler)
      floor?.dispose()
      layer?.onRemove()
      gl!.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
