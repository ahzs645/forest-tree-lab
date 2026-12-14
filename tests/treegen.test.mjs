import 'tsx'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
const { coniferExport, foliage, revision, trialSpecies } = await import('../src/treegen.ts')
const { fixture, initial } = await import('../src/fixture.ts')
const { planStand } = await import('../src/standExport.ts')

test('conifer membership survives material changes and rejects name-only matches', () => {
  for (const opacity of [1, 0.6, undefined]) {
    const included = (name, botanicalName) => coniferExport({ name, botanicalName, leafOpacity: opacity })
    assert.ok(included('Lodgepole Pine', 'Pinus contorta'))
    assert.ok(included('Two-needle Pinyon', 'Pinus edulis'))
    assert.ok(included('White Spruce', 'Picea glauca'))
    assert.ok(included('Wollemi Pine', 'Wollemia nobilis'))
    assert.ok(!included('Screw Pine', 'Pandanus tectorius'))
    assert.ok(!included('Unmapped'))
  }
})
test('summer aspen is green, larch uses its own needle palette, invalid seasons fail', () => {
  assert.equal(foliage('Quaking Aspen', 0).leaf, '#62883a')
  assert.equal(foliage('Quaking Aspen', 0.75).autumn, 0.75)
  assert.equal(foliage('Western Larch', 0).leaf, '#779b40')
  assert.equal(foliage('Western Larch', 1).leaf, '#cd841c')
  assert.deepEqual(foliage('Lodgepole Pine', 0), {})
  for (const n of [NaN, 1.1, -1]) assert.throws(() => foliage('Western Larch', n))
})
const cataloguePath = 'public/treegen/catalog.json'
const metadata = existsSync(cataloguePath) ? JSON.parse(readFileSync(cataloguePath)) : null
test('generated reference bank keeps all identities and the Canada evidence', { skip: !metadata }, () => {
  assert.equal(metadata.revision, revision)
  const c = metadata.catalog
  assert.equal(new Set(c.map((a) => a.key)).size, 1441)
  assert.equal(c.filter((a) => a.nativeCountries.includes('canada')).length, 173)
  const conifers = c.filter(coniferExport)
  assert.equal(conifers.length, 60)
  assert.ok(conifers.every((a) => a.leafOpacity === 1))
  const mature = metadata.native.filter((a) => a.form === 'mature')
  assert.equal(mature.filter((a) => a.references.some((r) => r.match === 'species')).length, 15)
  assert.deepEqual(mature.find((a) => a.drawing === 'cottonwood').references, [])
  assert.equal(mature.find((a) => a.drawing === 'yellowCedar').references[0].name, 'Alaska Yellow Cedar')
  assert.equal(mature.find((a) => a.drawing === 'spruce').references.filter((r) => r.match === 'parent').length, 2)
})
for (const plot of ['tabor', 'purden']) {
  test(
    plot + ' export keeps the original stem IDs, labels proxies and separates illustrative herbs',
    { skip: !metadata },
    () => {
      const settings = { ...initial, plot, understorey: true, lidar: true, harvest: true, distance: 132, elevation: 26 }
      const scene = fixture(settings)
      const plants = planStand(scene, settings, metadata)
      const stems = plants.filter((p) => p.form !== null)
      assert.deepEqual(
        stems.map((p) => p.id),
        scene.trees.ids,
      )
      assert.equal(plants.length, new Set(plants.map((p) => p.id)).size)
      assert.deepEqual(plants, planStand(scene, settings, metadata))
      const patches = stems.filter((p) => p.form === 2)
      assert.ok(
        patches.length > 0 && patches.every((p) => p.species === trialSpecies.shrub && p.match === 'illustrative'),
      )
      assert.equal(plants.length - stems.length, patches.length)
      assert.ok(stems.some((p) => p.form === 1))
      assert.ok(
        stems.filter((p) => p.drawing === 'spruce').every((p) => p.match === 'parent' && p.species === 'White Spruce'),
      )
      if (plot === 'tabor') assert.equal(stems.length, 536)
      assert.throws(() => planStand(scene, settings, { ...metadata, native: [] }), /No mapped/)
      scene.trees.ids[1] = scene.trees.ids[0]
      assert.throws(() => planStand(scene, settings, metadata), /stable ID/)
    },
  )
}

test(
  'isolated candidate bank preserves all four rendering routes and the original digests',
  { skip: !existsSync('public/trial/bank/index.json') },
  async () => {
    const { createHash } = await import('node:crypto')
    const THREE = await import('three')
    const { validateMesh } = await import('../src/bank.ts')
    const { restoreMesh } = await import('../src/assets.ts')
    const { worldGeometry } = await import('../adapters/worldgen.ts')
    const { naniteSource } = await import('../adapters/nanite.ts')
    const read = (path) => JSON.parse(readFileSync(path))
    const trial = read('public/trial/bank/index.json')
    const release = read('public/shared/bank/index.json')
    const manifest = read('public/trial/smartimposter/assets/manifest.json')
    assert.equal(trial.smartModelHash.slice(0, 12), manifest.version)
    assert.notEqual(trial.smartModelHash, release.smartModelHash)
    assert.equal(trial.spray.sha256, release.spray.sha256)
    const { compiledFrame } = await import('../src/bank.ts')
    const { isolateSpray } = await import('../adapters/geometry.ts')
    const { compileCards, agreement } = await import('../scripts/compile-cards.mjs')
    const { bakeTreeView } = await import('../src/pgmaps/impostorBake.ts')
    const { SPRAY_CELL_PIXELS } = await import('../src/pgmaps/treeSprays.ts')
    const sheet = { ...trial.spray, pixels: readFileSync('public/trial/bank/spray.rgba') }
    assert.equal(trial.models.length, 13)
    assert.deepEqual(new Set(trial.models.map((r) => r.drawing)), new Set(Object.keys(trialSpecies)))
    for (const row of trial.models) {
      const raw = readFileSync('public/trial/bank/' + row.file)
      assert.equal(createHash('sha256').update(raw).digest('hex'), row.sha256)
      const control = release.models.find((r) => r.file === row.file)
      assert.equal(row.smartId, control.smartId)
      assert.notEqual(row.sha256, control.sha256)
      assert.equal(row.reference.revision, revision)
      assert.equal(row.reference.recipe.species, trialSpecies[row.drawing])
      assert.ok(manifest.variants.some((v) => v.id === row.smartId))
      const mesh = JSON.parse(raw)
      validateMesh(row, mesh)
      assert.equal(restoreMesh({ mesh, row }).indices.value.length, 3 * row.triangles)
      const preview = readFileSync('public/trial/bank/' + row.reference.preview.file)
      assert.equal(createHash('sha256').update(preview).digest('hex'), row.reference.preview.sha256)
      const { decode } = await import('fast-png')
      const sheetImage = decode(preview)
      assert.deepEqual([sheetImage.width, sheetImage.height], [16 * 58, 3 * 192])
      const parent = row.reference.source
      assert.equal(row.reference.controlSha256, control.sha256)
      assert.equal(row.reference.recipe.seed, trial.policy.seeds[row.variant])
      const full = readFileSync('public/trial/bank/' + parent.file)
      assert.equal(createHash('sha256').update(full).digest('hex'), parent.sha256)
      const original = JSON.parse(full)
      assert.equal(original.indices.length, parent.triangles * 3)
      assert.equal(
        row.reference.match,
        row.drawing === 'spruce' ? 'parent' : row.drawing === 'shrub' ? 'illustrative' : 'species',
      )
      const cards = readFileSync('public/trial/bank/' + row.cards.file)
      const model = { mesh, row, cards: new Uint8ClampedArray(cards) }
      assert.equal(row.cards.sourceSha256, row.sha256)
      assert.equal(createHash('sha256').update(cards).digest('hex'), row.cards.sha256)
      assert.equal(row.cards.file, row.cards.sha256 + '.cards')
      const before = compileCards(row.drawing, { row: { ...row, ...parent }, mesh: original })
      const score = agreement(before, { data: cards })
      assert.ok(
        score.minimum >= trial.policy.minOverlap &&
          score.mean >= trial.policy.meanOverlap &&
          score.maxAreaError <= trial.policy.maxAreaError,
      )
      if (row.drawing !== 'shrub') {
        assert.ok(row.triangles < parent.triangles)
        assert.equal(row.reference.candidates.at(-1).mean, score.mean)
      }
      for (let i = 0; i < 16; i++) {
        const frame = compiledFrame(model, 16, i)
        const live = bakeTreeView(restoreMesh(model), row.drawing, (i * Math.PI * 2) / 16, 58, 192)
        assert.deepEqual(frame, { colour: live.colour, surface: live.surface })
        if (i % 2 === 0) assert.deepEqual(compiledFrame(model, 8, i / 2), frame)
      }
      const cut = isolateSpray(mesh, sheet, SPRAY_CELL_PIXELS)
      assert.equal(cut.spray.width, SPRAY_CELL_PIXELS)
      assert.equal(cut.mesh.indices, mesh.indices)
      for (let i = 0; i < mesh.uvs.length; i += 2) {
        if (mesh.uvs[i] < 0) continue
        const sample = (uvs, s) => 4 * (Math.floor(uvs[i] * s.width) + s.width * Math.floor(uvs[i + 1] * s.height))
        const a = sample(mesh.uvs, sheet),
          b = sample(cut.mesh.uvs, cut.spray)
        assert.ok(cut.mesh.uvs[i] > 0 && cut.mesh.uvs[i] < 1)
        assert.deepEqual([...sheet.pixels.subarray(a, a + 4)], [...cut.spray.pixels.subarray(b, b + 4)])
      }
      const world = worldGeometry(THREE, cut.mesh, 20, 5)
      const { leaves, bark } = naniteSource(mesh, 20, 0.25)
      assert.equal(world.index.count, 3 * row.triangles)
      assert.equal(world.groups[0].count, bark.idx.length)
      assert.equal(world.groups[1].count, leaves.pos.length / 2)
      assert.equal(leaves.pos.length / 12, row.reference.attachments * (row.drawing === 'shrub' ? 1 : 2))
      world.dispose()
    }
  },
)
