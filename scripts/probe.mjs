// Manual visual/performance probe for the standalone lab. Start npm run dev first.
import { tileProbe } from './tiles.mjs'
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const trial = process.argv.includes('--trial')
const shared = trial || process.argv.includes('--shared')
const folder = process.env.PGMAPS_TREE_PROBE_OUT ?? (shared ? 'artifacts/shared-runs' : 'artifacts/runs')
await mkdir(folder, { recursive: true })
const engine = process.argv[2] ?? 'native'
assert.ok(['native', 'treegen', 'worldgen', 'nanite', 'smartimposter'].includes(engine))
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
try {
  const worker = !['native', 'treegen'].includes(engine)
  const page = await browser.newPage({
    viewport: worker ? { width: 620, height: 1250 } : { width: 1360, height: 1050 },
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.setDefaultTimeout(Number(process.env.TREE_LAB_TIMEOUT_MS ?? 420000))
  await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
  const click = (id) => page.locator('#' + id).click()
  async function download(id, name) {
    const [file] = await Promise.all([page.waitForEvent('download'), click(id)])
    const path = folder + '/' + name
    await file.saveAs(path)
    return path
  }
  async function report(name) {
    const data = JSON.parse(await readFile(await download('report', name + '.json'), 'utf8'))
    assert.equal(data.mode, engine)
    if (shared) {
      assert.equal(data.stats.sharedModel?.file, 'pine-0.json')
      if (trial) assert.equal(data.stats.sharedModel.reference.recipe.species, 'Lodgepole Pine')
      assert.match(data.stats.sharedModel.sha256, /^[a-f0-9]{64}$/)
    }
    assert.ok(data.metrics?.candidate > 1 && data.metrics?.candidate < 254, 'Missing or blank frame')
    return data
  }
  const mode = () => page.locator('nav [data-value=' + engine + ']').click()
  await page.waitForSelector('#scores strong')
  if (shared) {
    assert.ok(engine !== 'treegen', 'Use a renderer probe with --shared')
    assert.ok(await page.locator('#shared').isVisible(), 'Build the shared workers with npm run connect first')
    await page.locator(trial ? '#trial' : '#shared').check()
    await page.waitForSelector('#scores strong')
  }
  assert.ok(
    await page.locator('nav [data-value=' + engine + ']').isEnabled(),
    'Enable ' + engine + ' before probing it. See README.md.',
  )
  if (engine === 'smartimposter' && process.argv.includes('--tiles')) {
    await click('far')
    if (shared) await page.waitForSelector('#scores strong')
    const sharedModel = shared
      ? JSON.parse(await readFile(await download('report', 'tile-reference.json'), 'utf8')).stats.sharedModel
      : null
    if (shared) assert.equal(sharedModel.file, 'pine-0.json')
    await tileProbe(
      page,
      JSON.parse(await readFile(await download('scene', 'stand.json'), 'utf8')),
      folder,
      sharedModel,
    )
  } else if (worker) {
    await click('far')
    if (shared) await page.waitForSelector('#scores strong')
    if (engine === 'worldgen' && process.argv.includes('--projected'))
      await page.locator('#projected').evaluate((e) => e.click())
    if (process.argv.includes('--calibrate')) await click('pin')
    await mode()
    await page.waitForFunction(
      () =>
        document.querySelector('#status').textContent.includes('first frame') ||
        /not confirm|failed|did not load|lost|error/i.test(document.querySelector('#status').textContent),
    )
    const status = await page.locator('#status').textContent()
    assert.match(status, /first frame/)
    console.log(status)
    // Worker stats can precede presentation. Require a real, readable frame.
    await page.waitForSelector('#timing[data-frames]', { state: 'attached' })
    await page.waitForTimeout(3000)
    await click('canopy')
    await page.waitForFunction(
      () => document.querySelector('#scores strong') || document.querySelector('#results').textContent,
    )
    const name = engine + (process.argv.includes('--projected') ? '-projected' : '') + '-stand'
    const data = await report(name)
    if (shared && engine === 'nanite') {
      assert.equal(data.stats.representation.components, 0)
      assert.equal(data.stats.representation.binnedTrees, 495)
      assert.ok(data.stats.clusters + data.stats.impostors > 0)
    }
    if (process.argv.includes('--projected')) assert.equal(data.stats.treePixels, 100)
    assert.ok(data.stats.drawn > 0, 'Empty inventory')
    assert.equal(data.stats.detailed ?? data.stats.stems, 495)
    await download('png', name + '.png')
    console.log(name, data.metrics, data.stats.drawn)
    if (process.argv.includes('--calibrate') && Math.abs(data.metrics.darkStops) > 0.05) {
      async function trial(suffix, ev) {
        const prev = await page.locator('#timing').getAttribute('data-exposure')
        if (ev == null) await click('apply')
        else
          await page.locator('#exposure').evaluate((input, ev) => {
            input.value = String(ev)
            input.dispatchEvent(new Event('input'))
          }, ev)
        await page.waitForFunction((prev) => {
          const exp = document.querySelector('#timing').dataset.exposure
          return exp && exp !== prev
        }, prev)
        await page.waitForTimeout(4000)
        await click('canopy')
        const adjusted = await report(name + suffix)
        await download('png', name + suffix + '.png')
        console.log('exposure trial', adjusted.settings.exposure, adjusted.metrics)
        return adjusted
      }
      const adjusted = await trial('-adjusted')
      // A tone curve can overshoot. If these readings bracket the target,
      // interpolate in log luma and render once more to verify the estimate.
      const a = data.metrics.darkStops,
        b = adjusted.metrics.darkStops
      if (a * b < 0 && Math.abs(adjusted.metrics.darkReference - adjusted.metrics.darkCandidate) > 1) {
        const next = Math.round((10 * adjusted.settings.exposure * a) / (a - b)) / 10
        if (next !== 0 && next !== adjusted.settings.exposure) await trial('-refined', next)
      }
    }
  } else if (engine === 'native') {
    await page.screenshot({ path: folder + '/lab.png', fullPage: true })
    for (const views of [8, 16]) {
      await page.locator('#views [data-value="' + views + '"]').click()
      if (shared) await page.waitForSelector('#scores strong')
      const name = 'pine-' + views
      await click('sweep')
      await page.waitForFunction(() => !document.querySelector('#results').textContent.startsWith('Sampling'))
      const { run } = await report(name)
      assert.equal(run.length, 24)
      for (const row of run) {
        assert.ok(row.overlap > 0.48 && row.areaError < 0.55, 'Card silhouette drifted at ' + row.bearing + '°')
      }
      console.log(
        name,
        'mean overlap',
        run.reduce((v, r) => v + r.overlap / 24, 0),
      )
    }
    await click('depth')
    const depth = await report('depth')
    assert.equal(depth.run.length, 5)
    for (const row of depth.run) assert.ok(row.flat > 0 && row.depth > 0)
    await click('pin')
    await click('blink')
    await page.waitForSelector('#swapped', { state: 'attached' })
    await click('blink')
    await click('unpin')
    await click('reset')
    if (shared) await page.waitForSelector('#scores strong')
    // Compare identical individual stems before occlusion in a stand hides
    // the loss of fine needles. Use actual pixels at this camera resolution.
    async function sweepDistances(detail) {
      const distances = []
      for (const metres of [36, 60, 80, 100, 120, 160, 200, 240, 280]) {
        const coverage = await page.evaluate((distance) => {
          const input = document.querySelector('#distance')
          input.value = String(distance)
          input.dispatchEvent(new Event('input'))
          const mask = (selector) => {
            const source = document.querySelector(selector)
            const copy = document.createElement('canvas')
            copy.width = source.width
            copy.height = source.height
            const ctx = copy.getContext('2d')
            ctx.drawImage(source, 0, 0)
            const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
            let count = 0,
              top = copy.height,
              bottom = -1
            for (let i = 0; i < data.length; i += 4) {
              if (Math.abs(data[i] - 217) + Math.abs(data[i + 1] - 227) + Math.abs(data[i + 2] - 219) <= 10) continue
              const y = Math.floor(i / 4 / copy.width)
              top = Math.min(top, y)
              bottom = Math.max(bottom, y)
              count++
            }
            return { pixels: count, height: Math.max(0, bottom - top + 1) }
          }
          return { mesh: mask('#reference'), card: mask('#right canvas') }
        }, metres)
        assert.ok(coverage.card.pixels > 0, 'Missing billboard at ' + metres + ' m')
        distances.push({ metres, ...coverage, meshToCard: coverage.mesh.pixels / coverage.card.pixels })
      }
      await writeFile(
        folder + (detail ? '/distances-detail.json' : '/distances.json'),
        JSON.stringify(distances, null, 2),
      )
      console.log(
        detail ? 'Detail sampler' : 'Default sampler',
        'first sample with mesh coverage below half the card',
        distances.find((r) => r.meshToCard < 0.5)?.metres ?? 'none',
      )
      return distances
    }
    const control = await sweepDistances(false)
    if (shared) {
      await page.locator('#limitMips').check()
      const detail = await sweepDistances(true)
      for (const [i, row] of detail.entries()) {
        assert.deepEqual(row.card, control[i].card, 'The sampler changed the billboard')
        assert.ok(row.mesh.pixels > 0, 'Missing detail mesh at ' + row.metres + ' m')
        if (trial) assert.ok(row.meshToCard >= 0.5, 'Distant needle loss at ' + row.metres + ' m')
      }
      await page.locator('#limitMips').uncheck()
    }
    await click('far')
    if (shared) await page.waitForSelector('#scores strong')
    await click('canopy')
    await report('native-stand')
    await download('png', 'native-card-stand.png')
    const png = await page.locator('#reference').evaluate((c) => c.toDataURL())
    await writeFile(folder + '/native-mesh-stand.png', Buffer.from(png.split(',')[1], 'base64'))
    if (shared) {
      await page.locator('#limitMips').check()
      await click('canopy')
      const data = await report('native-detail-stand')
      assert.ok(data.settings.limitMips)
      if (trial) assert.ok(data.metrics.overlap >= 0.8, 'Distant stand no longer screens the canopy strip')
      const image = await page.locator('#reference').evaluate((c) => c.toDataURL())
      await writeFile(folder + '/native-detail-stand.png', Buffer.from(image.split(',')[1], 'base64'))
    }
  } else {
    await mode()
    await page.waitForFunction(
      () =>
        document.querySelector('#status').textContent.includes('fit to size') ||
        document.querySelector('#status').textContent.includes('Error'),
    )
    assert.match(await page.locator('#status').textContent(), /Same species/)
    await click('measure')
    const data = await report('treegen')
    assert.equal(data.stats.recipe.leafOpacity, 1)
    assert.equal(data.stats.match, 'species')
    assert.equal(data.stats.recipe.roughness, 0.83)
    assert.equal(data.stats.recipe.transmission, 0.51)
    await page.screenshot({ path: folder + '/treegen.png', fullPage: true })
    const bytes = await readFile(await download('glb', 'pine.glb'))
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    console.log(data.stats.triangles, bytes.length)
  }
  assert.deepEqual(errors, [])
  await writeFile(
    folder + '/' + engine + '-browser.json',
    JSON.stringify(
      {
        version: browser.version(),
        adapter: await page.evaluate(async () => {
          const gl = document.createElement('canvas').getContext('webgl2')
          return {
            webgl: gl?.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL),
            webgpu: (await navigator.gpu?.requestAdapter())?.info.architecture,
          }
        }),
      },
      null,
      2,
    ),
  )
} finally {
  await browser.close()
}
