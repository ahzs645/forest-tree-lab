import canopy from './canopy.json'
import type { Settings } from './fixture'
import { drawingSpecies, mulberry32, seedForCell, type TreeDrawingId } from './pgmaps/forest'
import { TREE_DRAWINGS } from './pgmaps/impostor'
import { SCENE_TREATED_FIELDS, SCENE_TREATED_KINDS, type ScenePackage } from './pgmaps/scenePackage'
import { stands, type Plot } from './stands'

export const landscapeDefaults = {
  floor: false,
  understorey: false,
  lidar: false,
  harvest: false,
  age: 2,
  canopyEV: 0,
  groundEV: 0,
  visibility: 0,
}

export const floorRecords = {
  tabor: { shrubHeightM: 1, shrubCoverPct: 10, herbCoverPct: 5, mossCoverPct: null },
  purden: { shrubHeightM: null, shrubCoverPct: null, herbCoverPct: null, mossCoverPct: null },
}
export function understoreyTargets(plot: Plot) {
  const profile = floorRecords[plot]
  return {
    shrubHeightM: profile.shrubHeightM ?? 1,
    shrubCoverPct: profile.shrubCoverPct ?? 6,
    herbCoverPct: profile.herbCoverPct ?? 3,
  }
}
export const hasFloor = (s: Settings) =>
  !!s.plot && (s.floor || s.understorey || s.harvest || s.lidar || s.visibility > 0)
export function plotDrawings(plot: Plot, understorey: boolean): TreeDrawingId[] {
  const drawings: TreeDrawingId[] = stands[plot].mix.map((m) => m.species)
  if (understorey) drawings.push('shrub', 'spruceYoung', 'douglasFirYoung')
  return drawings
}

// Coordinates are metres east and north of each BC Albers sample centre.
// Stored rows run south to north. Missing data never creates a clearing.
export function canopyAt(plot: Plot, x: number, y: number) {
  const { mask, cells } = canopy[plot]
  const i = Math.floor(x + 50),
    j = Math.floor(y + 50)
  const value = mask[j]?.[i]
  if (value !== '#' && value !== '.') return null
  const cell = cells[Math.floor(j / 5) * 20 + Math.floor(i / 5)]
  return { gap: value === '.', height: cell ? cell[0] / 10 : null }
}

type XY = [number, number]
// The same piecewise linear boundary drives the polygon, ground mask and
// stem removals. Leave one octagonal wildlife tree patch inside the block.
const edge: XY[] = Array.from({ length: 21 }, (_, i) => [
  3 + 6 * Math.sin(i * 0.62) + 2 * Math.sin(i * 1.77),
  i * 5 - 50,
])
const reserve: XY[] = Array.from({ length: 9 }, (_, i) => [
  30 + 8 * Math.cos((-i * Math.PI) / 4),
  14 + 8 * Math.sin((-i * Math.PI) / 4),
])
reserve[8] = reserve[0]
export const rings: XY[][] = [[...edge.slice().reverse(), [50, -50], [50, 50], edge.at(-1)!], reserve]
function edgeDistance(x: number, y: number) {
  const at = Math.min(19, Math.max(0, Math.floor((y + 50) / 5)))
  const a = edge[at],
    b = edge[at + 1]
  return x - a[0] - ((y - a[1]) * (b[0] - a[0])) / 5
}
export function cut(x: number, y: number) {
  if (Math.abs(x) > 50 || Math.abs(y) > 50 || edgeDistance(x, y) < 0) return false
  const u = Math.abs(x - 30),
    v = Math.abs(y - 14)
  return u > 8 || v > 8 || u + v > 8 * Math.SQRT2
}

function addUnderstorey(scene: ScenePackage, s: Settings, plot: Plot) {
  const t = scene.trees
  // Thickets are patches rather than individually surveyed plants. The
  // Purden fallback is deliberately labelled as a trial in both exports.
  const { shrubCoverPct: cover, shrubHeightM: shrubHeight } = understoreyTargets(plot)
  for (let i = 0; i < 625; i++) {
    const random = mulberry32(seedForCell(i, 4, 734))
    const x = (i % 25) * 4 - 50 + random() * 4,
      y = Math.floor(i / 25) * 4 - 50 + random() * 4
    const opening = s.harvest && cut(x, y)
    const gap = s.lidar && canopyAt(plot, x, y)?.gap
    const regrowth = opening ? Math.min(1, s.age / 8) : 1
    const patch = Math.sin(x * 0.33) + Math.sin(y * 0.4 + x * 0.22)
    const seedling = random() < (opening ? 0.65 : gap ? 0.4 : 0.18)
    // 2.2 m wide shrub patches at 10% cover occupy about 263 cells.
    if (random() > (seedling ? (opening || gap ? 0.94 : 0.57) : cover * 0.052) * (1 + 0.34 * patch) * regrowth) continue
    const drawing = seedling ? (random() < 0.6 ? 'spruceYoung' : 'douglasFirYoung') : 'shrub'
    const height = (seedling ? (opening ? 0.3 + 0.41 * s.age : 1.9) : shrubHeight) * (0.7 + random() * 0.6)
    const width = seedling ? 0.26 * height + 0.38 : 2.2 * (0.78 + 0.44 * random())
    t.data.push(
      x,
      y,
      600,
      t.species.indexOf(drawingSpecies(drawing)),
      height,
      width,
      random(),
      TREE_DRAWINGS[drawing].crownBase,
      0,
      1,
      seedling ? 1 : 2,
      0,
    )
    t.ids!.push(plot + '-floor-' + i)
    t.count++
  }
}

export function applyHabitat(scene: ScenePackage, s: Settings, plot: Plot) {
  const t = scene.trees,
    stride = t.fields.length
  const treated: NonNullable<ScenePackage['treated']> = {
    fields: SCENE_TREATED_FIELDS,
    kinds: SCENE_TREATED_KINDS,
    count: 0,
    data: [],
  }
  const data: number[] = [],
    ids: string[] = []
  for (let i = 0; i < t.count; i++) {
    const stem = t.data.slice(i * stride, (i + 1) * stride)
    const [x, y, z] = stem
    const sample = s.lidar ? canopyAt(plot, x, y) : null
    if (sample?.gap) continue
    if (sample?.height && sample.height >= 4) {
      // Retain the seeded variation within a local 90th-percentile envelope.
      const scale = Math.min(1, stem[4] / (stands[plot].height * 1.3))
      const height = sample.height * (0.45 + 0.55 * scale)
      stem[5] *= Math.sqrt(height / stem[4])
      stem[4] = height
    }
    if (s.harvest) {
      const random = mulberry32(seedForCell(i, 6, 734))
      const height = stem[4],
        diameter = Math.min(0.65, Math.max(0.13, height / 75))
      const leave = (kind: (typeof SCENE_TREATED_KINDS)[number], length: number, heading = 0) => {
        treated.data.push(x, y, z, treated.kinds.indexOf(kind), length, diameter, heading)
        treated.count++
      }
      if (cut(x, y)) {
        leave('stump', 0.18 + 0.34 * random())
        if (random() < 0.075) leave('log', Math.min(height * 0.72, 3 + 9 * random()), 180 + 150 * random())
        continue
      }
      const d = -edgeDistance(x, y)
      // Exposure falls off into the stand. Windfalls point east into the cut.
      if (d >= 0 && d < 10 && random() < 0.38 * (1 - d / 10)) {
        if (random() < 0.28) leave('snag', height * (0.35 + 0.52 * random()))
        else leave('felled', height, 60 + 60 * random())
        continue
      }
    }
    data.push(...stem)
    ids.push(t.ids![i])
  }
  t.data = data
  t.count = ids.length
  t.ids = ids
  if (s.lidar)
    scene.notes.push(
      'LiDAR-guided canopy on flat terrain. ' +
        canopy[plot].source +
        ' • gaps below 4 m and 5 m local canopy percentiles. Stem positions remain simulated.',
    )
  if (s.lidar && plot === 'purden')
    scene.notes.push(
      'VRI feature 15934143 covers 59.3% of this hectare. Its species mix is held constant across the boundary with feature 15935138.',
    )
  if (s.harvest) {
    scene.openings = [{ kind: 'harvested', rings: structuredClone(rings), ageYears: s.age, retainedShare: 0 }]
    scene.treated = treated
    scene.notes.push(
      'Hypothetical harvested block with a retained patch, windthrow, snags and cut wood. No observed disturbance is implied.',
    )
  }
  if (s.understorey) {
    addUnderstorey(scene, s, plot)
    scene.notes.push(
      plot === 'tabor'
        ? 'VRI shrub target 10% at 1 m, herbs 5%.'
        : 'No VRI shrub or herb measurement. Trial shrub target 6% at 1 m.',
    )
    scene.notes.push(
      'Moss and seedling patches are illustrative. Shrubs use form 2 with the protocol aspen placeholder.',
    )
  }
  const g = scene.terrain
  // Preserve the original extent while resolving the cut in the cover grid.
  g.columns = g.rows = 257
  g.spacing = 8
  g.heights = Array(g.columns * g.rows).fill(600)
  const cover = Array<number>(g.heights.length).fill(0),
    closure = cover.slice()
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const k = (j + 128) * g.columns + i + 128,
        x = i * 8,
        y = j * 8
      if (s.harvest && cut(x, y)) cover[k] = 6
      else if (!s.lidar || !canopyAt(plot, x, y)?.gap) closure[k] = stands[plot].closure / 100
    }
  g.cover = cover
  g.canopy = closure
}

export function habitatReport(scene: ScenePackage, s: Settings) {
  if (!s.plot) return
  const inventory = { mature: 0, shrub: 0, young: 0 }
  const { fields, data } = scene.trees
  for (let i = fields.indexOf('form'); i < data.length; i += fields.length) {
    inventory[data[i] === 1 ? 'young' : data[i] === 2 ? 'shrub' : 'mature']++
  }
  const wood = { stump: 0, log: 0, felled: 0, snag: 0 }
  const t = scene.treated
  if (t) for (let i = 3; i < t.data.length; i += t.fields.length) wood[t.kinds[t.data[i]]]++
  const { centre3153, source, sha256, dates, gapPixels, measuredPixels } = canopy[s.plot]
  return {
    inventory,
    wood,
    targets: s.understorey ? understoreyTargets(s.plot) : undefined,
    understorey: s.understorey ? floorRecords[s.plot] : undefined,
    lidar: s.lidar ? { centre3153, source, sha256, dates, gapPixels, measuredPixels } : undefined,
  }
}
