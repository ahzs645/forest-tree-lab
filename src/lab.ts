import { hasTrial, trialSpecies, revision, foliage, groundPlants, type Preset } from './treegen'
import { showSample } from './canopyMap'
import { habitatReport, hasFloor, landscapeDefaults, plotDrawings } from './habitat'
import { loadModel, type BankModel } from './bank'
import { stands } from './stands'
import { treeRoutes, type TreeRoutes } from './routes'
import { withBase } from './url'
import { drawings, describe, installBankModel, selectedModel } from './assets'
import { initial, fixture, type Settings } from './fixture'
import { native } from './native'
import { external } from './external'
import { compare, full } from './metrics'
import { depthTrial } from './depth'
import { load, preview, presetDefaults } from './generator.js'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const right = el('right'),
  reference = el('reference') as HTMLCanvasElement
declare const __INTEGRATIONS__: string[]
const setup = new Set<string>()
for (const button of document.querySelectorAll<HTMLButtonElement>('#modes button')) {
  const id = button.dataset.value!
  if (id === 'native' || __INTEGRATIONS__.includes(id)) continue
  button.disabled = true
  const step = id === 'treegen' ? 'npm run treegen' : 'npm run workers -- <folder>'
  button.title = 'Enable with ' + step
  setup.add(step)
}
if (setup.size) {
  el('setup').hidden = false
  el('setup').textContent =
    'Enable optional tabs with ' + [...setup].join(' and ') + '. Restart the server after setup.'
}
el('bankToggle').hidden = !__INTEGRATIONS__.includes('shared')
const front = native(reference)
reference.addEventListener('webglcontextlost', () => failure('Lost the reference context. Reload the lab.'))
let s = { ...initial },
  mode = 'native',
  views = 8,
  rect = { ...full }
let back: ReturnType<typeof native> | undefined,
  worker: ReturnType<typeof external> | undefined,
  gen: ReturnType<typeof preview> | undefined
let catalog: Awaited<ReturnType<typeof load>>,
  token = 0,
  available = false
let pinned: { canvas: HTMLCanvasElement; mode: string; settings: Settings; name: string; stats: unknown } | undefined
let measured: HTMLCanvasElement | undefined
let metrics: ReturnType<typeof compare> | undefined,
  stats: Record<string, unknown> = {},
  run: unknown,
  blink = 0,
  box: HTMLDivElement | undefined
const label = () => (s.plot ? stands[s.plot].name : describe(s.drawing).label)
let plotModels: BankModel[] = []
function displayRoutes(routes: TreeRoutes) {
  el('routing').hidden = false
  const changes = routes.catalogue.filter((r) => r.requested !== r.sent)
  el('routeSummary').textContent =
    routes.count.toLocaleString() +
    (s.understorey ? ' stems and patches · ' : routes.count === 1 ? ' tree · ' : ' trees · ') +
    routes.substituted +
    (routes.substituted === 1 ? ' species substitution in this scene' : ' species substitutions in this scene')
  el('provenance').textContent = s.shared
    ? 'One shared drawing. The model hash is recorded separately from species labels.'
    : mode === 'native'
      ? plotModels.length
        ? 'Native cards baked from verified bank meshes.'
        : 'Native PGMaps drawings.'
      : 'Species labels sent to the worker. The renderer selects geometry and variants.'
  el('routeList').replaceChildren(
    ...routes.stand.map((row) => {
      const node = document.createElement('span')
      node.textContent =
        describe(row.drawing ?? row.requested).label +
        ((row.sentDrawing ?? row.sent) === (row.drawing ?? row.requested)
          ? ''
          : ' → ' + describe(row.sentDrawing ?? row.sent).label) +
        ' × ' +
        row.count
      return node
    }),
  )
  el('compatibility').textContent = changes.length
    ? 'Full catalogue check · ' +
      changes.length +
      ' of ' +
      routes.catalogue.length +
      ' species would be substituted. ' +
      changes.map((r) => describe(r.requested).label + ' → ' + describe(r.sent).label).join(' · ')
    : 'Full catalogue check · All ' + routes.catalogue.length + ' species labels are supported.'
}
function status(msg: string, ok = true) {
  available = ok
  el('status').textContent = msg
  el('status').className = ok ? '' : 'error'
  for (const id of ['pin', 'measure', 'blink', 'glb', 'canopy', 'png', 'report'])
    (el(id) as HTMLButtonElement).disabled = !ok
}
function failure(e: unknown) {
  status(String(e), false)
}
function save(name: string, data: unknown) {
  const blob =
    data instanceof Blob
      ? data
      : data instanceof ArrayBuffer
        ? new Blob([data])
        : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function surface() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 440
  return canvas
}
function snapshot(canvas: HTMLCanvasElement) {
  const c = surface(),
    ctx = c.getContext('2d')!
  ctx.drawImage(canvas, 0, 0, 440, 440)
  const pixels = ctx.getImageData(0, 0, 440, 440).data
  let varied = false
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2]) {
      varied = true
      break
    }
  if (!varied) throw Error('Empty frame. Wait for the worker or check the camera.')
  return { canvas: c, pixels }
}
function current() {
  return right.querySelector('canvas')!
}
function measure() {
  const l = snapshot(pinned?.canvas ?? reference),
    r = snapshot(current())
  const v = compare(l.pixels, r.pixels, 440, rect)
  measured = r.canvas
  metrics = v
  el('apply').hidden = !worker || rect.w >= 1 || v.darkStops == null
  const fields = [
    ['Reference luma', v.reference.toFixed(1)],
    ['Candidate luma', v.candidate.toFixed(1)],
    ['Mean error', v.mae.toFixed(1)],
  ]
  if (mode === 'native' && !pinned && !hasFloor(s) && v.overlap != null)
    fields.push(
      ['Mask overlap', (v.overlap * 100).toFixed(1) + '%'],
      ['Area error', v.areaError == null ? '—' : (v.areaError * 100).toFixed(1) + '%'],
    )
  else if (mode !== 'treegen' && rect.w < 1 && v.darkStops != null)
    fields.push(
      ['Darker quartile', v.darkReference + ' → ' + v.darkCandidate],
      ['Trial correction', v.darkStops.toFixed(2) + ' stops'],
    )
  el('scores').replaceChildren(
    ...fields.map(([label, value]) => {
      const div = document.createElement('div'),
        b = document.createElement('strong')
      div.textContent = label
      b.textContent = value
      div.append(b)
      return div
    }),
  )
  return v
}
function attempt(fn: () => void) {
  try {
    fn()
  } catch (e) {
    el('results').textContent = String(e)
  }
}
function stopBlink() {
  clearInterval(blink)
  blink = 0
  el('blink').textContent = 'Blink'
  el('swapped')?.remove()
}
function resetMetrics() {
  stopBlink()
  el('scores').replaceChildren()
  el('results').textContent = ''
  el('apply').hidden = true
  measured = undefined
  run = metrics = undefined
}
function setActive(id: string, value: unknown) {
  for (const b of el(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === String(value))
}
const controls = ['distance', 'azimuth', 'elevation', 'hour', 'exposure', 'canopyEV', 'groundEV'] as const
function sync() {
  input('trial').checked = s.trial
  el('mipToggle').hidden = !!s.plot || mode !== 'native' || !(s.shared || s.branchlets)
  input('limitMips').checked = s.limitMips
  input('drawing').value = describe(s.drawing).label
  input('plot').value = s.plot ?? ''
  input('adaptive').checked = s.adaptive
  input('competition').checked = s.competition
  for (const k of ['lidar', 'harvest', 'understorey', 'floor'] as const) input(k).checked = s[k]
  input('age').value = String(s.age)
  input('visibility').value = String(s.visibility)
  for (const field of controls) input(field).value = String(s[field])
  for (const field of ['stand', 'projected', 'branchlets', 'shared'] as const) input(field).checked = s[field]
  for (const id of ['variant', 'views', 'modes'])
    setActive(id, id === 'variant' ? s.variant : id === 'views' ? views : mode)
}
function supportsLight() {
  return mode === 'native' || !!(stats.capabilities as string[] | undefined)?.includes('forest-light-v1')
}
function updateLabels() {
  const scene = fixture(s)
  const asset = describe(s.drawing)
  const plot = s.plot && stands[s.plot]
  el('title').textContent = label()
  el('identity').textContent = plot
    ? plot.bec +
      ' · ' +
      plot.age +
      ' years · ' +
      plot.closure +
      '% closure · ' +
      plot.stems.toLocaleString() +
      ' stems/ha'
    : (asset.botanicalName ?? 'Alder and willow form')
  el('adaptiveToggle').hidden = el('competitionToggle').hidden = !plot
  el('layers').hidden = el('lighting').hidden = !plot
  el('cutAge').hidden = !s.harvest
  el('habitat').hidden = !hasFloor(s)
  el('purdenBoundary').hidden = s.plot !== 'purden'
  el('sample').hidden = !s.plot || !s.lidar
  if (s.plot && s.lidar) {
    const map = el('canopyMap') as HTMLCanvasElement
    const key = s.plot + String(s.harvest)
    if (map.dataset.key !== key) {
      showSample(map, s.plot, s.harvest, el('sampleValue'))
      map.dataset.key = key
    }
  }
  input('floor').disabled = s.understorey || s.harvest || s.lidar || s.visibility > 0
  input('floor').checked = hasFloor(s)
  input('exposure').parentElement!.hidden = !!plot && mode === 'native'
  const linked = supportsLight()
  for (const k of ['canopyEV', 'groundEV']) input(k).disabled = !hasFloor(s) || (!linked && pinned !== undefined)
  el('lightNote').textContent = !hasFloor(s)
    ? 'Enable the forest floor to adjust canopy and ground separately.'
    : !linked
      ? pinned
        ? 'Unpin to adjust the native reference. This worker lacks separate lighting.'
        : 'Only the native reference supports separate lighting with this worker.'
      : mode === 'native' || pinned
        ? 'Canopy and ground adjust the right view independently.'
        : 'Canopy and ground adjust both views. Pin a reference to adjust only the right view. Worker exposure adjusts the entire right view.'
  el('landscape').textContent = s.harvest && s.lidar && s.understorey ? 'Clear layers' : 'Try all layers'
  if (hasFloor(s)) {
    const { inventory: v, wood: w, lidar } = habitatReport(scene, s)!
    el('habitat').textContent = [
      v.mature.toLocaleString() + ' mature trees',
      ...(s.understorey
        ? [
            v.shrub + ' shrub patches',
            v.young + ' young conifers',
            s.plot === 'tabor' ? 'VRI shrub target 10% at 1 m' : 'Shrub cover unknown · trial target 6% at 1 m',
          ]
        : []),
      ...(s.harvest ? [w.stump + ' stumps', w.log + ' logs', w.felled + ' windfalls', w.snag + ' snags'] : []),
      ...(lidar
        ? [
            'LiDAR ' +
              lidar.dates[0].slice(0, 4) +
              ' · ' +
              ((lidar.gapPixels * 100) / lidar.measuredPixels).toFixed(2) +
              '% of measured area below 4 m',
          ]
        : []),
    ].join(' · ')
  }
  el('trialToggle').hidden = !!plot || !__INTEGRATIONS__.includes('trial') || mode === 'treegen'
  input('trial').disabled = !hasTrial(s.drawing, s.variant)
  const compare = el('trialCompare') as HTMLAnchorElement
  compare.hidden = !s.trial || el('trialToggle').hidden
  if (!compare.hidden) compare.href = withBase('/trial/bank/' + s.drawing + '-' + s.variant + '.png')
  el('trialNote').hidden = el('trialToggle').hidden || (!s.trial && !input('trial').disabled)
  el('trialNote').textContent = s.trial
    ? (s.drawing === 'shrub'
        ? 'Common snowberry · illustrative'
        : s.drawing === 'spruce'
          ? 'White spruce · parent proxy for interior spruce'
          : trialSpecies[s.drawing as keyof typeof trialSpecies]) + ' · Compiled with PGMaps foliage and colours.'
    : 'Available for lodgepole pine, interior spruce (proxy), subalpine fir, Douglas-fir, western hemlock, western redcedar and shrub (variant 1).'
  input('plot').disabled = mode === 'treegen'
  for (const field of ['drawing', 'shared', 'stand', 'branchlets'])
    input(field).parentElement!.hidden = !!plot || (field === 'shared' && !__INTEGRATIONS__.includes('shared'))
  el('sweep').hidden = el('depth').hidden = !!plot
  input('distance').min = plot ? '80' : '12'
  el('unpin').textContent = plot ? 'Use live reference' : 'Use mesh'
  el('guidance').textContent = plot
    ? 'Simulated hectare · BC VRI 2025 record ' +
      plot.featureId +
      '. Species weights approximate the recorded mix.' +
      (s.adaptive ? ' Density increases inside 220 m and reaches its maximum at 120 m.' : '') +
      (hasFloor(s) ? ' Workers use photographic mode for visibility at this scale.' : '') +
      (s.harvest ? ' Harvest and windthrow are hypothetical.' : '') +
      (s.understorey
        ? ' Shrubs and young conifers are shared. The native ground includes illustrative moss and herb patches.'
        : '') +
      (s.competition
        ? ' Crown competition varies the live crown base with the height and distance of neighbours within 6 m. This is an experimental estimate.'
        : '')
    : 'Drag over the right view to compare a matching patch. Pin a worker to compare with another engine under the same camera. All stands here are synthetic.'
  el('sun').textContent =
    '21 June · ' + s.hour + ':00 PDT · Sun ' + scene.environment!.sunPosition.elevationDegrees.toFixed(1) + '°'
  for (const id of [...controls, 'roughness', 'transmission', 'opacity', 'autumn', 'roots']) {
    const node = input(id)
    node.parentElement!.querySelector('output')!.textContent =
      node.value +
      (id === 'distance'
        ? ' m'
        : id === 'hour'
          ? ':00'
          : id === 'exposure' || id.endsWith('EV')
            ? ' EV'
            : ['elevation', 'azimuth'].includes(id)
              ? '°'
              : '')
  }
  el('nativeControls').hidden = mode !== 'native'
  el('worldControls').hidden = mode !== 'worldgen'
  el('forestProgress').hidden = !plot
  el('forestGlb').hidden = !plot || !__INTEGRATIONS__.includes('treegen')
  el('generator').hidden = mode !== 'treegen'
  el('target').textContent = mode === 'native' ? views + '-view card' : el('modes').querySelector('.on')!.textContent
  el('source').textContent = pinned
    ? pinned.name
    : plot
      ? mode === 'native'
        ? hasFloor(s)
          ? 'Original stand'
          : s.competition
            ? 'Standard crowns · 8 views'
            : 'Fixed · 8 views'
        : 'Native · 8 views'
      : s.shared
        ? 'Shared mesh'
        : 'Native mesh'
  if (plot && mode === 'native')
    el('target').textContent =
      (hasFloor(s) ? 'Landscape' : s.competition ? 'Competition' : s.adaptive ? 'Adaptive' : 'Fixed') +
      ' · ' +
      views +
      ' views'
  input('stand').disabled = mode === 'treegen'
  input('branchlets').disabled = mode !== 'native' || s.shared
  input('branchlets').checked = s.shared || s.branchlets
  input('shared').disabled = mode === 'treegen'
  input('exposure').disabled = ['native', 'treegen'].includes(mode)
}
function redraw() {
  resetMetrics()
  updateLabels()
  const t = performance.now()
  if (s.plot && __INTEGRATIONS__.includes('shared') && !plotModels.length) return
  if (!pinned) {
    const referenceSettings =
      s.plot && mode === 'native'
        ? hasFloor(s)
          ? { ...s, ...landscapeDefaults, floor: true }
          : s.competition
            ? { ...s, competition: false }
            : { ...s, adaptive: false }
        : s
    const v = front.draw(referenceSettings, s.plot ? 8 : 0, plotModels)
    el('cost').textContent = v.triangles.toLocaleString() + ' tris · ' + v.ms.toFixed(1) + ' ms'
  }
  if (back) {
    const v = back.draw(s, views, plotModels)
    const trees = fixture(s).trees
    const routes = treeRoutes(trees, trees)
    displayRoutes(routes)
    stats = { ...v, views, routes, sharedModel: selectedModel(s)?.row }
    el('timing').textContent = v.triangles.toLocaleString() + ' tris · ' + v.ms.toFixed(1) + ' ms'
    status(
      (s.shared ? 'Shared geometry · ' : 'PGMaps tree layer · ') +
        (v.rebuild
          ? s.trial
            ? 'includes compiled card upload'
            : 'includes CPU bake and upload'
          : 'warm draw with pixel readback') +
        ' · 440 × 440 px',
    )
    attempt(measure)
  } else if (gen) {
    const species = input('recipe').value
    const asset = selectedPreset()
    if (!asset) {
      gen.clear()
      el('leaves').hidden = true
      stats = { revision: catalog.revision, match: 'unmapped' }
      el('timing').textContent = ''
      status(
        species ? 'Choose a listed preset.' : 'No reference selected for ' + label() + '. Choose a preset to compare.',
        false,
      )
      return
    }
    const seed = Number(input('seed').value)
    if (!input('seed').value || !Number.isInteger(seed) || seed < 0 || seed > 999999)
      throw Error('Use a seed from 0 to 999999.')

    const recipe = {
      species,
      seed,
      ...(asset.woody ? { barkSource: input('barkSource').value, roughness: +input('roughness').value } : {}),
      ...(asset.isTree
        ? {
            surfaceRoots: +input('roots').value,
            ...(input('moss').checked ? { epiphytes: { species: 'Cushion Moss' } } : {}),
          }
        : {}),
      ...(asset.autumn ? foliage(species, +input('autumn').value) : {}),
      detail: 'balanced',
      resolution: 256,
      ...(asset.leafOpacity != null
        ? {
            leafOpacity: +input('opacity').value,
            transmission: +input('transmission').value,
          }
        : {}),
    }
    const triangles = gen.draw(recipe, s, fixture(s).environment!.sunPosition)
    const link = catalog.native
      .find((a: { drawing: string }) => a.drawing === s.drawing)
      .references.find((a: { name: string }) => a.name === species)
    stats = {
      triangles,
      recipe,
      key: asset.key,
      botanicalName: asset.botanicalName,
      countrySource: asset.countrySource,
      revision: catalog.revision,
      match: link?.match ?? 'independent',
    }
    el('timing').textContent = triangles.toLocaleString() + ' tris'
    el('leaves').hidden = !gen.attached()
    el('recipeInfo').textContent = [
      asset.key,
      asset.nativeCountries.includes('canada') ? 'Native to Canada · verify local habitat' : '',
      asset.name === 'Quaking Aspen' || asset.name === 'Western Larch' ? 'Illustrative BC seasonal colours' : '',
      input('moss').checked ? 'Illustrative cushion moss' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    status(
      [
        asset.botanicalName || asset.kind,
        link?.match === 'species' ? 'Same species' : link ? 'Spruce parent only' : 'Independent reference',
        'fit to size',
        Math.round(performance.now() - t) + ' ms',
      ].join(' · '),
    )
  } else if (worker) worker.update(s)
}
function dispose() {
  ++token
  back?.dispose()
  back = undefined
  worker?.dispose()
  worker = undefined
  gen?.dispose()
  gen = undefined
  right.replaceChildren()
  rect = { ...full }
  box = undefined
}
function selectedPreset(): Preset | undefined {
  return catalog.catalog.find((a: Preset) => a.name === input('recipe').value)
}
function fillCollection() {
  const group = input('collection').value
  const references = new Set(
    catalog.native.flatMap((d: { references: { name: string }[] }) => d.references.map((r) => r.name)),
  )
  const options = (catalog.catalog as Preset[]).filter(
    (a) =>
      group === 'all' ||
      (group === 'canada' && a.nativeCountries.includes('canada')) ||
      (group === 'bc' && references.has(a.name)) ||
      (group === 'ground' && groundPlants.includes(a.name)),
  )
  el('recipes').replaceChildren(...options.map((a) => new Option(a.botanicalName || a.kind, a.name)))
  input('recipe').placeholder = 'Search ' + options.length.toLocaleString() + ' presets'
  return options
}
function defaults() {
  const asset = selectedPreset()
  const spec = asset ? presetDefaults(asset.name) : {}
  for (const k of ['transmission', 'roughness', 'opacity']) {
    input(k).value = String(k === 'opacity' ? (spec.leafOpacity ?? 1) : (spec[k] ?? 1))
    input(k).disabled = k === 'roughness' ? !asset?.woody : spec.leafOpacity == null
  }
  input('barkSource').value = 'native'
  input('barkSource').disabled = !asset?.woody
  input('autumn').disabled = !asset?.autumn
  input('roots').disabled = input('moss').disabled = !asset?.isTree
  input('roots').value = input('autumn').value = '0'
  input('moss').checked = false
  const link = el('rangeSource') as HTMLAnchorElement
  link.hidden = !asset?.countrySource
  link.href = asset?.countrySource ?? ''
  el('recipeInfo').textContent = ''
  el('leaves').hidden = true
}
async function mount() {
  dispose()
  if (s.plot || !s.shared || !hasTrial(s.drawing, s.variant)) s.trial = false
  resetMetrics()
  stats = {}
  plotModels = []
  el('routing').hidden = true
  sync()
  updateLabels()
  delete el('timing').dataset.exposure
  delete el('timing').dataset.frames
  delete el('timing').dataset.lighting
  el('timing').textContent = ''
  status('Preparing ' + mode + '…', false)
  const ticket = token
  if (s.plot && __INTEGRATIONS__.includes('shared')) {
    const url = new URL(withBase('/shared/bank/'), location.href)
    const models = await Promise.all(
      plotDrawings(s.plot, s.understorey).map((drawing) => loadModel(url, drawing, s.variant)),
    )
    if (ticket !== token) return
    plotModels = models
  }
  if (s.shared) {
    const model = await loadModel(
      new URL(withBase(s.trial ? '/trial/bank/' : '/shared/bank/'), location.href),
      s.drawing,
      s.variant,
      s.trial && mode === 'native',
    )
    if (ticket !== token) return
    if (
      s.trial &&
      (model.row.reference?.revision !== revision ||
        model.row.reference.recipe.species !== trialSpecies[s.drawing as keyof typeof trialSpecies])
    )
      throw Error('Rebuild the TreeGen trial for this generator.')
    if (model.row.species !== describe(s.drawing).species) throw Error('Shared model species mismatch')
    if (mode === 'smartimposter' && !model.row.smartId)
      throw Error('SmartImposter has no atlas for this variant. Select Variant 1 or turn off Shared geometry.')
    installBankModel(model)
    if (s.trial && model.row.reference)
      el('trialNote').textContent +=
        ' ' +
        model.row.reference.source.triangles.toLocaleString() +
        ' → ' +
        model.row.triangles.toLocaleString() +
        ' triangles.'
  }
  if (mode === 'native') {
    const canvas = surface()
    right.append(canvas)
    back = native(canvas)
  } else if (mode === 'treegen') {
    catalog ??= await load()
    if (ticket !== token) return
    if (!el('barkSource').childElementCount) {
      const donors = (catalog.catalog as Preset[]).filter((a) => a.isTree && a.woody)
      el('barkSource').append(new Option('This species', 'native'), ...donors.map((a) => new Option(a.name, a.name)))
    }
    input('collection').value = 'all'
    fillCollection()
    const match = catalog.native.find((a: { drawing: string }) => a.drawing === s.drawing).references[0]
    input('recipe').value = match?.name ?? ''
    defaults()
    const canvas = surface()
    right.append(canvas)
    gen = preview(canvas)
  } else {
    worker = external(right, mode, s, status, (m) => {
      const linked = supportsLight()
      stats = { ...stats, ...m }
      if (linked !== supportsLight()) updateLabels()
      if (m.routes) displayRoutes(m.routes as TreeRoutes)
      const geometry = m.representation as { components: number; binnedTrees: number } | undefined
      if (mode === 'nanite' && !s.shared && geometry) {
        el('provenance').textContent =
          'Nanite reports ' +
          geometry.components.toLocaleString() +
          (supportsLight() ? ' instanced branch crowns and ' : ' simplified crown shapes and ') +
          geometry.binnedTrees.toLocaleString() +
          ' mesh trees. These counts are independent of species substitutions.'
      }
      if (m.drawn != null) {
        el('timing').dataset.frames = 'true'
        if (m.forestLight)
          el('timing').dataset.lighting = JSON.stringify({
            ...(m.forestLight as object),
            samples: m.samples,
            visibilityKm: m.visibilityKm,
          })
        const sun = m.sun as { exposure?: number } | undefined
        if (sun?.exposure != null) el('timing').dataset.exposure = String(sun.exposure)
      }
      el('timing').textContent =
        m.samples != null ? m.samples + ' samples' : m.completedFps != null ? m.completedFps + ' completed fps' : ''
    })
  }
  redraw()
}
function start() {
  if (s.plot || mode !== 'native' || !(s.shared || s.branchlets)) s.limitMips = false
  const task = mount(),
    ticket = token
  void task.catch((e) => {
    if (ticket === token) failure(e)
  })
}
function refresh() {
  try {
    redraw()
  } catch (e) {
    failure(e)
  }
}
input('trial').onchange = () => {
  s.trial = input('trial').checked
  if (s.trial) s.shared = true
  unpin()
  start()
}
input('limitMips').onchange = () => {
  s.limitMips = input('limitMips').checked
  refresh()
}
input('plot').onchange = () => {
  const value = input('plot').value
  Object.assign(s, landscapeDefaults)
  s.plot = value === 'tabor' || value === 'purden' ? value : null
  s.stand = s.shared = s.adaptive = s.competition = s.branchlets = false
  s.distance = s.plot ? 110 : 36
  s.azimuth = s.elevation = 0
  unpin()
  start()
}
for (const a of drawings) el('drawing').append(new Option(a.label, a.label))
input('drawing').onchange = () => {
  const a = drawings.find((a) => a.label === input('drawing').value)
  if (!a) {
    sync()
    return
  }
  s.drawing = a.drawing
  s.distance = a.form === 'young' ? 15 : a.form === 'shrub' ? 12 : 36
  start()
}
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-value]'))
  b.onclick = () => {
    const v = b.dataset.value!
    if (b.parentElement!.id === 'modes') {
      mode = v
      if (mode === 'treegen') {
        if (s.plot) {
          Object.assign(s, landscapeDefaults)
          s.plot = null
          s.adaptive = s.competition = false
          s.distance = 36
          unpin()
        }
        s.stand = false
        s.shared = false
      }
      if (mode !== 'native') s.branchlets = false
    } else if (b.parentElement!.id === 'views') views = Number(v)
    else s.variant = Number(v)
    start()
  }
for (const field of controls)
  input(field).oninput = () => {
    if (field === 'distance' && s.adaptive && worker) {
      input(field).parentElement!.querySelector('output')!.textContent = input(field).value + ' m'
      return
    }
    s[field] = Number(input(field).value)
    refresh()
  }
// A different adaptive distance can change the inventory. Repost the whole
// plot on release, never a camera-only update with stale trees.
input('distance').onchange = () => {
  if (!s.adaptive || !worker) return
  s.distance = Number(input('distance').value)
  start()
}
for (const k of [
  'stand',
  'projected',
  'branchlets',
  'shared',
  'adaptive',
  'competition',
  'understorey',
  'lidar',
  'harvest',
  'floor',
] as const)
  input(k).onchange = () => {
    s[k] = input(k).checked
    if (!hasFloor(s)) {
      s.canopyEV = s.groundEV = 0
    }
    start()
  }
input('age').onchange = () => {
  s.age = Number(input('age').value)
  start()
}
input('visibility').onchange = () => {
  const hadGround = hasFloor(s)
  s.visibility = Number(input('visibility').value)
  if (!hasFloor(s)) {
    s.canopyEV = s.groundEV = 0
    sync()
  }
  if (worker && hadGround !== hasFloor(s)) start()
  else refresh()
}
el('landscape').onclick = () => {
  const active = s.harvest && s.lidar && s.understorey
  Object.assign(s, landscapeDefaults)
  if (!active) {
    s.understorey = s.lidar = s.harvest = true
    s.elevation = 26
    s.distance = 132
    s.azimuth = 0
  }
  unpin()
  start()
}
input('collection').onchange = () => {
  const list = fillCollection()
  if (!list.some((a) => a.name === input('recipe').value)) {
    input('recipe').value = list[0]?.name ?? ''
    defaults()
    refresh()
  }
}
for (const k of ['seed', 'recipe', 'transmission', 'opacity', 'roughness', 'roots', 'autumn', 'barkSource', 'moss'])
  input(k).onchange = () => {
    try {
      if (k === 'recipe') defaults()
      if (k === 'barkSource')
        input('roughness').value = String(
          presetDefaults(input(k).value === 'native' ? input('recipe').value : input(k).value).roughness,
        )
      refresh()
    } catch (e) {
      failure(e)
    }
  }
el('leaves').onclick = () =>
  attempt(() =>
    save('treegen-leaves.json', { ...gen!.leaves(), recipe: stats.recipe, key: stats.key, revision: catalog.revision }),
  )
el('glb').onclick = async () => {
  try {
    save('treegen.glb', await gen!.export())
  } catch (e) {
    failure(e)
  }
}
el('reset').onclick = () => {
  s = { ...initial, shared: s.shared, trial: s.trial }
  views = 8
  unpin()
  start()
}
el('far').onclick = () => {
  s.stand = !s.plot && mode !== 'treegen'
  s.distance = 280
  s.hour = 7
  s.elevation = 0
  s.azimuth = 0
  start()
}
el('forestGlb').onclick = async () => {
  const snapshot = { ...s }
  if (!snapshot.plot) return
  const button = el('forestGlb') as HTMLButtonElement
  const progress = (msg: string) => (el('forestProgress').textContent = msg)
  button.disabled = true
  try {
    progress('Preparing ' + stands[snapshot.plot].name + '…')
    const { forestArchive } = await import('./forestExport.js')
    catalog ??= await load()
    const archive = await forestArchive(fixture(snapshot), snapshot, catalog, progress)
    save(snapshot.plot + '-treegen.zip', archive)
    progress('Saved ' + stands[snapshot.plot].name + ' · ' + (archive.size / 1e6).toFixed(1) + ' MB')
  } catch (e) {
    progress(String(e))
  } finally {
    button.disabled = false
  }
}
el('scene').onclick = () => save('lab-scene.json', fixture(s))
el('report').onclick = () =>
  save('tree-lab.json', {
    settings: s,
    habitat: habitatReport(fixture(s), s),
    lighting: hasFloor(s)
      ? {
          canopyAndGround:
            mode === 'native'
              ? 'native candidate'
              : supportsLight()
                ? pinned
                  ? mode
                  : 'native reference and ' + mode
                : pinned
                  ? 'inactive'
                  : 'native reference',
          workerExposure: mode === 'native' ? 'inactive' : mode,
          visibilityKm: fixture(s).environment!.visibilityKm,
        }
      : undefined,
    plot: s.plot ? stands[s.plot] : undefined,
    nativeBank: plotModels.length && (mode === 'native' || !pinned) ? plotModels.map((m) => m.row) : undefined,
    mode,
    stats,
    metrics: metrics && hasFloor(s) ? { ...metrics, overlap: null, areaError: null } : metrics,
    run,
    rect,
    environment: fixture(s).environment,
    pinned: pinned && { ...pinned, canvas: undefined },
  })
el('apply').onclick = () => {
  if (!worker || metrics?.darkStops == null) return
  const control = input('exposure')
  control.value = String(Math.round((s.exposure + metrics.darkStops) * 10) / 10)
  control.dispatchEvent(new Event('input'))
  el('results').textContent = 'Applied ' + control.value + ' EV. Measure again after the lighting settles.'
}
el('measure').onclick = () => attempt(measure)
el('png').onclick = () =>
  attempt(() => {
    const canvas = measured ?? snapshot(current()).canvas
    canvas.toBlob((blob) => {
      if (blob) save(mode + '-' + (s.plot ?? s.drawing) + '.png', blob)
    })
  })
el('canopy').onclick = () =>
  attempt(() => {
    rect = { x: 0.28, y: 0.485, w: 0.44, h: 0.021 }
    box?.remove()
    box = document.createElement('div')
    box.id = 'patch'
    right.append(box)
    drawBox()
    measure()
  })
function drawBox() {
  Object.assign(box!.style, {
    left: rect.x * 100 + '%',
    top: rect.y * 100 + '%',
    width: rect.w * 100 + '%',
    height: rect.h * 100 + '%',
  })
}
el('pin').onclick = () =>
  attempt(() => {
    stopBlink()
    const { canvas } = snapshot(current())
    pinned = { canvas, mode, settings: { ...s }, name: 'Pinned · ' + el('target').textContent, stats }
    canvas.id = 'held'
    canvas.style.position = 'absolute'
    canvas.style.inset = '0'
    el('held')?.remove()
    reference.parentElement!.append(canvas)
    input('unpin').disabled = false
    el('cost').textContent = label()
    updateLabels()
    measure()
  })
function unpin() {
  pinned = undefined
  el('held')?.remove()
  input('unpin').disabled = true
}
el('unpin').onclick = () => {
  unpin()
  refresh()
}
el('blink').onclick = () =>
  attempt(() => {
    if (blink) {
      stopBlink()
      return
    }
    const { canvas } = snapshot(pinned?.canvas ?? reference)
    canvas.id = 'swapped'
    canvas.style.position = 'absolute'
    canvas.style.inset = '0'
    right.append(canvas)
    blink = window.setInterval(() => {
      canvas.hidden = !canvas.hidden
    }, 480)
    el('blink').textContent = 'Stop blink'
  })
function point(e: PointerEvent) {
  const b = right.getBoundingClientRect()
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) }
}
right.onpointerdown = (e) => {
  if (!available) return
  const p = point(e)
  right.setPointerCapture(e.pointerId)
  box?.remove()
  box = document.createElement('div')
  box.id = 'patch'
  right.append(box)
  right.onpointermove = (ev) => {
    const q = point(ev)
    rect = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }
    drawBox()
  }
  right.onpointerup = (ev) => {
    right.onpointermove?.call(right, ev)
    right.onpointermove = null
    if (rect.w < 0.01 || rect.h < 0.01) {
      rect = { ...full }
      box?.remove()
    }
    attempt(measure)
  }
}
el('depth').onclick = () =>
  attempt(() => {
    run = depthTrial(s)
    el('results').textContent =
      'Silhouette overlap · flat / depth / nearest flat / nearest depth / lower depth\n' +
      (run as ReturnType<typeof depthTrial>)
        .map(
          (r) =>
            r.angle +
            '°    ' +
            [r.flat, r.depth, r.multiFlat, r.multiDepth, r.lowerDepth]
              .map((n) => (100 * n).toFixed(1) + '%')
              .join('    '),
        )
        .join('\n') +
      '\nFixed +X bearing. Captures at 0°, 25° and 55°. Lower uses the next angle below the camera. Hidden branches remain unknown.'
  })
el('sweep').onclick = async () => {
  try {
    if (pinned || !back) {
      el('results').textContent = 'Use the live mesh reference to sweep.'
      return
    }
    const ticket = ++token,
      rows = []
    rect = { ...full }
    box?.remove()
    const state = { ...s }
    for (let i = 0; i < 24; i++) {
      if (ticket !== token || !back || pinned || controls.some((k) => s[k] !== state[k])) return
      const pose = { ...state, azimuth: i * 15 }
      const l = front.draw(pose, 0),
        r = back.draw(pose, views)
      const values = measure()
      rows.push({ bearing: pose.azimuth, ...values, meshMs: l.ms, cardMs: r.ms })
      el('results').textContent = 'Sampling ' + (i + 1) + ' / 24'
      await new Promise(requestAnimationFrame)
    }
    if (ticket !== token) return
    refresh()
    run = rows
    const worst = rows.reduce((a, b) => ((a.overlap ?? 1) < (b.overlap ?? 1) ? a : b))
    el('results').textContent =
      'Lowest overlap ' +
      ((worst.overlap ?? 0) * 100).toFixed(1) +
      '% at ' +
      worst.bearing +
      '° · 24 samples in Export run'
  } catch (e) {
    failure(e)
  }
}
sync()
start()
