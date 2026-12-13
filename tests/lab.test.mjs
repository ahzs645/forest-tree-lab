import 'tsx'
import assert from 'node:assert/strict'
import { test } from 'node:test'
const { describe, drawings, linksFor, indexedMesh } = await import('../src/assets.ts')
const { initial, fixture } = await import('../src/fixture.ts')
const { compare } = await import('../src/metrics.ts')
const { depthTrial } = await import('../src/depth.ts')
const { sceneForEngine } = await import('../src/pgmaps/sceneComponents.ts')

test('asset IDs are stable and exact species, juvenile forms and parent references remain distinct', () => {
  assert.equal(new Set(drawings.map((a) => a.id)).size, drawings.length)
  const catalog = [
    { name: 'Pine', botanicalName: 'Pinus contorta' },
    { name: 'White', botanicalName: 'Picea glauca' },
  ]
  assert.equal(linksFor(describe('pine'), catalog)[0].match, 'species')
  assert.equal(linksFor(describe('spruce'), catalog)[0].match, 'parent')
  assert.deepEqual(linksFor(describe('shrub'), catalog), [])
  for (const drawing of drawings) {
    const scene = fixture({ ...initial, drawing: drawing.drawing })
    assert.equal(scene.trees.species[scene.trees.data[3]], drawing.species)
    assert.equal(scene.trees.fields.length, scene.trees.data.length)
    assert.equal(scene.trees.data[10], { mature: 0, young: 1, shrub: 2 }[drawing.form])
    assert.ok(scene.trees.data.every(Number.isFinite))
    const mesh = indexedMesh(drawing.drawing, 0)
    assert.equal(mesh.positions.length, mesh.normals.length)
    assert.equal(mesh.bark.length * 3, mesh.positions.length)
    assert.ok(mesh.indices.length > 0 && mesh.indices.every((v) => v >= 0 && v < mesh.bark.length))
  }
})
test('the seeded stand keeps its inventory and sun when only the camera changes', () => {
  const scene = fixture({ ...initial, stand: true })
  const moved = fixture({ ...initial, stand: true, distance: 210, elevation: 45, azimuth: 90 })
  assert.equal(scene.trees.count, 495)
  assert.deepEqual(scene.trees, moved.trees)
  assert.deepEqual(scene.environment, moved.environment)
  assert.ok(moved.camera.position[0] < 0 && moved.camera.position[2] > 700)
  const old = sceneForEngine(fixture({ ...initial, drawing: 'sitkaSpruce' }), [])
  assert.notEqual(old.trees.species[old.trees.data[3]], 'sitkaSpruce')
  assert.ok(!old.trees.fields.includes('form'))
})
test('a match outside a patch cannot hide a lost tree inside the patch', () => {
  const bg = [217, 227, 219, 255]
  const a = new Uint8ClampedArray([...bg, 10, 20, 30, 255]),
    b = new Uint8ClampedArray([...bg, ...bg])
  const patch = { x: 0.5, y: 0, w: 0.5, h: 1 }
  assert.equal(compare(a, a, 2, patch).overlap, 1)
  assert.equal(compare(a, b, 2, patch).overlap, 0)
  assert.equal(compare(a, b, 2, patch).areaError, 1)
  assert.equal(compare(a, a, 2, patch).stops, 0)
  assert.throws(() => compare(a, b, 1, { ...patch, h: 0 }))
})
test('nearest-surface projection stays bounded and improves steep pine views', () => {
  const rows = depthTrial(initial)
  for (const row of rows) assert.ok(row.depth > 0 && row.depth <= 1 && row.flat > 0 && row.flat <= 1)
  assert.ok(rows.at(-1).depth > rows.at(-1).flat + 0.05)
})

test('binary GLB images keep their identity when encoders finish in reverse order', async () => {
  const { orderedGlb } = await import('../scripts/glb.mjs')
  const doc = {
    meshes: [{}],
    accessors: [],
    bufferViews: [
      { byteOffset: 0, byteLength: 4 },
      { byteOffset: 4, byteLength: 4 },
    ],
    images: [{ bufferView: 1 }, { bufferView: 0 }],
  }
  const text = JSON.stringify(doc)
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4))
  const bytes = Buffer.alloc(36 + json.length)
  bytes.write('glTF')
  bytes.writeUInt32LE(2, 4)
  bytes.writeUInt32LE(bytes.length, 8)
  bytes.writeUInt32LE(json.length, 12)
  bytes.write('JSON', 16)
  json.copy(bytes, 20)
  bytes.writeUInt32LE(8, 20 + json.length)
  bytes.write('BIN', 24 + json.length)
  bytes.write('22221111', 28 + json.length)
  const result = orderedGlb(bytes)
  assert.equal(result.subarray(-8).toString(), '11112222')
  assert.deepEqual(orderedGlb(result), result)
  assert.throws(() => orderedGlb(bytes.subarray(0, 20)))
})
