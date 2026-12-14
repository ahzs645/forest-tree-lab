// Exercise a real worker without fetching inventory, terrain or a route.
// Keep the western half resident while eastern detail is added and removed.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { decode } from 'fast-png'
import { transitionScore } from './transition.mjs'

export async function tileProbe(page, scene, folder, model = null) {
  const result = await page.evaluate(
    async ({ scene, model }) => {
      const entry = (model?.reference ? '/trial/' : model ? '/shared/' : '/engines/') + 'smartimposter/pgmaps-engine.js'
      const worker = new Worker(entry + (model ? '?sha256=' + model.sha256 : ''), { type: 'module' })
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 280
      document.body.replaceChildren(canvas)
      const offscreen = canvas.transferControlToOffscreen()
      const generation = 734
      const { fields, species, data } = scene.trees
      const rows = [[], []]
      for (let i = 0; i < data.length; i += fields.length)
        rows[Number(data[i] >= 0)].push(...data.slice(i, i + fields.length))
      scene.liveTreeTiles = { generation, size: 256 }
      scene.trees = { fields, species, data: [], ids: [], count: 0 }
      const frames = [],
        batches = []
      let ready = 0,
        applied = 0,
        last,
        confirmed,
        failure
      worker.onerror = (e) => {
        failure = e.message
      }
      worker.onmessage = ({ data: m }) => {
        if (m.type === 'pgmaps-engine-error' || m.error) failure = m.message || m.error
        if (m.type === 'pgmaps-engine-hello') worker.postMessage({ type: 'pgmaps-scene', scene })
        if (m.type === 'lab-model-used') confirmed = m.sha256
        if (m.type === 'pgmaps-engine-ready') ready++
        if (m.type === 'pgmaps-tree-tiles-applied' && m.generation === generation) applied++
        if (m.type === 'pgmaps-engine-stats') last = m
      }
      const wait = async (done) => {
        const until = performance.now() + 180000
        while (!done()) {
          if (failure || performance.now() > until) throw Error(failure || 'Worker timed out')
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      }
      worker.postMessage(
        { type: 'pgmaps-worker-init', canvas: offscreen, viewport: { width: 280, height: 280, pixelRatio: 1 } },
        [offscreen],
      )
      await wait(() => ready === 1)
      const image = document.createElement('canvas')
      image.width = image.height = 280
      const context = image.getContext('2d')
      for (const [i, side] of [0, 1, null].entries()) {
        const add = side === null ? [] : [{ x: side - 1, y: 0, data: new Float32Array(rows[side]) }]
        worker.postMessage(
          { type: 'pgmaps-tree-tiles', generation, fields, species, add, remove: side === null ? ['0/0'] : [] },
          add.map((t) => t.data.buffer),
        )
        const detailed = (rows[0].length + (side === 1 ? rows[1].length : 0)) / fields.length
        await wait(() => applied === i + 1 && last?.detailed === detailed && last.samples >= 2)
        batches.push({ count: last.treeTiles.count, detailed: last.detailed, updates: last.residentUpdates })
        await new Promise(requestAnimationFrame)
        context.drawImage(canvas, 0, 0, 280, 280)
        frames.push(image.toDataURL().split(',')[1])
      }
      worker.terminate()
      return { batches, frames, ready, applied, failure, confirmed }
    },
    { scene, model },
  )
  const { frames, ...trace } = result
  assert.equal(trace.failure, undefined)
  if (model) assert.equal(trace.confirmed, model.sha256)
  assert.equal(trace.ready, 1)
  assert.equal(trace.applied, 3)
  assert.deepEqual(
    trace.batches.map((b) => b.count),
    [1, 2, 1],
  )
  const images = frames.map((f) => Buffer.from(f, 'base64'))
  for (const [i, b] of images.entries()) await writeFile(folder + '/tiles-' + i + '.png', b)
  const [before, both, after] = images.map((b) => decode(b))
  const change = (rect) => transitionScore(before, both, after, rect, 20).flashShare
  const resident = change({ x: 0.08, y: 0.44, width: 0.37, height: 0.12 })
  const released = change({ x: 0.55, y: 0.44, width: 0.37, height: 0.12 })
  console.log(trace, resident, released)
  await writeFile(folder + '/tiles.json', JSON.stringify({ ...trace, resident, released }, null, 2))
  assert.ok(released > 0.05 && resident < released / 2, 'Eastern update missing or western trees disappeared')
}
