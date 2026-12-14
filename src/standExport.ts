import { canopyAt, cut } from './habitat'
import { trialSpecies, type Preset } from './treegen'
import type { ScenePackage } from './pgmaps/scenePackage'
import type { Settings } from './fixture'

type Catalogue = {
  catalog: Preset[]
  native: { drawing: string; references: { name: string; match: string }[] }[]
}
export function planStand(scene: ScenePackage, settings: Settings, metadata: Catalogue) {
  const { trees: t } = scene
  const { plot } = settings
  if (
    !plot ||
    !t.ids ||
    t.ids.length !== t.count ||
    new Set(t.ids).size !== t.count ||
    t.data.length !== t.count * t.fields.length
  )
    throw Error('Use a BC stand with one stable ID per record.')
  const presets = new Map(metadata.catalog.map((a) => [a.name, a]))
  const column = (name: string) => {
    const index = t.fields.indexOf(name)
    if (index < 0) throw Error('Missing field ' + name)
    return (i: number) => t.data[i * t.fields.length + index]
  }
  const [x, y, z, sp, h, w, tone, form] = ['x', 'y', 'z', 'species', 'height', 'crownWidth', 'tone', 'form'].map(column)
  const references = new Map(metadata.native.map((d) => [d.drawing, d.references]))
  const plants = []
  for (let i = 0; i < t.count; i++) {
    const id = t.ids[i],
      shrub = form(i) === 2
    const drawing = shrub ? 'shrub' : t.species[sp(i)]
    const options = references.get(drawing)
    // A hybrid is never an exact match. Select the same named parent even if the catalogue is sorted differently.
    const link = shrub
      ? { name: trialSpecies.shrub, match: 'illustrative' }
      : (options?.find((a) => a.match === 'species') ??
        options?.find((a) => a.match === 'parent' && a.name === 'White Spruce'))
    const preset = link && presets.get(link.name)
    if (!link || !preset) throw Error('No mapped TreeGen asset for ' + drawing + ' (' + id + ').')
    if (
      ![x(i), y(i), z(i), h(i), w(i), tone(i)].every(Number.isFinite) ||
      h(i) <= 0 ||
      w(i) <= 0 ||
      ![0, 1, 2].includes(form(i))
    )
      throw Error('Invalid placement ' + id)
    const row = {
      id,
      x: x(i),
      y: y(i),
      z: z(i),
      drawing,
      form: form(i),
      height: h(i),
      width: w(i),
      tone: tone(i),
      species: preset.name,
      key: preset.key,
      match: link.match,
    }
    plants.push(row)
    if (shrub) {
      const open = (settings.harvest && cut(row.x, row.y)) || (settings.lidar && canopyAt(plot, row.x, row.y)?.gap)
      // These companions only illustrate the microsite. They have separate IDs
      // and are excluded from stem and cover measurements.
      const species = open ? 'Fireweed' : row.tone < 0.5 ? 'Twinflower' : 'Boreal Bunchberry'
      const herb = presets.get(species)
      if (!herb) throw Error('Missing herb ' + species)
      plants.push({
        ...row,
        id: id + '-herb',
        x: row.x + (row.x < 0 ? 0.78 : -0.78),
        drawing: 'herb',
        form: null,
        species,
        key: herb.key,
        width: null,
        height: null,
        match: 'illustrative',
      })
    }
  }
  return plants
}
