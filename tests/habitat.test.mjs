import 'tsx'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { fixture, initial } = await import('../src/fixture.ts')
const { canopyAt, cut, rings, habitatReport, plotDrawings, floorRecords } = await import('../src/habitat.ts')
const { treeRoutes } = await import('../src/routes.ts')
const { sceneForEngine } = await import('../src/pgmaps/sceneComponents.ts')
const { packScene, unpackScene } = await import('../src/pgmaps/scenePosting.ts')
const heights = JSON.parse(readFileSync(new URL('../src/canopy.json', import.meta.url)))
const rows = (t) =>
  Array.from({ length: t.count }, (_, i) => t.data.slice(t.fields.length * i, t.fields.length * (i + 1)))
const trial = { ...initial, understorey: true, lidar: true, harvest: true, distance: 132, elevation: 26 }
for (const plot of ['tabor', 'purden']) {
  const base = { ...initial, plot, distance: 132, elevation: 26 }
  const settings = { ...trial, plot }
  test(plot + ' understorey leaves the uncut overstorey intact and distinguishes trial targets from inventory', () => {
    const scene = fixture({ ...base, understorey: true })
    const report = habitatReport(scene, { ...base, understorey: true })
    assert.deepEqual(rows(scene.trees).slice(0, 588), rows(fixture(base).trees))
    assert.deepEqual(report.inventory, { mature: 588, shrub: plot === 'tabor' ? 255 : 147, young: 57 })
    assert.equal(report.understorey.shrubCoverPct, plot === 'tabor' ? 10 : null)
    assert.equal(report.targets.shrubCoverPct, plot === 'tabor' ? 10 : 6)
    assert.equal(report.targets.herbCoverPct, plot === 'tabor' ? 5 : 3)
    assert.equal(report.targets.shrubHeightM, 1)
    assert.deepEqual(fixture({ ...base, understorey: true, age: 15 }), scene)
  })
  test(plot + ' samples use metres north and east and distinguish missing measurements from gaps', () => {
    const m = heights[plot]
    assert.match(m.sha256, /^[a-f0-9]{64}$/)
    assert.equal(m.cells.length, 400)
    assert.equal(m.mask.length, 100)
    assert.equal(m.measuredPixels, 10000)
    assert.equal(m.gapPixels, plot === 'tabor' ? 278 : 68)
    let gaps = 0
    for (let i = 0; i < 400; i++) {
      const [dm, n, valid] = m.cells[i]
      assert.ok(dm > 0 && dm < 800)
      let covered = 0
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 5; x++) {
          const c = canopyAt(plot, (i % 20) * 5 + x - 49.5, Math.floor(i / 20) * 5 + y - 49.5)
          assert.equal(c.height, dm / 10)
          if (c.gap) gaps++
          else covered++
        }
      assert.equal(valid, 25)
      assert.equal(covered, n)
    }
    assert.equal(gaps, m.gapPixels)
    assert.equal(canopyAt(plot, 50, 0), null)
    assert.equal(canopyAt(plot, 0, -51), null)
    const a = fixture(base),
      b = fixture({ ...base, lidar: true })
    assert.equal(b.trees.count, plot === 'tabor' ? 572 : 585)
    const source = rows(a.trees)
    for (const [i, stem] of rows(b.trees).entries()) {
      const ref = source[a.trees.ids.indexOf(b.trees.ids[i])]
      assert.deepEqual(ref.slice(0, 4), stem.slice(0, 4))
      const sample = canopyAt(plot, ...stem.slice(0, 2))
      assert.ok(!sample.gap && stem[4] > 0 && stem[4] <= sample.height)
    }
  })
  test(plot + ' keeps a standing wildlife patch and accounts for every stem at the cut', () => {
    const full = fixture({ ...base, lidar: true })
    const scene = fixture({ ...base, lidar: true, harvest: true })
    const wood = rows(scene.treated)
    const { inventory, wood: w } = habitatReport(scene, settings)
    assert.equal(full.trees.count, inventory.mature + w.felled + w.stump + w.snag)
    assert.ok(Object.values(w).every((n) => n > 0))
    assert.equal(scene.openings[0].ageYears, 2)
    assert.equal(scene.openings[0].rings.length, 2)
    for (const ring of rings) assert.deepEqual(ring[0], ring.at(-1))
    const stemRows = rows(scene.trees)
    assert.ok(stemRows.some(([x, y]) => Math.hypot(x - 30, y - 14) < 7))
    assert.ok(stemRows.every(([x, y]) => !cut(x, y)))
    for (const [x, y, z, id, length, d, heading] of wood) {
      const kind = scene.treated.kinds[id]
      assert.equal(cut(x, y), kind === 'stump' || kind === 'log')
      assert.ok(length > 0 && d > 0 && z === 600)
      if (kind === 'felled') assert.ok(heading >= 60 && heading <= 120)
    }
    const g = scene.terrain
    assert.equal(g.heights.length, g.columns * g.rows)
    assert.ok(g.cover.includes(6))
    assert.ok(g.cover.every((v, i) => v !== 6 || g.canopy[i] === 0))
    for (const [i, v] of g.cover.entries()) {
      const x = g.west + (i % g.columns) * g.spacing,
        y = g.south + Math.floor(i / g.columns) * g.spacing
      assert.equal(v === 6, cut(x, y))
    }
  })
  test(plot + ' reports true forms, separates shrub placeholders and posts opening and wood fields losslessly', () => {
    const scene = fixture(settings)
    const { inventory } = habitatReport(scene, settings)
    assert.equal(inventory.mature + inventory.shrub + inventory.young, scene.trees.count)
    assert.ok(inventory.young > 0 && inventory.shrub > 0)
    assert.equal(scene.trees.ids.length, new Set(scene.trees.ids).size)
    const older = fixture({ ...settings, age: 15 })
    assert.deepEqual(older.treated, scene.treated)
    assert.ok(habitatReport(older, settings).inventory.young > inventory.young)
    assert.equal(older.openings[0].ageYears, 15)
    const caps = ['stand-fields-v1', 'stand-components-v1']
    for (const flags of [caps, [...caps, 'bc-species-v1']]) {
      const worker = sceneForEngine(scene, flags)
      const route = treeRoutes(scene.trees, worker.trees, flags)
      assert.equal(route.substituted, 0)
      assert.equal(route.stand.find((r) => r.drawing === 'shrub').count, inventory.shrub)
      assert.equal(route.stand.length, plotDrawings(plot, true).length)
      const packed = packScene(worker, { narrow: true })
      const unpacked = unpackScene(packed.scene)
      assert.deepEqual(unpacked.trees, worker.trees)
      assert.deepEqual(unpacked.treated, worker.treated)
      assert.deepEqual(unpacked.openings, worker.openings)
    }
    const old = sceneForEngine(scene, [])
    assert.equal(treeRoutes(scene.trees, old.trees, []).stand.find((r) => r.drawing === 'shrub').sentDrawing, 'aspen')
  })
  test(plot + ' preserves the baseline, including the solar settings, on reset', () => {
    const a = fixture(base)
    assert.equal(a.trees.count, 588)
    assert.equal(a.environment.look, 'via')
    assert.ok(!a.treated && !a.openings.length)
    const b = fixture(settings)
    const c = fixture({ ...settings, visibility: 2, canopyEV: 1, groundEV: -1 })
    assert.equal(a.environment.forestLight, undefined)
    const floor = { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d }
    assert.deepEqual(b.environment.forestLight, { canopyEV: 0, groundEV: 0, floor })
    assert.deepEqual(c.environment.forestLight, { canopyEV: 1, groundEV: -1, floor })
    assert.equal(c.environment.visibilityKm, 2)
    assert.equal(c.environment.look, 'photo')
    assert.deepEqual(b.trees, c.trees)
    assert.deepEqual(b.terrain, c.terrain)
    assert.deepEqual(b.treated, c.treated)
    assert.deepEqual(b.camera, c.camera)
    assert.deepEqual(b.environment.sunPosition, c.environment.sunPosition)
    assert.deepEqual(a, fixture(base))
  })
}
test('inventory omissions are explicit', () => {
  assert.equal(floorRecords.tabor.shrubCoverPct, 10)
  assert.equal(floorRecords.purden.shrubCoverPct, null)
  assert.equal(floorRecords.tabor.mossCoverPct, null)
})
