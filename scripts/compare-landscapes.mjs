// Arrange unmodified, fixed-camera probe captures at their original resolution.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [before, after, output, site = 'tabor'] = process.argv.slice(2)
assert.ok(before && after && output, 'Pass the baseline, candidate and report directories')
assert.ok(['purden', 'tabor'].includes(site))
const engines = { nanite: 'Nanite', worldgen: 'Worldgen', smartimposter: 'SmartImposter', native: 'Native reference' }
const stem = (id) => id + '-' + site
const json = async (dir, id, suffix = '') => JSON.parse(await readFile(join(dir, stem(id) + suffix + '.json'), 'utf8'))
const settings = {}
let anchor
for (const id of Object.keys(engines)) {
  const a = await json(before, id),
    b = await json(after, id)
  const source = await json(before, id, '-scene')
  const candidate = await json(after, id, '-scene')
  const { forestLight, ...environment } = candidate.environment
  assert.deepEqual({ ...candidate, environment }, source, id + ' needs a matching baseline')
  assert.deepEqual(a.settings, b.settings)
  assert.deepEqual(forestLight, {
    canopyEV: 0,
    groundEV: 0,
    floor: { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d },
  })
  anchor ??= candidate
  assert.deepEqual(candidate, anchor, 'All engines must receive the same landscape')
  if (id === 'smartimposter') {
    assert.equal(a.stats.samples, 16)
    assert.equal(b.stats.samples, 16)
  }
  const render = (r) => {
    const { drawCalls, triangles } = r.stats.rendererInfo?.render ?? {}
    return {
      luma: +r.metrics.candidate.toFixed(2),
      drawCalls,
      triangles,
      componentDraws: r.stats.representation?.componentDraws,
    }
  }
  const response = await json(after, id, '-lighting')
  assert.ok(response.canopy > 1000 && response.ground > 1000)
  assert.ok(response.both < Math.min(response.canopy, response.ground), id + ' material responses overlap too much')
  const exposures = {}
  if (id !== 'native') {
    for (const [label, canopyEV, groundEV] of [
      ['canopy', 1, 0],
      ['ground', 0, 1],
      ['reset', 0, 0],
    ]) {
      const frame = await json(after, id, '-' + label)
      assert.deepEqual(frame.stats.forestLight, { ...forestLight, canopyEV, groundEV })
      if (id === 'smartimposter') assert.equal(frame.stats.samples, 16)
      assert.equal(frame.stats.routes.count, anchor.trees.count)
      exposures[label] = render(frame).luma
    }
    assert.ok(exposures.canopy > exposures.reset && exposures.ground > exposures.reset)
    assert.ok(Math.abs(exposures.reset - render(b).luma) < 2, id + ' failed to return to neutral exposure')
  }
  settings[id] = { before: render(a), after: render(b), exposures, response }
}
await mkdir(output, { recursive: true })
await writeFile(join(output, site + '-measurements.json'), JSON.stringify(settings, null, 2) + '\n')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const title = site === 'tabor' ? 'Tabor Mountain' : 'Purden Lake'
  async function sheet(name, heading, columns) {
    const width = 64 + columns.length * 440 + 12 * (columns.length - 1)
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const rows = []
    for (const [id, label] of Object.entries(engines)) {
      const images = []
      for (const [dir, suffix, caption] of columns) {
        const file = await readFile(join(dir, stem(id) + suffix + '.png'))
        images.push(
          '<figure><figcaption>' +
            caption +
            '</figcaption><img width="440" height="440" src="data:image/png;base64,' +
            file.toString('base64') +
            '"></figure>',
        )
      }
      rows.push('<h2>' + label + '</h2><section>' + images.join('') + '</section>')
    }
    await page.setContent(`<!doctype html><html lang="en"><style>
      body{margin:0;background:#10231f;color:#f5f4eb;font:16px Arial,sans-serif;padding:32px}
      header{color:#a7d4aa;letter-spacing:2px;font-size:14px;font-weight:600;text-transform:uppercase}
      h1{font-size:32px;margin:10px 0 6px;letter-spacing:-.75px}p{color:#c9d7d0;margin:0}
      h2{font-size:21px;margin:26px 0 9px;padding-top:14px;border-top:1px solid #38514b}
      section{display:flex;gap:12px}figure{margin:0}figcaption{margin-bottom:9px;color:#c9d7d0}img{display:block}
    </style><header>Forest Tree Lab · ${title}</header><h1>${heading}</h1>
    <p>${anchor.trees.count} trees and shrub patches · Same camera and sun · 440 × 440 per frame</p>${rows.join('')}`)
    await page.screenshot({ path: join(output, site + '-' + name + '.png'), fullPage: true })
    await page.close()
  }
  await sheet('comparison', 'Crown shapes and forest floor', [
    [before, '', 'Before'],
    [after, '', 'BC forest floor · neutral exposure'],
  ])
  await sheet('lighting', 'Canopy and ground light', [
    [after, '', 'Neutral'],
    [after, '-canopy', 'Canopy +1 EV'],
    [after, '-ground', 'Ground +1 EV'],
  ])
} finally {
  await browser.close()
}
