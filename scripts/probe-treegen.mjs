// Manual integration test against built output with the pinned generator enabled.
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'

const out = process.env.PGMAPS_TREE_PROBE_OUT ?? 'artifacts/generator'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
function decodeGlb(bytes) {
  const b = Buffer.from(bytes)
  assert.equal(b.toString('utf8', 0, 4), 'glTF')
  assert.equal(b.readUInt32LE(8), b.length)
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)))
}
try {
  const page = await browser.newPage({ viewport: { width: 1370, height: 1070 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 260))
  })
  page.setDefaultTimeout(Number(process.env.TREE_LAB_TIMEOUT_MS ?? 180000))
  const el = (id) => page.locator('#' + id)
  const change = async (id, value) =>
    el(id).evaluate((e, v) => {
      e.value = v
      e.dispatchEvent(new Event('change'))
    }, String(value))
  const download = async (id, name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), el(id).click()]).catch(async (err) => {
      if (id === 'forestGlb') console.error('Stand export status', await el('forestProgress').textContent(), errors)
      throw err
    })
    const path = out + '/' + name
    await file.saveAs(path)
    return readFile(path)
  }
  const stats = async (name) => JSON.parse(await download('report', name + '.json')).stats
  await page.goto(process.env.TREE_LAB_URL ?? 'http://127.0.0.1:4310/')
  await page.waitForSelector('#scores strong')
  await page.locator('nav [data-value=treegen]').click()
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('fit to size'))
  assert.equal(await page.locator('#recipes option').count(), 1441)
  const pine = await stats('pine')
  assert.equal(pine.recipe.leafOpacity, 1)
  const doc = decodeGlb(await download('glb', 'pine.glb'))
  const leaf = doc.materials.find((m) => m.name === 'leaf')
  assert.equal(leaf.alphaMode, 'MASK')
  assert.equal(leaf.alphaCutoff, 0.43)
  const leaves = JSON.parse(await download('leaves', 'pine-leaves.json'))
  assert.equal(leaves.revision, pine.revision)
  assert.deepEqual(
    leaves.levels.map((l) => l.leaves.length),
    [19652, 9462, 3505],
  )
  let prior
  for (const level of leaves.levels) {
    const ids = new Set(level.leaves.map((f) => f.id))
    assert.equal(ids.size, level.leaves.length)
    assert.ok(level.leaves.every((f) => f.kind === 'shoot' && (!prior || prior.has(f.id))))
    prior = ids
  }
  console.log('Pine cutout and stable shoot IDs passed')
  await el('collection').selectOption('canada')
  assert.equal(await page.locator('#recipes option').count(), 173)
  await el('collection').selectOption('bc')
  assert.equal(await page.locator('#recipes option').count(), 17)
  await el('collection').selectOption('ground')
  assert.equal(await page.locator('#recipes option').count(), 4)
  assert.equal((await stats('twinflower')).triangles, 6)
  await el('drawing').selectOption({ label: 'Black cottonwood' })
  assert.equal(await el('recipe').inputValue(), '')
  assert.ok(await el('glb').isDisabled())
  assert.match(await el('status').innerText(), /No reference/)
  await el('drawing').selectOption({ label: 'Interior spruce' })
  assert.equal((await stats('hybrid')).match, 'parent')
  await el('drawing').selectOption({ label: 'Yellow-cedar' })
  const cedar = await stats('cedar')
  assert.equal(cedar.key, 'treegen/1015')
  assert.equal(cedar.match, 'species')
  await el('barkSource').selectOption('Paper Birch')
  await change('roots', 0.65)
  await el('moss').check()
  const edited = await stats('detail')
  assert.equal(edited.recipe.barkSource, 'Paper Birch')
  assert.equal(edited.recipe.surfaceRoots, 0.65)
  assert.equal(edited.recipe.epiphytes.species, 'Cushion Moss')
  assert.ok(edited.triangles > cedar.triangles)
  await el('drawing').selectOption({ label: 'Trembling aspen' })
  const summer = await stats('summer')
  assert.equal(summer.recipe.leaf, '#62883a')
  assert.equal(summer.recipe.barkSource, 'native')
  await download('png', 'summer.png')
  await change('autumn', 0.8)
  assert.equal((await stats('autumn')).recipe.autumn, 0.8)
  const autumn = await download('png', 'autumn.png')
  assert.ok(!autumn.equals(await readFile(out + '/summer.png')))
  await page.screenshot({ path: out + '/controls.png', fullPage: true })
  await el('drawing').selectOption({ label: 'Western larch' })
  await change('autumn', 1)
  assert.equal((await stats('larch')).recipe.leaf, '#cd841c')
  console.log('Ranges, missing reference, parent, cedar, bark, roots, moss, aspen and larch passed')
  await page.locator('nav [data-value=native]').click()
  for (const plot of ['tabor', 'purden']) {
    await el('plot').selectOption(plot)
    await page.waitForSelector('#scores strong')
    await el('landscape').click()
    await page.waitForSelector('#scores strong')
    const zip = unzipSync(await download('forestGlb', plot + '.zip'))
    const scene = JSON.parse(strFromU8(zip['scene.json']))
    const meta = JSON.parse(strFromU8(zip['instances.json']))
    const glb = decodeGlb(zip['forest.glb'])
    assert.ok(zip['treegen/LICENSE-TreeGen'].length > 100)
    assert.equal(meta.settings.plot, plot)
    assert.ok(glb.extensionsUsed.includes('EXT_mesh_gpu_instancing'))
    const records = meta.groups.flatMap((g) => g.records)
    const ids = records.filter((r) => r.form !== null).map((r) => r.id)
    assert.deepEqual(ids.sort(), scene.trees.ids.slice().sort())
    assert.ok(records.some((r) => r.form === 2 && r.species === 'Common Snowberry'))
    assert.ok(records.some((r) => r.match === 'parent' && r.species === 'White Spruce'))
    assert.equal(records.filter((r) => r.form === null).length, records.filter((r) => r.form === 2).length)
    const binStart = 28 + Buffer.from(zip['forest.glb']).readUInt32LE(12)
    for (const g of meta.groups) {
      const group = glb.nodes.filter((n) => n.name?.startsWith(g.recipe.species + ' '))
      assert.ok(group.length >= 1)
      for (const n of group) {
        const attrs = n.extensions.EXT_mesh_gpu_instancing.attributes
        const accessor = glb.accessors[attrs.TRANSLATION]
        const view = glb.bufferViews[accessor.bufferView]
        const b = Buffer.from(zip['forest.glb'].buffer, zip['forest.glb'].byteOffset, zip['forest.glb'].byteLength)
        assert.equal(accessor.count, g.records.length)
        for (const [i, p] of g.records.entries()) {
          const o = binStart + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 12)
          assert.ok(Math.abs(b.readFloatLE(o) - p.x) < 1e-4 && Math.abs(b.readFloatLE(o + 8) + p.y) < 1e-4)
          assert.ok(Number.isFinite(b.readFloatLE(o + 4)))
        }
      }
    }
    console.log(
      plot,
      ids.length,
      'source stems and patches',
      records.length - ids.length,
      'herbs',
      glb.nodes.length,
      'nodes',
      zip['forest.glb'].length,
      'bytes',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
