import {
  CONE_BASE_DIAMETER,
  drawingSpecies,
  TREE_DRAWING_IDS,
  type TreeDrawingId,
  type TreeSpeciesId,
} from './pgmaps/forest'
import { drawingCrownRatio, drawingPalette, TREE_DRAWINGS } from './pgmaps/impostor'
import { bakedTreeMesh } from './pgmaps/impostorBake'

// Botanical identity is independent of an engine's preset name or numeric index.
// Interior spruce is a complex. Neither parent represents the whole complex.
const taxa: Record<TreeSpeciesId, string> = {
  pine: 'Pinus contorta',
  spruce: 'Picea glauca × engelmannii',
  fir: 'Abies lasiocarpa',
  douglasFir: 'Pseudotsuga menziesii',
  aspen: 'Populus tremuloides',
  birch: 'Betula papyrifera',
  hemlock: 'Tsuga heterophylla',
  blackSpruce: 'Picea mariana',
  cottonwood: 'Populus trichocarpa',
  westernRedcedar: 'Thuja plicata',
  westernLarch: 'Larix occidentalis',
  ponderosaPine: 'Pinus ponderosa',
  sitkaSpruce: 'Picea sitchensis',
  yellowCedar: 'Callitropsis nootkatensis',
  redAlder: 'Alnus rubra',
  bigleafMaple: 'Acer macrophyllum',
  garryOak: 'Quercus garryana',
}
export function describe(drawing: TreeDrawingId) {
  const species = drawingSpecies(drawing)
  const form = drawing === 'shrub' ? 'shrub' : drawing.endsWith('Young') ? 'young' : 'mature'
  return {
    id: 'pgmaps/' + drawing,
    drawing,
    form,
    species,
    label: TREE_DRAWINGS[drawing].label,
    botanicalName: form === 'shrub' ? null : taxa[species],
    crownRatio: drawingCrownRatio(drawing),
    crownBase: TREE_DRAWINGS[drawing].crownBase,
    palette: drawingPalette(drawing),
  }
}
export const drawings = TREE_DRAWING_IDS.map(describe)
export function specimen(drawing: TreeDrawingId, variant: number, branchlets = false) {
  return { ...describe(drawing), variant, branchlets, mesh: bakedTreeMesh(drawing, variant, { branchlets }) }
}
export function linksFor(asset: ReturnType<typeof describe>, catalog: { name: string; botanicalName: string }[]) {
  if (!asset.botanicalName) return []
  const parents = ['Picea glauca', 'Picea engelmannii']
  return catalog.flatMap(({ name, botanicalName }) => {
    const match =
      asset.botanicalName === botanicalName
        ? 'species'
        : asset.species === 'spruce' && parents.includes(botanicalName)
          ? 'parent'
          : null
    return match ? [{ name, botanicalName, match }] : []
  })
}

// Normalized for any baker that wants the same textured, indexed triangles.
// Scale x and y by the crown width, z by the height. Normals use inverse scale.
export function indexedMesh(drawing: TreeDrawingId, variant: number) {
  const {
    mesh: { attributes, indices },
    palette,
  } = specimen(drawing, variant, true)
  return {
    positions: Array.from(attributes.positions.value, (value, axis) =>
      axis % 3 === 2 ? value : value / CONE_BASE_DIAMETER,
    ),
    normals: Array.from(attributes.normals.value, (value, axis) =>
      axis % 3 === 2 ? value : value * CONE_BASE_DIAMETER,
    ),
    bark: Array.from(attributes.bark?.value ?? new Float32Array(attributes.positions.value.length / 3)),
    uvs: attributes.uvs && Array.from(attributes.uvs.value),
    indices: Array.from(indices.value),
    palette,
  }
}
