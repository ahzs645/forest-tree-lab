import { mulberry32, seedForCell, SPECIES_CROWN_RATIO, type TreeSpeciesId } from './pgmaps/forest'
import { TREE_DRAWINGS } from './pgmaps/impostor'
import { SCENE_TREE_FIELDS } from './pgmaps/sceneComponents'
import type { ScenePackage } from './pgmaps/scenePackage'

// BC VRI 2025 rank 1, projected 31 Dec 2025. Percentages describe basal area
// for these stands. As in PGMaps, we use them as drawing weights only.
type Component = { code: string; species: TreeSpeciesId; weight: number; height?: number }
type Stand = {
  name: string
  featureId: number
  bec: string
  age: number
  stems: number
  closure: number
  height: number
  mix: Component[]
}
export type Plot = 'tabor' | 'purden'
export const stands: Record<Plot, Stand> = {
  tabor: {
    name: 'Tabor Mountain',
    featureId: 17419194,
    bec: 'SBSwk1',
    age: 65,
    stems: 1351,
    closure: 55,
    height: 21.6,
    mix: [
      { code: 'FDI', species: 'douglasFir', weight: 40 },
      { code: 'SX', species: 'spruce', weight: 25, height: 21.4 },
      { code: 'BL', species: 'fir', weight: 15 },
      { code: 'EP', species: 'birch', weight: 10 },
      { code: 'AT', species: 'aspen', weight: 10 },
    ],
  },
  purden: {
    name: 'Purden Lake',
    featureId: 15934143,
    bec: 'ICHwk4',
    age: 90,
    stems: 1647,
    closure: 70,
    height: 24.2,
    mix: [
      { code: 'SX', species: 'spruce', weight: 35 },
      { code: 'FDI', species: 'douglasFir', weight: 30, height: 24.8 },
      { code: 'HW', species: 'hemlock', weight: 25 },
      { code: 'EP', species: 'birch', weight: 10 },
    ],
  },
}

// One hectare, 25 × 25 parent cells. Additional candidates are interleaved
// with the base trees. Ranking them once avoids moving existing stems when
// distance changes. These are static comparison snapshots, not tile streaming.
const seed = 734
export function densityTarget(plot: Plot, adaptive: boolean, distance: number) {
  const base = Math.round(0.94 * 25 ** 2)
  const near = Math.min(stands[plot].stems, 0.94 * 40 ** 2)
  const t = adaptive ? Math.max(0, Math.min(1, (220 - distance) / 100)) : 0
  return Math.round(base + (near - base) * t * t * (3 - 2 * t))
}

function candidates() {
  const cells = []
  for (let i = 0; i < 625; i++) {
    const rng = mulberry32(seedForCell(i, 0, seed))
    const phase = Math.PI * 2 * rng()
    for (let slot = 0; slot < 3; slot++) {
      const angle = phase + slot * ((2 * Math.PI) / 3)
      const radius = 1.1 + rng() * 0.53
      cells.push({
        x: (i % 25) * 4 - 48 + Math.cos(angle) * radius,
        y: Math.floor(i / 25) * 4 - 48 + Math.sin(angle) * radius,
        rank: slot + rng(),
        id: i * 3 + slot,
      })
    }
  }
  return cells.sort((a, b) => a.rank - b.rank)
}
const positions = candidates()

function baseline(plot: Plot, count: number, species: TreeSpeciesId[]) {
  const stand = stands[plot]
  const meanRatio = stand.mix.reduce((sum, m) => sum + (m.weight * SPECIES_CROWN_RATIO[m.species]) / 100, 0)
  // Match PGMaps' closure-based diameter and its height-spread and grid factors.
  const diameter = 2 * Math.sqrt((-Math.log(1 - stand.closure / 100) * 10000 * 0.8) / (Math.PI * count * 0.9025))
  const data: number[] = []
  for (const { x, y, id } of positions.slice(0, count)) {
    const rng = mulberry32(seedForCell(id, 1, seed))
    let roll = rng() * 100
    const part = stand.mix.find((m) => (roll -= m.weight) < 0)!
    const scale = 0.55 + rng() * 0.75
    const width = diameter * scale * (SPECIES_CROWN_RATIO[part.species] / meanRatio) * (0.85 + rng() * 0.3)
    // SCENE_TREE_FIELDS, in order. Each mature inventory stem represents
    // stand.stems / count trees. No measured DBH is available here.
    data.push(
      x,
      y,
      600,
      species.indexOf(part.species),
      (part.height ?? stand.height) * scale,
      width,
      rng(),
      TREE_DRAWINGS[part.species].crownBase,
      0,
      stand.stems / count,
      0,
      1,
    )
  }
  return data
}
export function mixedId(plot: Plot, index: number) {
  return plot + '-' + seed + '-' + positions[index].id
}

// A visual hypothesis for crown recession. Use relative heights as a proxy
// because individual stem diameters were not measured. Compute on the near
// population once so thinning the rendered set never changes a tree's base.
const crownBases = new Map<Plot, number[]>()
function competitionBases(plot: Plot, species: TreeSpeciesId[]) {
  const cached = crownBases.get(plot)
  if (cached) return cached
  const count = densityTarget(plot, true, 0)
  const data = baseline(plot, count, species)
  const stride = SCENE_TREE_FIELDS.length
  const radius = 6
  const pressure = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < i; j++) {
      // Wrap the hectare to avoid treating all four edges as clearcuts.
      const dx = Math.abs(positions[i].x - positions[j].x)
      const dy = Math.abs(positions[i].y - positions[j].y)
      const d2 = Math.min(dx, 100 - dx) ** 2 + Math.min(dy, 100 - dy) ** 2
      if (d2 >= radius * radius) continue
      const weight = 1 / Math.sqrt(d2) - 1 / radius
      const ratio = data[stride * j + 4] / data[stride * i + 4]
      pressure[i] += weight * ratio
      pressure[j] += weight / ratio
    }
  }
  const mean = pressure.reduce((sum, p) => sum + p, 0) / count
  const result = Array.from(pressure, (p, i) => {
    const base = data[i * stride + 7]
    // Bound the shift to 30% of live crown length above the species
    // baseline, or 30% of clear bole below it. Width is held constant.
    const shift = (0.3 * (p - mean)) / (p + mean)
    return base + shift * (shift > 0 ? 1 - base : base)
  })
  crownBases.set(plot, result)
  return result
}
export function mixedTrees(
  plot: Plot,
  count: number,
  species: TreeSpeciesId[],
  competition: boolean,
): ScenePackage['trees']['data'] {
  const data = baseline(plot, count, species)
  if (competition) {
    const bases = competitionBases(plot, species)
    for (let i = 0; i < count; i++) data[i * SCENE_TREE_FIELDS.length + 7] = bases[i]
  }
  return data
}
