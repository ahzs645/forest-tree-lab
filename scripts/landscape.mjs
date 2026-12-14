// Render the same inventory with all landscape layers. No simulated worker messages.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { decode } from 'fast-png'
import assert from 'node:assert/strict'
const [engine = 'native', only] = process.argv.slice(2)
assert.ok(['native', 'worldgen', 'nanite', 'smartimposter'].includes(engine))
if (only) assert.ok(['tabor', 'purden'].includes(only))
const out = process.env.PGMAPS_TREE_PROBE_OUT ?? 'artifacts/landscapes'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
try {
  for (const site of only ? [only] : ['tabor', 'purden']) {
    const page = await browser.newPage({ viewport: { width: 1250, height: 1250 } })
    const worker = engine !== 'native'
    const prefix = out + '/' + engine + '-' + site
    const errors = []
    page.setDefaultTimeout(1200000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /GPU(?:OutOfMemory|Validation|Internal)Error|WebGPU device lost/i.test(m.text())) {
        errors.push(m.text().slice(0, 400))
        console.error(errors.at(-1))
      }
    })
    const el = (id) => page.locator('#' + id)
    const ready = async () => {
      await page.waitForFunction(
        () =>
          document.querySelector('#scores strong') ||
          /error|failed|missing|mismatch|unknown/i.test(document.querySelector('#status').textContent),
      )
      assert.ok(await page.locator('#scores strong').count(), await el('status').innerText())
    }
    const save = async (id, path) => {
      const [file] = await Promise.all([page.waitForEvent('download'), el(id).evaluate((node) => node.click())])
      await file.saveAs(prefix + path)
      return readFile(prefix + path)
    }
    console.log('Start', site, engine, new Date().toISOString())
    await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
    await ready()
    await el('plot').selectOption(site)
    await ready()
    await el('landscape').click()
    await ready()
    console.log(await el('habitat').innerText())
    async function settled(canopyEV, groundEV, visibilityKm = 1000) {
      if (engine !== 'smartimposter') return
      await page.waitForFunction(
        ([canopy, ground, visibility]) => {
          const state = JSON.parse(document.getElementById('timing').dataset.lighting || '{}')
          return (
            state.samples === 16 &&
            state.canopyEV === canopy &&
            state.groundEV === ground &&
            state.visibilityKm === visibility
          )
        },
        [canopyEV, groundEV, visibilityKm],
        { timeout: 420000 },
      )
    }
    if (worker) {
      await page.locator('nav [data-value=' + engine + ']').click()
      await page.waitForFunction(() =>
        /first frame|failed|error|lost|could not/i.test(document.querySelector('#status').textContent),
      )
      const status = await el('status').innerText()
      console.log(status, new Date().toISOString())
      assert.match(status, /first frame/)
      await page.waitForSelector('#timing[data-frames]', { state: 'attached' })
      await settled(0, 0)
      await page.waitForTimeout(3500)
    }
    async function capture(suffix) {
      await el('measure').evaluate((node) => node.click())
      await ready()
      const r = JSON.parse(await save('report', suffix + '.json'))
      const image = decode(await save('png', suffix + '.png'))
      assert.ok(image.width === 440 && image.height === 440)
      assert.ok(r.metrics.candidate > 1 && r.metrics.candidate < 254)
      assert.equal(r.mode, engine)
      assert.equal(r.settings.plot, site)
      if (worker) {
        const sun = r.environment.sunPosition
        assert.ok(Math.abs(r.stats.sun.drawnElevation - sun.elevationDegrees) < 0.1, 'Unexpected solar elevation')
        assert.ok(Math.abs(r.stats.sun.drawnAzimuth - sun.azimuthDegrees) < 0.1, 'Unexpected solar azimuth')
        if (!suffix && r.stats.environment) assert.equal(r.stats.environment.visibilityKm, r.environment.visibilityKm)
      }
      return { r, image }
    }
    const { r, image } = await capture('')
    const scene = JSON.parse(await save('scene', '-scene.json'))
    const h = r.habitat
    assert.ok(h.inventory.shrub > 0 && h.inventory.young > 0 && h.inventory.mature > 0)
    assert.ok(Object.values(h.wood).every((v) => v > 0))
    assert.equal(scene.trees.count, h.inventory.mature + h.inventory.shrub + h.inventory.young)
    assert.equal(
      scene.treated.count,
      Object.values(h.wood).reduce((t, n) => t + n, 0),
    )
    assert.equal(r.environment.look, 'photo')
    assert.equal(r.environment.visibilityKm, 1000)
    assert.equal(r.stats.routes.substituted, 0)
    assert.equal(r.stats.routes.count, scene.trees.count)
    assert.ok(r.stats.routes.stand.some((g) => g.drawing === 'shrub' && g.count === h.inventory.shrub))
    assert.equal(scene.openings.length, 1)
    assert.equal(h.lidar.measuredPixels, 10000)
    if (worker) {
      assert.ok(r.stats.drawn > 0)
      assert.equal(r.stats.detailed ?? r.stats.stems, scene.trees.count)
      assert.ok(!r.stats.queue?.failures)
      if (engine === 'worldgen') assert.equal(r.stats.treatedStems, scene.treated.count)
    } else await page.screenshot({ path: prefix + '-viewer.png', fullPage: true })
    console.log(
      'Clear',
      r.metrics.candidate,
      r.stats.stems ?? r.stats.detailed ?? r.stats.routes.count,
      'wood',
      scene.treated.count,
    )
    if (worker) {
      const base = scene.environment.forestLight
      assert.ok(r.stats.capabilities.includes('forest-light-v1'))
      assert.deepEqual(r.stats.forestLight, base)
      assert.deepEqual(base.floor, { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d })
      const adjust = async (canopyEV, groundEV, suffix) => {
        await page.evaluate(
          ([canopyEV, groundEV]) => {
            for (const [name, v] of Object.entries({ canopyEV, groundEV })) {
              const node = document.getElementById(name)
              if (node.disabled) throw Error(name + ' disabled')
              if (+node.value !== v) {
                node.value = String(v)
                node.dispatchEvent(new Event('input'))
              }
            }
          },
          [canopyEV, groundEV],
        )
        await settled(canopyEV, groundEV)
        const deadline = Date.now() + 300000
        do {
          await page.waitForTimeout(4000)
          const shot = await capture(suffix)
          const light = shot.r.stats.forestLight
          if (light?.canopyEV === canopyEV && light?.groundEV === groundEV) {
            assert.deepEqual(light.floor, base.floor)
            console.log(suffix, shot.r.metrics.candidate, new Date().toISOString())
            return shot.image
          }
        } while (Date.now() < deadline)
        throw Error('Worker did not confirm ' + suffix)
      }
      const canopy = await adjust(1, 0, '-canopy')
      const ground = await adjust(0, 1, '-ground')
      const reset = await adjust(0, 0, '-reset')
      // Pixel classes should light up independently. Ignore small changes
      // from temporal AA and moving foliage, including them in the noise floor.
      const counts = { canopy: 0, ground: 0, both: 0, reset: 0 }
      for (let i = 0; i < image.data.length; i += 4) {
        const delta = (im) => [0, 1, 2].reduce((sum, j) => sum + im.data[i + j] - image.data[i + j], 0) / 3
        const noise = Math.abs(delta(reset))
        if (noise > 8) counts.reset++
        const a = delta(canopy) > noise + 8,
          b = delta(ground) > noise + 8
        if (a && b) counts.both++
        else if (a) counts.canopy++
        else if (b) counts.ground++
      }
      console.log('Exposure response', counts)
      await writeFile(prefix + '-lighting.json', JSON.stringify(counts, null, 2))
      assert.ok(counts.canopy > 1000 && counts.ground > 1000)
    }
    await el('visibility').selectOption('2')
    if (worker) {
      await settled(0, 0, 2)
      await page.waitForTimeout(14000)
    }
    let haze
    for (let attempt = 0; attempt < (worker ? 6 : 1); attempt++) {
      haze = await capture('-haze')
      if (Math.abs(haze.r.metrics.candidate - r.metrics.candidate) > 0.2) break
      await page.waitForTimeout(7000)
    }
    assert.equal(haze.r.environment.visibilityKm, 2)
    assert.ok(Math.abs(haze.r.metrics.candidate - r.metrics.candidate) > 0.2, 'No measurable haze response')
    if (haze.r.stats.environment?.visibilityKm !== undefined) assert.equal(haze.r.stats.environment.visibilityKm, 2)
    console.log('Haze', haze.r.metrics.candidate, new Date().toISOString())
    // Each material must respond to just its own exposure control. The tag is
    // written during the native 3D pass, so no colour thresholds are involved.
    if (!worker) {
      const setLight = async (id, value) => {
        await el(id).evaluate((node, value) => {
          node.value = String(value)
          node.dispatchEvent(new Event('input'))
        }, value)
        await ready()
      }
      await el('visibility').selectOption('0')
      await ready()
      const grab = async (name) => {
        const raw = await el('right')
          .locator('canvas')
          .first()
          .evaluate((c) => c.toDataURL())
        const buf = Buffer.from(raw.split(',')[1], 'base64')
        await writeFile(prefix + name + '.png', buf)
        return decode(buf)
      }
      const original = await el('reference').evaluate((c) => c.toDataURL())
      await writeFile(prefix + '-original.png', Buffer.from(original.split(',')[1], 'base64'))
      const restored = await grab('-restored')
      assert.deepEqual(Buffer.compare(restored.data, image.data), 0, 'Haze reset did not restore the native frame')
      await setLight('canopyEV', 1)
      const can = await grab('-canopy')
      await setLight('canopyEV', 0)
      await setLight('groundEV', 1)
      const ground = await grab('-ground')
      await setLight('groundEV', 0)
      const counts = { canopy: 0, ground: 0, both: 0 }
      const changed = (at, im) => [0, 1, 2].some((j) => im.data[at + j] !== image.data[at + j])
      for (let i = 0; i < image.data.length; i += 4) {
        const a = changed(i, can),
          b = changed(i, ground)
        if (a) counts.canopy++
        if (b) counts.ground++
        if (a && b) counts.both++
      }
      console.log('Exposure isolation', counts)
      assert.ok(counts.canopy > 1000 && counts.ground > 1000)
      assert.equal(counts.both, 0)
      await writeFile(prefix + '-lighting.json', JSON.stringify(counts, null, 2))
      await el('age').selectOption('15')
      await ready()
      const mature = await capture('-15-years')
      assert.ok(mature.r.habitat.inventory.young > h.inventory.young)
      assert.deepEqual(mature.r.habitat.wood, h.wood)
      await el('sample').locator('summary').click()
      assert.equal(await el('purdenBoundary').isVisible(), site === 'purden')
      const map = await el('canopyMap').evaluate((c) => c.toDataURL())
      await writeFile(prefix + '-sample.png', Buffer.from(map.split(',')[1], 'base64'))
      await page.screenshot({ path: prefix + '-map.png', fullPage: true })
      await el('harvest').uncheck()
      await ready()
      await grab('-forest')
      await el('understorey').uncheck()
      await ready()
      await grab('-lidar')
      await el('lidar').uncheck()
      await ready()
      assert.equal(await el('sample').isVisible(), false)
      await el('floor').check()
      await ready()
      const reset = await grab('-floor')
      assert.equal(
        Buffer.compare(reset.data, decode(Buffer.from(original.split(',')[1], 'base64')).data),
        0,
        'Standalone floor differs from original reference',
      )
      await el('plot').selectOption('')
      await ready()
      assert.equal(await el('layers').isVisible(), false)
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log('PASS', engine, site)
  }
} finally {
  await browser.close()
}
