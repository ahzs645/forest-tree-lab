import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { buildSpraySheet } from '../src/pgmaps/treeSprays.ts'
import { drawings, indexedMesh } from '../src/assets.ts'

// One manifest, independent files. A build can pull just its supported drawings.
const folder = 'artifacts/native'
await mkdir(folder, { recursive: true })
async function store(file, bytes) {
  await writeFile(folder + '/' + file, bytes)
  return { file, bytes: Buffer.byteLength(bytes), sha256: createHash('sha256').update(bytes).digest('hex') }
}
const { width, height, data } = buildSpraySheet()
const spray = { width, height, ...(await store('spray.rgba', data)) }
const models = []
for (const asset of drawings) {
  for (const variant of [0, 1]) {
    const mesh = indexedMesh(asset.drawing, variant)
    const file = asset.drawing + '-' + variant + '.json'
    models.push({ ...asset, variant, triangles: mesh.indices.length / 3, ...(await store(file, JSON.stringify(mesh))) })
  }
}
const manifest = {
  version: 1,
  frame: 'z up, indexed triangles. Scale xy by crown width and z by height. Spray sheet is RGBA8.',
  spray,
  models,
}
await writeFile(folder + '/index.json', JSON.stringify(manifest, null, 2))
console.log(models.length, 'native models and one spray sheet')
