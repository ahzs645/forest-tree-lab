import { startEngineWorker } from './pgmaps/engineChannel'
import { sceneForEngine } from './pgmaps/sceneComponents'
import { packScene } from './pgmaps/scenePosting'
import { withBase } from './url'
import { fixture, type Settings } from './fixture'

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
  if (id === 'worldgen' && s.projected) params.set('treePixels', '100')
  if (id === 'worldgen' && new URLSearchParams(location.search).has('smallPreview')) params.set('smallPreview', '1')

  const engine = startEngineWorker(withBase('/engines/' + id + '/pgmaps-engine.js') + '?' + params, box, id)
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
    const light = sent.hour !== next.hour || sent.exposure !== next.exposure
    const pose = sent.azimuth !== next.azimuth || sent.elevation !== next.elevation || sent.distance !== next.distance
    if (!light && !pose) return
    sent = last
    const f = fixture(next)
    if (light) engine.channel.post({ type: 'pgmaps-environment', ...f.environment })
    if (pose) engine.channel.post({ type: 'pgmaps-camera', ...f.camera })
  }
  const stop = engine.channel.listen((raw) => {
    const m = raw as { type: string; accepts?: string[]; message?: string; treePixels?: number }
    if (failed) return
    if (m.type === 'pgmaps-engine-error') {
      failed = true
      clearTimeout(timer)
      status(m.message ?? 'Engine failed', false)
    }
    if (m.type === 'pgmaps-engine-hello') {
      caps = m.accepts ?? []
      const adapted = sceneForEngine(scene, caps)
      const actual = adapted.trees.species[adapted.trees.data[3]]
      route = actual === scene.trees.species[scene.trees.data[3]] ? actual : actual + ' (species fallback)'
      if (!adapted.trees.fields.includes('form') && scene.trees.data[10]) route += ' · mature fallback'
      if (caps.includes('packed-arrays')) {
        const p = packScene(adapted, { narrow: caps.includes('packed-arrays-v2') })
        engine.channel.post({ type: 'pgmaps-scene', scene: p.scene, key: p.key }, p.transfer)
      } else engine.channel.post({ type: 'pgmaps-scene', scene: adapted })
    }
    if (m.type === 'pgmaps-engine-ready') {
      clearTimeout(timer)
      ready = true
      firstFrameMs = performance.now() - start
      stats({ route, firstFrameMs, capabilities: caps })
      update(last)
      status(
        route +
          ' · first frame ' +
          Math.round(firstFrameMs) +
          ' ms · worker uses its own models and variant selection.',
        true,
      )
    }
    if (m.type === 'pgmaps-engine-stats') {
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
