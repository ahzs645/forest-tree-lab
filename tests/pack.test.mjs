import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateAtlas, assemble, triangleCount } from '../scripts/pack.mjs'
import { orderedGlb } from '../scripts/glb.mjs'

const info = { version: 1, system: 'depth', grid: 3, tile: 2, size: 6, recipe: { species: 'White Spruce' } }
const pixels = () => new Uint8Array(4 * info.size ** 2).fill(128)

test('a depth bake needs non-empty coverage and depth in each view', () => {
  const colour = pixels(),
    surface = pixels()
  validateAtlas(info, colour, surface)
  for (const i of [2, 3, 8, 9]) surface[4 * i + 2] = 0
  assert.throws(() => validateAtlas(info, colour, surface), /Missing colour or depth/)
  assert.throws(() => validateAtlas(info, new Uint8Array(colour.length), pixels()), /Missing colour or depth/)
  assert.throws(() => validateAtlas(info, pixels(), surface.slice(4)), /byte count/)
})

test('reject missing levels, mixed species and invalid glTF containers before publishing', () => {
  const levels = ['LOD0.glb', 'LOD1.glb', 'LOD2.glb', 'atlas.json'].map((file) => ({ file }))
  const files = {
    'colour.rgba': pixels(),
    'surface.rgba': pixels(),
    'atlas.json': JSON.stringify(info),
    'lod.json': JSON.stringify({ levels, units: 'percent-screen-height' }),
    'LOD0.glb': pixels(),
    'LOD1.glb': pixels(),
  }
  assert.throws(() => assemble(files, {}, info.recipe, {}), /Invalid LOD/)
  files['LOD2.glb'] = pixels()
  assert.throws(() => assemble(files, {}, { species: 'Black Spruce' }, {}), /mismatched species/)
  assert.throws(() => orderedGlb(Buffer.alloc(24)), /Invalid binary glTF/)
})

test('mesh counts include indexed and unindexed glTF primitives', () => {
  const doc = {
    meshes: [{ primitives: [{ indices: 1, attributes: { POSITION: 0 } }, { attributes: { POSITION: 0 } }] }],
    accessors: [{ count: 6 }, { count: 12 }],
  }
  assert.equal(triangleCount(doc), 6)
  doc.meshes[0].primitives[0].mode = 1
  assert.throws(() => triangleCount(doc), /triangles/)
})
