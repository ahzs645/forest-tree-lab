import type { ForestMesh } from './pgmaps/forest'
import type { BankModel } from './bank'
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
export function specimen(drawing: TreeDrawingId, variant: number, branchlets = false, shared = false) {
  const model = selectedModel({ drawing, variant, shared })
  if (model) return { ...describe(drawing), variant, branchlets: true, mesh: restoreMesh(model) }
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

// Only the selected drawing stays resident. An earlier request cannot
// overwrite a newer selection because the viewer installs it after its token check.
let resident: BankModel | undefined
export function installBankModel(model: BankModel) {
  resident = model
}
export function selectedModel(s: { shared: boolean; drawing: TreeDrawingId; variant: number }) {
  if (!s.shared) return undefined
  if (!resident || resident.row.drawing !== s.drawing || resident.row.variant !== s.variant)
    throw Error('Shared model has not loaded')
  return resident
}
export function restoreMesh({ mesh }: BankModel): ForestMesh {
  return {
    attributes: {
      positions: {
        size: 3,
        value: Float32Array.from(mesh.positions, (x, i) => (i % 3 === 2 ? x : x * CONE_BASE_DIAMETER)),
      },
      normals: {
        size: 3,
        value: Float32Array.from(mesh.normals, (x, i) => (i % 3 === 2 ? x : x / CONE_BASE_DIAMETER)),
      },
      bark: { size: 1, value: Float32Array.from(mesh.bark) },
      uvs: { size: 2, value: Float32Array.from(mesh.uvs) },
    },
    indices: { size: 1, value: Uint16Array.from(mesh.indices) },
  }
}
