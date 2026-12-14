// Browser checks for stock workers. Each case exports the exact input and worker report.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { decode } from 'fast-png'
import assert from 'node:assert/strict'

const [engine = 'native', onlySite, onlyDensity] = process.argv.slice(2)
const targets = { tabor: 1351, purden: 1504 }
assert.ok(['native', 'smartimposter', 'worldgen', 'nanite'].includes(engine))
if (onlySite) assert.ok(Object.hasOwn(targets, onlySite) || (onlySite === 'cedar' && !onlyDensity))
if (onlyDensity) assert.ok(['adaptive', 'fixed'].includes(onlyDensity))
const folder = process.env.PGMAPS_TREE_PROBE_OUT ?? 'artifacts/stands'
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
// The two interior plots have no unsupported species. Use a separate
// western redcedar stand to verify the non-zero case at the worker boundary.
// This is a protocol check. It deliberately ends before the GPU finishes.
async function checkCedar() {
  const page = await browser.newPage()
  page.setDefaultTimeout(120000)
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (msg, ...args) {
      if (msg.type === 'pgmaps-scene' && msg.scene?.trees) {
        const { fields, species, count, data } = msg.scene.trees
        const values = data.$packed ? data.data : data
        const result = {}
        for (let i = 0; i < count; i++) {
          const index = values[fields.indexOf('species') + fields.length * i] / (data.divisor || 1)
          const label = species[index]
          result[label] = (result[label] ?? 0) + 1
        }
        window.cedarSent = result
      }
      return post.call(this, msg, ...args)
    }
  })
  await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
  await page.waitForSelector('#scores strong')
  await page.locator('#drawing').selectOption({ label: 'Western redcedar' })
  await page.locator('#stand').check()
  await page.waitForSelector('#scores strong')
  const fallback = engine === 'worldgen' || engine === 'nanite'
  if (engine !== 'native') {
    await page.locator('nav [data-value=' + engine + ']').click()
    await page.waitForFunction(() => !!window.cedarSent)
  }
  const sent = await page.evaluate(() => window.cedarSent)
  if (engine !== 'native') assert.deepEqual(sent, fallback ? { hemlock: 495 } : { westernRedcedar: 495 })
  const summary = await page.locator('#routeSummary').textContent()
  const labels = await page.locator('#routeList').textContent()
  assert.equal(summary, '495 trees · ' + (fallback ? 495 : 0) + ' species substitutions in this scene')
  assert.equal(labels, 'Western redcedar' + (fallback ? ' → Western hemlock' : '') + ' × 495')
  console.log('Passed', engine, summary, labels)
  await writeFile(
    folder + '/' + engine + '-cedar.json',
    JSON.stringify({ engine, summary, labels, sent }, null, 2) + '\n',
  )
  await page.close()
}
try {
  if (onlySite === 'cedar') await checkCedar()
  for (const [plot, target] of Object.entries(targets)) {
    if (onlySite && onlySite !== plot) continue
    const page = await browser.newPage({ viewport: { width: 960, height: 1200 } })
    page.setDefaultTimeout(600000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /GPU(?:OutOfMemory|Validation|Internal)Error|WebGPU device lost/i.test(m.text()))
        errors.push(m.text().slice(0, 240))
    })
    const el = (id) => page.locator('#' + id)
    const save = async (id, path) => {
      const [file] = await Promise.all([page.waitForEvent('download'), el(id).click()])
      await file.saveAs(path)
      return readFile(path)
    }
    await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
    await page.waitForSelector('#scores strong')
    await el('plot').selectOption(plot)
    await page.waitForSelector('#scores strong')
    await el('routeSummary').click()
    assert.equal(await el('shared').isVisible(), false)
    assert.equal(await el('stand').isVisible(), false)
    const worker = engine !== 'native'
    let previous
    for (const density of ['fixed', 'adaptive']) {
      if (onlyDensity && onlyDensity !== density) continue
      const adaptive = density === 'adaptive'
      const expected = adaptive ? target : 588
      const path = folder + '/' + engine + '-' + plot + '-' + density
      console.log('Starting', path, new Date().toISOString())
      if (adaptive) await el('adaptive').check()
      if (worker) {
        if (!(await page.locator('nav [data-value=' + engine + ']').evaluate((e) => e.classList.contains('on')))) {
          await page.waitForSelector('#scores strong')
          await page.locator('nav [data-value=' + engine + ']').click()
        }
        await page.waitForFunction(() =>
          /first frame|failed|error|lost|could not|did not/i.test(document.querySelector('#status').textContent),
        )
        const status = await el('status').innerText()
        assert.match(status, /first frame/)
        await page.waitForSelector('#timing[data-frames]', { state: 'attached' })
        await page.waitForTimeout(3000)
      }
      await page.waitForFunction(() => !document.querySelector('#measure').disabled)
      await el('canopy').click()
      await page.waitForSelector('#scores strong')
      const report = JSON.parse(await save('report', path + '.json'))
      const scene = JSON.parse(await save('scene', path + '-scene.json'))
      assert.equal(report.settings.plot, plot)
      assert.equal(report.settings.adaptive, adaptive)
      assert.equal(report.mode, engine)
      assert.equal(scene.trees.count, expected)
      const routes = report.stats.routes
      assert.equal(routes.count, expected)
      assert.equal(routes.substituted, 0)
      assert.equal(routes.stand.length, plot === 'tabor' ? 5 : 4)
      assert.equal(
        routes.stand.reduce((sum, r) => sum + r.count, 0),
        expected,
      )
      assert.equal(routes.catalogue.length, 17)
      const aliases = routes.catalogue.filter((r) => r.requested !== r.sent)
      assert.equal(aliases.length, engine === 'worldgen' || engine === 'nanite' ? 8 : 0)
      if (report.nativeBank) {
        assert.equal(report.nativeBank.length, routes.stand.length)
        for (const row of report.nativeBank) {
          assert.match(row.sha256, /^[a-f0-9]{64}$/)
          assert.ok(routes.stand.some((r) => r.requested === row.drawing))
        }
      }
      assert.ok(report.metrics.darkCandidate > 0 && report.metrics.darkCandidate < 255)
      if (worker) {
        assert.ok(report.stats.drawn > 0)
        assert.equal(report.stats.detailed ?? report.stats.stems, expected)
        assert.ok(!report.stats.queue?.failures)
      }
      const png = await save('png', path + '.png')
      const image = decode(png)
      assert.equal(image.width, 440)
      assert.equal(image.height, 440)
      const pixels = createHash('sha256').update(image.data).digest('hex')
      if (previous) assert.notEqual(pixels, previous, 'Density did not change image')
      previous = pixels
      // A browser compositor screenshot can miss an OffscreenCanvas frame.
      if (!worker) await page.screenshot({ path: path + '-viewer.png', fullPage: true })
      console.log(
        'Passed',
        engine,
        plot,
        density,
        routes.count,
        report.metrics.darkCandidate,
        aliases.length,
        'catalogue substitutions',
      )
      if (!worker && adaptive) {
        await el('competition').check()
        await page.waitForSelector('#scores strong')
        await el('canopy').click()
        const trial = JSON.parse(await save('report', path + '-crowns.json'))
        const crowns = JSON.parse(await save('scene', path + '-crowns-scene.json'))
        assert.equal(trial.settings.competition, true)
        assert.deepEqual(crowns.camera, scene.camera)
        assert.deepEqual(crowns.trees.ids, scene.trees.ids)
        assert.deepEqual(trial.stats.routes, routes)
        assert.equal(trial.stats.triangles, report.stats.triangles)
        const variant = decode(await save('png', path + '-crowns.png'))
        assert.notEqual(createHash('sha256').update(variant.data).digest('hex'), pixels)
        await page.screenshot({ path: path + '-crowns-viewer.png', fullPage: true })
        console.log('Passed competition', plot, crowns.trees.count)
      }
      assert.deepEqual(errors, [])
    }
    await page.close()
  }
} finally {
  await browser.close()
}
