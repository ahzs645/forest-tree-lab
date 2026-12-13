import 'tsx'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { replaceOnce } from '../scripts/worker-adapters.mjs'
const { drawings, indexedMesh, restoreMesh, specimen } = await import('../src/assets.ts')
const { validateMesh, checkedBytes } = await import('../src/bank.ts')
const { worldGeometry, worldSpray } = await import('../adapters/worldgen.ts')
const { naniteSource } = await import('../adapters/nanite.ts')
const { initial, fixture } = await import('../src/fixture.ts')
const { workerScene } = await import('../src/external.ts')
const { ACCEPTS_STAND_FIELDS, ACCEPTS_STAND_COMPONENTS } = await import('../src/pgmaps/sceneComponents.ts')

test('all 58 shared meshes round-trip and preserve wood and card topology across engines', () => {
  for (const { drawing } of drawings)
    for (const variant of [0, 1]) {
      const mesh = indexedMesh(drawing, variant)
      const row = { drawing, variant, triangles: mesh.indices.length / 3 }
      validateMesh(row, mesh)
      assert.deepEqual(restoreMesh({ mesh, row }), specimen(drawing, variant, true).mesh)
      const world = worldGeometry(THREE, mesh, 20, 5)
      const { bark, leaves, radius } = naniteSource(mesh, 20, 0.25)
      assert.equal(world.index.count, mesh.indices.length)
      assert.equal(world.groups[0].count, bark.idx.length)
      assert.equal(world.groups[1].count, (leaves.pos.length / 12) * 6)
      assert.deepEqual(world.getAttribute('position').array.subarray(bark.pos.length), leaves.pos)
      assert.ok(radius > 0 && Number.isFinite(radius))
      assert.ok(world.boundingBox.max.y > 15 && world.boundingBox.max.y < 35)
      world.dispose()
    }
})

test('the shared Nanite inventory keeps dimensions while avoiding the component shortcut', () => {
  const scene = fixture({ ...initial, stand: true, drawing: 'pineYoung' })
  const caps = [ACCEPTS_STAND_FIELDS, ACCEPTS_STAND_COMPONENTS, 'bc-species-v1']
  const base = workerScene(scene, caps, 'nanite', false)
  const shared = workerScene(scene, caps, 'nanite', true)
  assert.ok(base.trees.fields.includes('crownBase'))
  assert.deepEqual(shared.trees.fields, ['x', 'y', 'z', 'species', 'height', 'crownWidth', 'tone'])
  assert.equal(shared.trees.count, 495)
  for (let i = 0; i < 495; i++) {
    const offset = i * base.trees.fields.length
    assert.deepEqual(shared.trees.data.slice(i * 7, i * 7 + 7), base.trees.data.slice(offset, offset + 7))
  }
})

test('reject damaged geometry, altered asset bytes and ambiguous adapter hooks', async () => {
  const mesh = indexedMesh('pine', 0)
  mesh.indices[0] = mesh.bark.length
  assert.throws(() => validateMesh({ triangles: mesh.indices.length / 3 }, mesh), /Invalid shared geometry/)
  await assert.rejects(checkedBytes(new URL('data:text/plain,changed'), '0'.repeat(64)), /checksum mismatch/)
  assert.throws(() => replaceOnce('aaa', 'a', 'b'), /source changed/)
  assert.throws(() => replaceOnce('bbb', 'a', 'b'), /source changed/)
})

test('Worldgen preserves the spray alpha while remapping lightness', () => {
  const rgba = Uint8Array.of(0, 0, 0, 0, 230, 230, 230, 118, 255, 255, 255, 255)
  const adapted = worldSpray(rgba)
  assert.deepEqual(
    [...adapted].filter((_, i) => i % 4 === 3),
    [0, 118, 255],
  )
  assert.ok(adapted[0] > 0 && adapted[4] > adapted[0])
  assert.equal(rgba[0], 0)
})
