import 'tsx'
import assert from 'node:assert/strict'
import { test } from 'node:test'
const { initial, fixture } = await import('../src/fixture.ts')
const { stands } = await import('../src/stands.ts')
const { treeRoutes } = await import('../src/routes.ts')
const { sceneForEngine } = await import('../src/pgmaps/sceneComponents.ts')
const { depthTrial } = await import('../src/depth.ts')

const components = ['stand-components-v1', 'stand-fields-v1']
const bc = [...components, 'bc-species-v1']
const fallback = {
  westernRedcedar: 'hemlock',
  yellowCedar: 'hemlock',
  ponderosaPine: 'pine',
  westernLarch: 'douglasFir',
  sitkaSpruce: 'spruce',
  redAlder: 'aspen',
  bigleafMaple: 'aspen',
  garryOak: 'aspen',
}
function routes(scene, caps) {
  const sent = caps ? sceneForEngine(scene, caps) : scene
  return treeRoutes(scene.trees, sent.trees, caps)
}

for (const [plot, near] of Object.entries({ tabor: 1351, purden: 1504 })) {
  test(plot + ' uses stable nested stems and preserves the recorded per-hectare total', () => {
    const settings = { ...initial, plot, distance: 110 }
    const fixed = fixture(settings)
    const at = (distance) => fixture({ ...settings, adaptive: true, distance })
    const full = at(110)
    const profile = stands[plot]
    assert.equal(
      profile.mix.reduce((sum, m) => sum + m.weight, 0),
      100,
    )
    assert.equal(full.trees.count, near)
    assert.equal(fixed.trees.count, 588)
    assert.deepEqual(full.camera, fixed.camera)
    assert.deepEqual(full.trees, at(120).trees)
    assert.deepEqual(fixed.trees, at(220).trees)
    assert.deepEqual(fixed.trees, at(280).trees)
    assert.deepEqual(full.trees, fixture({ ...settings, adaptive: true, elevation: 55, azimuth: 215, hour: 9 }).trees)
    const mid = at(155).trees
    assert.ok(mid.count > 588 && mid.count < near)
    for (const trees of [fixed.trees, mid, full.trees]) {
      const { data, ids, fields, count } = trees
      const stride = fields.length
      assert.equal(data.length, count * stride)
      assert.equal(new Set(ids).size, count)
      assert.deepEqual(ids, full.trees.ids.slice(0, count))
      let total = 0
      for (let i = 0; i < data.length; i += stride) {
        assert.ok(Math.abs(data[i]) <= 50 && Math.abs(data[i + 1]) <= 50)
        assert.ok(data[i + 4] > 0 && data[i + 5] > 0)
        assert.deepEqual(data.slice(i, i + 5), full.trees.data.slice(i, i + 5))
        assert.equal(data[i + 6], full.trees.data[i + 6])
        total += data[i + fields.indexOf('expansion')]
      }
      assert.ok(Math.abs(total - profile.stems) < 1e-6)
      const dist = treeRoutes(trees, trees).stand
      assert.equal(dist.length, profile.mix.length)
      for (const m of profile.mix) {
        const n = dist.find((r) => r.requested === m.species).count
        assert.ok(Math.abs(n / count - m.weight / 100) < 0.05)
      }
    }
    assert.throws(() => fixture({ ...settings, shared: true }), /single drawing/)
  })
}
test('a supported interior stand can still have eight catalogue substitutions', () => {
  const scene = fixture({ ...initial, plot: 'purden' })
  for (const caps of [undefined, bc, components]) {
    const { count, substituted, catalogue, formsSent } = routes(scene, caps)
    assert.equal(count, 588)
    assert.equal(substituted, 0)
    assert.equal(formsSent, true)
    assert.equal(catalogue.length, 17)
    const changed = Object.fromEntries(
      catalogue.filter((r) => r.requested !== r.sent).map((r) => [r.requested, r.sent]),
    )
    assert.deepEqual(changed, caps === components ? fallback : {})
  }
})
test('count substitutions per stem in the negotiated scene, including legacy two-step aliases', () => {
  const cedar = fixture({ ...initial, drawing: 'westernRedcedar', stand: true })
  for (const [caps, sent] of [
    [undefined, 'westernRedcedar'],
    [bc, 'westernRedcedar'],
    [components, 'hemlock'],
    [[], 'fir'],
  ]) {
    const report = routes(cedar, caps)
    assert.equal(report.substituted, sent === 'westernRedcedar' ? 0 : 495)
    assert.deepEqual(report.stand, [{ requested: 'westernRedcedar', sent, count: 495 }])
    assert.equal(report.formsSent, caps?.length !== 0)
  }
  for (const [drawing, sent] of Object.entries(fallback)) {
    const scene = fixture({ ...initial, drawing })
    assert.equal(routes(scene, components).stand[0].sent, sent)
  }
  const table = cedar.trees
  assert.throws(() => treeRoutes(table, { ...table, count: 1 }), /count changed/)
  assert.throws(() => treeRoutes(table, { ...table, data: [] }), /Invalid stem/)
  assert.throws(() => treeRoutes(table, { ...table, species: [] }), /Unresolved species/)
})
test('elevation comparison uses held-out reference angles and records capture selection', () => {
  const rows = depthTrial({ ...initial, drawing: 'spruce' })
  assert.deepEqual(
    rows.map((r) => r.sourceAngle),
    [25, 25, 55, 55, 55],
  )
  assert.deepEqual(
    rows.map((r) => r.lowerAngle),
    [0, 25, 25, 55, 55],
  )
  for (const r of rows) {
    assert.ok(![0, 25, 55].includes(r.angle))
    for (const value of [r.flat, r.depth, r.multiFlat, r.multiDepth, r.lowerDepth]) assert.ok(value > 0 && value <= 1)
    if (r.lowerAngle === r.sourceAngle) assert.equal(r.lowerDepth, r.multiDepth)
  }
  assert.ok(rows[3].multiDepth > rows[3].depth)
})

test('competition varies only the live crown base and retains it across camera distances', () => {
  for (const plot of ['tabor', 'purden']) {
    const opts = { ...initial, plot, adaptive: true, distance: 110 }
    const standard = fixture(opts).trees
    const trial = fixture({ ...opts, competition: true }).trees
    const far = fixture({ ...opts, competition: true, distance: 280 }).trees
    assert.deepEqual(trial.ids, standard.ids)
    const stride = trial.fields.length
    const base = trial.fields.indexOf('crownBase')
    let higher = 0,
      lower = 0
    for (let i = 0; i < trial.data.length; i++) {
      if (i % stride !== base) {
        assert.equal(trial.data[i], standard.data[i])
        continue
      }
      const v = trial.data[i],
        b = standard.data[i]
      if (v > b) higher++
      if (v < b) lower++
      assert.ok(v >= 0.7 * b && v <= b + 0.3 * (1 - b))
      if (i < far.data.length) assert.equal(v, far.data[i])
    }
    assert.ok(higher > 0 && lower > 0)
  }
})
