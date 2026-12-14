import { bcFloor } from './forestLight'
import { applyHabitat, landscapeDefaults, hasFloor } from './habitat'
import { stands, densityTarget, mixedTrees, mixedId, type Plot } from './stands'
import { describe } from './assets'
import { PACKAGE_SPECIES_IDS, isBroadleaf, mulberry32, type TreeDrawingId } from './pgmaps/forest'
import { SCENE_TREE_FIELDS } from './pgmaps/sceneComponents'
import type { ScenePackage } from './pgmaps/scenePackage'
import { engineEnvironment, DEFAULT_ENGINE_ENVIRONMENT } from './pgmaps/externalRenderers'
type LandscapeSettings = typeof landscapeDefaults
export interface Settings extends LandscapeSettings {
  drawing: TreeDrawingId
  variant: number
  distance: number
  azimuth: number
  elevation: number
  hour: number
  plot: Plot | null
  adaptive: boolean
  competition: boolean
  stand: boolean
  shared: boolean
  trial: boolean
  limitMips: boolean
  branchlets: boolean
  exposure: number
  projected: boolean
}
export const initial: Settings = {
  ...landscapeDefaults,
  drawing: 'pine',
  variant: 0,
  distance: 36,
  azimuth: 0,
  elevation: 0,
  hour: 13,
  plot: null,
  adaptive: false,
  competition: false,
  stand: false,
  shared: false,
  trial: false,
  limitMips: false,
  branchlets: false,
  exposure: 0,
  projected: false,
}
export const station = { lng: -122.75, lat: 53.9, elevationMeters: 600 }
export function fixture(s: Settings): ScenePackage {
  if (s.plot && s.shared) throw Error('Shared geometry requires a single drawing.')
  const plot = s.plot && stands[s.plot]
  const asset = describe(s.drawing),
    h = asset.form === 'shrub' ? 3 : asset.form === 'young' ? 8 : 22
  const d = s.distance,
    a = (s.azimuth * Math.PI) / 180,
    e = (s.elevation * Math.PI) / 180
  const rng = mulberry32(734)
  const data: number[] = [],
    ids: string[] = []
  const species = [...PACKAGE_SPECIES_IDS]
  const idx = species.indexOf(asset.species)
  const add = (x: number, y: number, height: number) => {
    ids.push('lab-' + ids.length)
    data.push(
      x,
      y,
      600,
      idx,
      height,
      asset.crownRatio * height,
      0.5,
      asset.crownBase,
      0,
      1,
      asset.form === 'mature' ? 0 : asset.form === 'young' ? 1 : 2,
      0,
    )
  }
  if (s.plot) {
    const count = densityTarget(s.plot, s.adaptive, d)
    for (let i = 0; i < count; i++) ids.push(mixedId(s.plot, i))
    data.push(...mixedTrees(s.plot, count, species, s.competition))
  } else add(0, 0, h)
  if (!s.plot && s.stand) {
    for (let j = 0; j < 15; j++)
      for (let i = -16; i <= 16; i++) {
        if (!i && !j) continue
        add(i * 6 + rng() * 3, j * 6 + rng() * 3, h * (0.72 + 0.28 * rng()))
      }
  }
  const now = new Date('2026-06-21T20:00:00Z')
  const environment = engineEnvironment(
    {
      ...DEFAULT_ENGINE_ENVIRONMENT,
      date: '2026-06-21',
      time: String(s.hour).padStart(2, '0') + ':00',
      timeZone: 'America/Vancouver',
      exposureStops: s.exposure,
      // VIA mode delays aerial perspective until 8 km in Nanite. A
      // landscape trial needs the same requested visibility at plot scale.
      look: hasFloor(s) ? 'photo' : DEFAULT_ENGINE_ENVIRONMENT.look,
      ...(s.plot && s.visibility ? { visibilityKm: s.visibility } : {}),
    },
    station,
    now,
  )
  if (s.plot && hasFloor(s))
    Object.assign(environment, { forestLight: { canopyEV: s.canopyEV, groundEV: s.groundEV, floor: bcFloor } })
  const size = 65 * 65
  const scene: ScenePackage = {
    format: 'pgmaps-forest-scene',
    version: 1,
    createdAt: now.toISOString(),
    origin: station,
    frame: 'local metres: x east, y north, z up; heights absolute',
    terrain: {
      west: -1024,
      south: -1024,
      spacing: 32,
      columns: 65,
      rows: 65,
      heights: Array(size).fill(600),
      canopy: Array(size).fill(0),
      cover: Array(size).fill(0),
    },
    trees: { fields: SCENE_TREE_FIELDS, species, count: ids.length, data, ids },
    species: Object.fromEntries(species.map((id) => [id, { ...describe(id), broadleaf: isBroadleaf(id) }])),
    treeRadiusMeters: 600,
    openings: [],
    water: [],
    roadScars: [],
    debris: { fields: ['x', 'y', 'z', 'footprint'], count: 0, data: [] },
    notes: [
      'Synthetic flat stand for renderer calibration only.',
      ...(plot
        ? [
            plot.name + ' · BC VRI 2025 feature ' + plot.featureId + ' · ' + plot.bec + ' · one hectare · seed 734',
            'Species percentages used as drawing weights. All stem locations are simulated.',
            ...(s.competition ? ['Experimental live crown bases from neighbour height and distance.'] : []),
            s.adaptive ? 'Distance-dependent density trial' : 'Fixed density reference',
          ]
        : []),
    ],
    camera: {
      position: [
        -d * Math.sin(a) * Math.cos(e),
        -d * Math.cos(a) * Math.cos(e),
        station.elevationMeters + (plot ? 14.5 : h / 2) + d * Math.sin(e),
      ],
      bearingDegrees: s.azimuth,
      pitchDegrees: -s.elevation,
      verticalFovDegrees: 40,
      rollDegrees: 0,
    },
    environment,
  }
  if (s.plot && hasFloor(s)) applyHabitat(scene, s, s.plot)
  return scene
}
