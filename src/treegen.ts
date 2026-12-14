// Generator identities are separate from PGMaps drawing IDs. A material change
// must never alter which species enter the export.
export const revision = '853b3780c6585df8fe5e91f49d39dac7dafa399c'
const legacy = new Set(['Norfolk Island Pine', 'Paraná Pine', 'Bunya Pine', 'Wollemi Pine', 'Japanese Umbrella Pine'])
export const coniferExport = (item: { name: string; botanicalName?: string }) =>
  /^(Pinus|Picea) /.test(item.botanicalName ?? '') || legacy.has(item.name)

export const trialSpecies = {
  pine: 'Lodgepole Pine',
  spruce: 'White Spruce',
  fir: 'Subalpine Fir',
  douglasFir: 'Douglas Fir',
  hemlock: 'Western Hemlock',
  westernRedcedar: 'Western Redcedar',
  shrub: 'Common Snowberry',
} as const
export function hasTrial(drawing: string, variant: number) {
  return Object.hasOwn(trialSpecies, drawing) && (variant === 0 || (variant === 1 && drawing !== 'shrub'))
}
export const groundPlants = ['Twinflower', 'Boreal Bunchberry', 'Fireweed', trialSpecies.shrub]
export type Preset = {
  name: string
  key: string
  kind: string
  botanicalName?: string
  leafOpacity?: number
  nativeCountries: string[]
  countrySource?: string
  autumn: boolean
  woody: boolean
  isTree: boolean
}

export function foliage(species: string, fraction: number) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw Error('Invalid autumn fraction')
  if (species === 'Western Larch') {
    // TreeGen excludes needles from its colour progression. Interpolate the
    // larch palette explicitly without changing shoot positions or density.
    const blend = (from: number[], to: number[]) =>
      '#' +
      from
        .map((v, i) =>
          Math.round(v + (to[i] - v) * fraction)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    return { leaf: blend([119, 155, 64], [205, 132, 28]), tips: blend([139, 180, 106], [255, 204, 73]) }
  }
  if (species === 'Quaking Aspen')
    return { leaf: '#62883a', tips: '#a2be55', autumn: fraction, autumnColour: '#e2a328' }
  return fraction ? { autumn: fraction } : {}
}
