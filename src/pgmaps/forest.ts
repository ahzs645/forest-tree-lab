// PGMaps 729814eaec0c438f1727a5b273c470365a3ad420 · MIT · see NOTICE.md
/**
 * The species a BC interior stand is actually made of. Western hemlock, black spruce and black
 * cottonwood were added on 15 November 2026 from a VRI tally of both sample scenes (rank 1, by
 * area): hemlock is 16% of the treed cover round Purden Lake and leads 17% of its stands, black
 * spruce 4% and cottonwood 1–3%; until then they drew as subalpine fir, interior spruce and aspen.
 */
export type TreeSpeciesId =
  | 'pine'
  | 'spruce'
  | 'fir'
  | 'douglasFir'
  | 'aspen'
  | 'birch'
  | 'hemlock'
  | 'blackSpruce'
  | 'cottonwood'
  | 'westernRedcedar'
  | 'westernLarch'
  | 'ponderosaPine'
  | 'sitkaSpruce'
  | 'yellowCedar'
  | 'redAlder'
  | 'bigleafMaple'
  | 'garryOak'

/**
 * In the order they were added: each drawing's seed is keyed to its place here, so a new species
 * goes on the end or every drawing after it changes.
 */
export const TREE_SPECIES_IDS: TreeSpeciesId[] = [
  'pine',
  'spruce',
  'fir',
  'douglasFir',
  'aspen',
  'birch',
  'hemlock',
  'blackSpruce',
  'cottonwood',
  'westernRedcedar',
  'westernLarch',
  'ponderosaPine',
  'sitkaSpruce',
  'yellowCedar',
  'redAlder',
  'bigleafMaple',
  'garryOak',
]

/** Broadleaves draw as a rounded crown on a pale stem rather than as tiers. */
export const isBroadleaf = (species: TreeSpeciesId) =>
  species === 'aspen' ||
  species === 'birch' ||
  species === 'cottonwood' ||
  species === 'redAlder' ||
  species === 'bigleafMaple' ||
  species === 'garryOak'

/** Species order is stable across native drawings and component-aware scene consumers. */
export type PackageSpeciesId = TreeSpeciesId

export const PACKAGE_SPECIES_IDS: PackageSpeciesId[] = [...TREE_SPECIES_IDS]

/**
 * How a stem is drawn where its species' mature drawing is the wrong shape. Display only.
 *
 * - `young`: a conifer in a stand shorter than `CANOPY_CLOSES_AT_METERS`. Before the canopy
 *   closes nothing has shaded the lower branches out, so the crown runs to the ground; the
 *   mature drawing shrunk to 5 m stood a regenerating opening on bare stems.
 * - `shrub`: a tall-shrub thicket's stem (alder, willow): several stems from the ground under one
 *   rounded mass, not a small tree with a bole.
 */
export type TreeForm = 'young' | 'shrub'

/** A row of the tree atlases and one detailed mesh: a species, its young form, or the shrub. */
export type ConiferSpeciesId = Exclude<
  TreeSpeciesId,
  'aspen' | 'birch' | 'cottonwood' | 'redAlder' | 'bigleafMaple' | 'garryOak'
>

export type TreeDrawingId = TreeSpeciesId | `${ConiferSpeciesId}Young` | 'shrub'

/** Every drawing, species first in `TREE_SPECIES_IDS` order so their rows and seeds do not move. */
export const TREE_DRAWING_IDS: TreeDrawingId[] = [
  ...TREE_SPECIES_IDS,
  ...TREE_SPECIES_IDS.filter((species): species is ConiferSpeciesId => !isBroadleaf(species)).map(
    (species): TreeDrawingId => `${species}Young`,
  ),
  'shrub',
]

/**
 * Original 16 drawing seed slots, preserved so adding new species never moves an existing
 * drawing's silhouette, mesh or baked-card random stream.
 */
const PINNED_DRAWING_SEEDS: Partial<Record<TreeDrawingId, number>> = {
  pine: 0,
  spruce: 1,
  fir: 2,
  douglasFir: 3,
  aspen: 4,
  birch: 5,
  hemlock: 6,
  blackSpruce: 7,
  cottonwood: 8,
  pineYoung: 9,
  spruceYoung: 10,
  firYoung: 11,
  douglasFirYoung: 12,
  hemlockYoung: 13,
  blackSpruceYoung: 14,
  shrub: 15,
}

/** Stable seed index per drawing: original 16 stay 0–15, newer drawings follow deterministically. */
export function drawingSeedIndex(drawing: TreeDrawingId): number {
  const pinned = PINNED_DRAWING_SEEDS[drawing]
  if (pinned !== undefined) return pinned
  const extra = TREE_DRAWING_IDS.filter((id) => PINNED_DRAWING_SEEDS[id] === undefined)
  const offset = extra.indexOf(drawing)
  return 16 + (offset >= 0 ? offset : TREE_DRAWING_IDS.indexOf(drawing))
}

/** The drawing a stem takes. A broadleaf has no young form: its crown is rounded at any height. */
export function treeDrawing(species: TreeSpeciesId, form?: TreeForm | null): TreeDrawingId {
  if (form === 'shrub') return 'shrub'
  if (form === 'young' && !isBroadleaf(species)) return `${species as ConiferSpeciesId}Young`
  return species
}

/** The species a drawing is of (`shrub` is drawn in aspen's place, as the thicket was before). */
export function drawingSpecies(drawing: TreeDrawingId): TreeSpeciesId {
  if (drawing === 'shrub') return 'aspen'
  return (drawing.endsWith('Young') ? drawing.slice(0, -5) : drawing) as TreeSpeciesId
}

/** Drawn silhouettes per species, so a stand is not one tree repeated. */
export const VARIANTS_PER_SPECIES = 4

/**
 * Crown width over tree height, by species, as drawn in a silhouette. A stem's
 * actual crown width is set by its stand's crown closure (see `placeTrees`);
 * these say how the species differ from each other within it, and are drawn
 * near what that closure gives — 45% at 550 stems/ha is a 3.7 m crown on a
 * 25 m stand, 0.15 — so a near card is not squeezed into a column.
 */
export const SPECIES_CROWN_RATIO: Record<TreeSpeciesId, number> = {
  pine: 0.14,
  spruce: 0.17,
  fir: 0.12,
  // Interior Douglas-fir carries long, level limbs on an open, irregular crown:
  // the broadest conifer of the five from a road.
  douglasFir: 0.2,
  aspen: 0.22,
  birch: 0.2,
  // Western hemlock: a little broader and softer than a spruce, on fine drooping sprays.
  hemlock: 0.19,
  // Black spruce: a thin column, the narrowest tree here.
  blackSpruce: 0.09,
  // Black cottonwood: the broadest, an open crown on heavy rising limbs.
  cottonwood: 0.24,
  // Western redcedar: wide buttressed coastal/wet-belt cone on sweeping boughs.
  westernRedcedar: 0.21,
  // Western larch: tall, straight, airy conifer with a high clear bole.
  westernLarch: 0.14,
  // Ponderosa pine: broader, flatter-topped dry-interior pine on thick orange-red bark.
  ponderosaPine: 0.18,
  // Sitka spruce: massive coastal spire, broader and stiffer than interior spruce.
  sitkaSpruce: 0.21,
  // Yellow-cedar: narrow subalpine/coastal spire with weeping vertical foliage curtains.
  yellowCedar: 0.15,
  // Red alder: slender coastal deciduous along roadsides and riparian edges.
  redAlder: 0.22,
  // Bigleaf maple: broad, heavy, wide-spreading coastal broadleaf dome.
  bigleafMaple: 0.27,
  // Garry oak: stout, crooked, billowing crown of southern Vancouver Island and the Gulf Islands.
  garryOak: 0.26,
}

export type TreeInstance = {
  /** Stable geographic or imported source identity; independent of array order and harvest. */
  id?: string
  /** Supplied diameter, centimetres, where known; absent is not a measured zero. */
  dbhCm?: number
  /** Recorded stems represented by this drawn stem (one for an individual imported tree). */
  expansion?: number
  /** Provenance of the drawing record, not a claim that its generated shape was measured. */
  source?: 'regional' | 'inventory' | 'imported'
  lng: number
  lat: number
  /** Ground elevation at the stem, in metres. Filled by the caller from the terrain. */
  elevationMeters: number
  heightMeters: number
  /** Crown width relative to height — a fir is narrow, an aspen broad. */
  slenderness: number
  /** 0–1, varies the crown colour so a stand does not read as one flat green. */
  tone: number
  species: TreeSpeciesId
  /** Which drawn silhouette of that species this stem uses. */
  variant: number
  /** Display only: the young or shrub drawing in place of the species' mature one (`TreeForm`). */
  form?: TreeForm
  /**
   * Display only, far bands: the ground's rise per metre to the east and to the north under the
   * stem, so a distant card is lit by the hill it stands on and its canopy tile lies along it.
   */
  slope?: readonly [number, number]
  /**
   * Display only, far bands: the canopy tile the stem lays over its own patch of ground
   * (`canopyTileMeters`). `reach` is how much of the tile's half-side it may use before it would
   * hang over a clearing, a block, water or open ground (0 lays none); `cover` is its stand's crown
   * closure, 0–1, which the tile is cut out to.
   */
  canopy?: { reach: number; cover: number }
  /**
   * Display only: a colour (0–1 RGB) the stem is drawn in place of its own, for the road view's
   * *Tree colours: by treatment*. A colour, never a shape: it changes no pixel a tree covers.
   */
  tint?: readonly [number, number, number]
  /** Display only: which way a felled stem or log lies, degrees clockwise from north. */
  headingDegrees?: number
  /**
   * Display only (trial: TASS): height to the live crown's base over the tree's height. The near
   * layers draw the crown from there (`TreeLayerOptions.crownBaseOf`); absent, the species' own.
   */
  crownBase?: number
}

/** Deck.gl's plain-object mesh form, which carries indices through. */
export type ForestMesh = {
  attributes: {
    positions: { size: 3; value: Float32Array }
    normals: { size: 3; value: Float32Array }
    bark?: { size: 1; value: Float32Array }
    /** Into the spray sheet (`treeSprays.ts`) where a triangle is a foliage card; below 0 where it is not. */
    uvs?: { size: 2; value: Float32Array }
  }
  indices: { size: 1; value: Uint16Array }
}

/** Deterministic noise, so a stand does not shimmer as the camera moves. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A stable seed for a position, so the same ground grows the same trees. */
export function seedForCell(x: number, y: number, seed: number): number {
  return (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed) >>> 0
}

/**
 * The lowest the trees' light is taken from, degrees above the horizon. A November afternoon at
 * 54° north puts the sun under 10°, and a stand lit from there is black against its sky: the trees
 * keep the sun's bearing and are lit from at least this high.
 */
export const LOWEST_TREE_SUN_DEGREES = 12

/**
 * Where the trees' light comes from for a sun position, as a unit vector in the mercator frame the
 * tree layers work in (x east, y south, z up). Azimuth is clockwise from north.
 */
export function treeSunDirection(sun: { elevationDegrees: number; azimuthDegrees: number }): [number, number, number] {
  const elevation = (Math.max(LOWEST_TREE_SUN_DEGREES, Math.min(90, sun.elevationDegrees)) * Math.PI) / 180
  const azimuth = (sun.azimuthDegrees * Math.PI) / 180
  return [Math.sin(azimuth) * Math.cos(elevation), -Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)]
}

/**
 * Which way a standing stem is turned about its own axis, radians counter-clockwise from east. Read
 * off where it stands, so every layer that draws the stem turns it the same way: its baked card
 * shows the side its detailed mesh would, and neither changes when the stand is uploaded again.
 */
export function stemTurn(lng: number, lat: number): number {
  return (seedForCell(Math.round(lng * 1e6), Math.round(lat * 1e6), 0x51ed) / 4294967296) * Math.PI * 2
}

/**
 * The unit cone's widest diameter: its lowest whorl has radius 0.5 + 0.06.
 * The tree layer divides by it so a solid crown is as wide as its stem's
 * `slenderness` says, the same as a billboard's.
 */
export const CONE_BASE_DIAMETER = 1.12

export type ViewingGap = {
  /** Bearing from the eye to the middle of the block, degrees clockwise from north. */
  bearingDegrees: number
  /** Half the gap's angle: wide enough to take in the whole block, degrees. */
  halfAngleDegrees: number
  /** How far out from the eye the timber is left out, metres. */
  lengthMeters: number
}

/** Crown colour, from a dull blue-green to a warm one. */
export function crownColor(tone: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tone))
  return [Math.round(28 + t * 46), Math.round(68 + t * 54), Math.round(44 + t * 28)]
}
