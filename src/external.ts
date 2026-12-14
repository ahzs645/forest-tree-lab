import { treeRoutes } from './routes'
import { selectedModel } from './assets'
import { startEngineWorker } from './pgmaps/engineChannel'
import { sceneForEngine, ACCEPTS_STAND_FIELDS } from './pgmaps/sceneComponents'
import { packScene } from './pgmaps/scenePosting'
import { withBase } from './url'
import { fixture, type Settings } from './fixture'

// Nanite otherwise draws parametric crowns for records with a crown base
// or form. The shared mesh already contains that shape.
export function workerScene(scene: ReturnType<typeof fixture>, caps: string[], id: string, shared: boolean) {
  const negotiated = shared && id === 'nanite' ? caps.filter((c) => c !== ACCEPTS_STAND_FIELDS) : caps
  return sceneForEngine(scene, negotiated)
}

export function external(
  box: HTMLElement,
  id: string,
  s: Settings,
  status: (text: string, ready: boolean) => void,
  stats: (data: Record<string, unknown>) => void,
) {
  const scene = fixture(s),
    start = performance.now()
  const params = new URLSearchParams()
  // Match the clear-sky plot from the first frame, before the worker receives the scene.
  if (id === 'worldgen' && s.plot) params.set('cloudCover', '0')
  if (id === 'worldgen' && s.projected) params.set('treePixels', '100')
  if (id === 'worldgen' && new URLSearchParams(location.search).has('smallPreview')) params.set('smallPreview', '1')

  const shared = selectedModel(s)?.row
  let confirmed = false
  if (shared) {
    params.set('drawing', shared.drawing)
    params.set('variant', String(shared.variant))
    params.set('sha256', shared.sha256)
  }
  const engine = startEngineWorker(
    withBase((shared ? (s.trial ? '/trial/' : '/shared/') : '/engines/') + id + '/pgmaps-engine.js') + '?' + params,
    box,
    id,
  )
  let ready = false,
    failed = false,
    route = '',
    caps: string[] = [],
    firstFrameMs = 0
  let last = { ...s },
    sent = { ...s }
  const timer = setTimeout(() => {
    if (!ready) status('Still waiting for a completed frame. Check worker build and GPU support.', false)
  }, 45000)
  function update(next: Settings) {
    last = { ...next }
    if (!ready || failed) return
    const light =
      sent.hour !== next.hour ||
      sent.exposure !== next.exposure ||
      sent.visibility !== next.visibility ||
      sent.canopyEV !== next.canopyEV ||
      sent.groundEV !== next.groundEV
    const pose = sent.azimuth !== next.azimuth || sent.elevation !== next.elevation || sent.distance !== next.distance
    if (!light && !pose) return
    sent = last
    const f = fixture(next)
    if (light) engine.channel.post({ type: 'pgmaps-environment', ...f.environment })
    if (pose) engine.channel.post({ type: 'pgmaps-camera', ...f.camera })
  }
  const stop = engine.channel.listen((raw) => {
    const m = raw as { type: string; sha256?: string; accepts?: string[]; message?: string; treePixels?: number }
    if (failed) return
    if (m.type === 'lab-model-used' && shared) {
      confirmed = m.sha256 === shared.sha256
      if (confirmed) stats({ sharedModel: shared })
    }
    if (m.type === 'pgmaps-engine-error') {
      failed = true
      clearTimeout(timer)
      status(m.message ?? 'Engine failed', false)
    }
    if (m.type === 'pgmaps-engine-hello') {
      caps = m.accepts ?? []
      // In Worldgen any sky URL parameter (including cloudCover=0)
      // overrides the entire scene environment. Supply the full initial
      // light before the scene so the very first frame uses the lab sun.
      if (id === 'worldgen' && s.plot) engine.channel.post(scene.environment!)
      const adapted = workerScene(scene, caps, id, !!shared)
      const routes = treeRoutes(scene.trees, adapted.trees, caps)
      stats({ routes })
      const first = routes.stand[0]
      route = s.plot
        ? routes.count +
          (s.understorey ? ' stems and patches · ' : ' trees · ') +
          routes.stand.length +
          (s.understorey ? ' forms · ' : ' species · ') +
          routes.substituted +
          ' substitutions'
        : first.sent + (routes.substituted ? ' (species fallback)' : '')
      if (!shared && !adapted.trees.fields.includes('form') && scene.trees.data[10]) route += ' · mature fallback'
      if (caps.includes('packed-arrays')) {
        const p = packScene(adapted, { narrow: caps.includes('packed-arrays-v2') })
        engine.channel.post({ type: 'pgmaps-scene', scene: p.scene, key: p.key }, p.transfer)
      } else engine.channel.post({ type: 'pgmaps-scene', scene: adapted })
    }
    if (m.type === 'pgmaps-engine-ready') {
      clearTimeout(timer)
      if (shared && !confirmed) {
        failed = true
        status('Worker failed to confirm the selected mesh.', false)
        return
      }
      ready = true
      firstFrameMs = performance.now() - start
      stats({ route, firstFrameMs, capabilities: caps })
      update(last)
      status(
        route +
          ' · first frame ' +
          Math.round(firstFrameMs) +
          (shared
            ? ' ms · shared geometry · ' + shared.file
            : ' ms · worker uses its own models and variant selection.'),
        true,
      )
    }
    if (m.type === 'pgmaps-engine-stats') {
      if (shared && id === 'nanite') {
        const rep = (raw as { representation?: { components: number; binnedTrees: number } }).representation
        if (rep?.components !== 0 || rep.binnedTrees !== scene.trees.count) {
          failed = true
          status('Nanite failed to route every tree through the shared mesh.', false)
          return
        }
      }
      stats({ ...m, route, firstFrameMs, capabilities: caps })
      if (id === 'worldgen' && last.projected && m.treePixels !== 100)
        status('Worker did not confirm projected LOD. Rebuild the trial worker.', false)
    }
  })
  return {
    update,
    dispose() {
      clearTimeout(timer)
      stop()
      engine.dispose()
    },
  }
}
