import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const folder = (process.env.PGMAPS_TREE_PROBE_OUT ?? 'artifacts/candidate') + '/species'
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1070 } })
  const assets = JSON.parse(await readFile('public/trial/bank/index.json', 'utf8'))
  const errors = [],
    requests = new Set()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.url().endsWith('.cards') && r.ok()) requests.add(r.url().split('/').pop())
  })
  page.setDefaultTimeout(120000)
  await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
  const ready = () => page.waitForSelector('#scores strong')
  await ready()
  await page.locator('#trial').check()
  await ready()
  for (const row of assets.models) {
    if ((await page.locator('#drawing').inputValue()) !== row.label) {
      await page.selectOption('#drawing', row.label)
      await ready()
    }
    if (
      !(await page.locator('#variant [data-value="' + row.variant + '"]').evaluate((b) => b.classList.contains('on')))
    ) {
      await page.click('#variant [data-value="' + row.variant + '"]')
      await ready()
    }
    if (!(await page.locator('#trial').isChecked())) {
      await page.locator('#trial').check()
      await ready()
    }
    const link = page.locator('#trialCompare')
    assert.ok(await link.isVisible())
    const url = await link.evaluate((el) => el.href)
    assert.equal(new URL(url).pathname.split('/').pop(), row.reference.preview.file)
    const preview = await page.request.get(url)
    assert.equal(preview.status(), 200)
    assert.equal(
      createHash('sha256')
        .update(await preview.body())
        .digest('hex'),
      row.reference.preview.sha256,
    )
    const pending = page.waitForEvent('download')
    await page.click('#report')
    const file = await pending
    const result = JSON.parse(await readFile(await file.path()))
    assert.equal(result.stats.sharedModel.sha256, row.sha256)
    assert.ok(requests.has(row.cards.file))
    assert.ok(result.metrics.overlap > 0)
    await writeFile(folder + '/' + row.file, JSON.stringify(result, null, 2))
    for (const [pane, selector] of [
      ['mesh', '#reference'],
      ['card', '#right canvas'],
    ]) {
      const png = await page.locator(selector).evaluate((el) => el.toDataURL())
      await writeFile(
        folder + '/' + row.file.replace('.json', '-' + pane + '.png'),
        Buffer.from(png.split(',')[1], 'base64'),
      )
    }
    console.log(row.file, result.metrics.overlap)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
