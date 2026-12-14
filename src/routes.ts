import { treeDrawing, type TreeDrawingId, PACKAGE_SPECIES_IDS, type TreeSpeciesId } from './pgmaps/forest'
import { finalStandForEngine, SCENE_TREE_FIELDS } from './pgmaps/sceneComponents'
import type { ScenePackage } from './pgmaps/scenePackage'
type Trees = ScenePackage['trees']

// Measure the actual outbound table before packing transfers its buffers.
// A matching species label alone cannot identify the worker's geometry.
export function treeRoutes(request: Trees, sent: Trees, caps?: string[]) {
  const read = (table: Trees) => {
    const column = table.fields.indexOf('species')
    if (column === -1 || table.count * table.fields.length !== table.data.length) throw Error('Invalid stem table')
    return (index: number) => {
      const name = table.species[table.data[index * table.fields.length + column]]
      if (!name) throw Error('Unresolved species index')
      return name
    }
  }
  if (request.count !== sent.count) throw Error('Stem count changed during species negotiation')
  const requested = read(request)
  const delivered = read(sent)
  const groups = new Map<
    TreeDrawingId,
    {
      requested: TreeSpeciesId
      sent: TreeSpeciesId
      count: number
      drawing?: TreeDrawingId
      sentDrawing?: TreeDrawingId
    }
  >()
  function form(t: Trees, i: number) {
    const column = t.fields.indexOf('form')
    const v = column === -1 ? 0 : t.data[i * t.fields.length + column]
    return v === 2 ? 'shrub' : v === 1 ? 'young' : undefined
  }
  let substituted = 0
  for (let i = 0; i < request.count; i++) {
    const from = requested(i),
      to = delivered(i)
    const drawing = treeDrawing(from, form(request, i))
    const sentDrawing = treeDrawing(to, form(sent, i))
    const group = groups.get(drawing) ?? {
      requested: from,
      sent: to,
      count: 0,
      ...(drawing !== from ? { drawing, sentDrawing } : {}),
    }
    if (group.sent !== to) throw Error('Inconsistent species substitution')
    group.count++
    groups.set(drawing, group)
    if (from !== to) substituted++
  }
  // Evaluate the full list separately. Do not send these test stems.
  const all = {
    fields: SCENE_TREE_FIELDS,
    species: PACKAGE_SPECIES_IDS,
    data: PACKAGE_SPECIES_IDS.flatMap((_, i) => SCENE_TREE_FIELDS.map((field) => (field === 'species' ? i : 0))),
    count: PACKAGE_SPECIES_IDS.length,
  }
  const mapped = read(caps ? finalStandForEngine(all, caps) : all)
  const catalogue = PACKAGE_SPECIES_IDS.map((name, i) => ({ requested: name, sent: mapped(i) }))
  return {
    count: request.count,
    substituted,
    formsSent: sent.fields.includes('form'),
    stand: [...groups.values()],
    catalogue,
  }
}
export type TreeRoutes = ReturnType<typeof treeRoutes>
