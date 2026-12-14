import { createHash } from 'node:crypto'
import { orderedGlb } from './glb.mjs'

// Reject a blank GPU readback even if the exporter wrote a well-formed zip.
export function validateAtlas({ grid, tile, size, system, version }, colour, surface) {
  if (
    !Number.isInteger(grid) ||
    grid < 3 ||
    !Number.isInteger(tile) ||
    tile < 1 ||
    version !== 1 ||
    system !== 'depth' ||
    size !== grid * tile ||
    colour?.length !== size * size * 4 ||
    surface?.length !== colour.length
  )
    throw Error('Unexpected atlas format or byte count')
  const occupied = new Set()
  for (let pixel = 0; pixel < size * size; pixel++) {
    if (colour[pixel * 4 + 3] && surface[pixel * 4 + 2]) {
      const row = Math.floor(pixel / (size * tile))
      occupied.add(row * grid + Math.floor((pixel % size) / tile))
    }
  }
  if (occupied.size !== grid * grid) throw Error('Missing colour or depth in an atlas tile')
}

export function triangleCount(doc) {
  let total = 0
  for (const mesh of doc.meshes)
    for (const primitive of mesh.primitives) {
      const count = doc.accessors[primitive.indices ?? primitive.attributes.POSITION].count
      if ((primitive.mode ?? 4) !== 4 || !count || count % 3) throw Error('Expected glTF triangles')
      total += count / 3
    }
  return total
}

export function assemble(files, asset, recipe, metadata) {
  const json = (file) => JSON.parse(Buffer.from(files[file]).toString('utf8'))
  const plan = json('lod.json')
  const atlas = json('atlas.json')
  validateAtlas(atlas, files['colour.rgba'], files['surface.rgba'])
  if (
    plan.units !== 'percent-screen-height' ||
    plan.levels.length !== 4 ||
    plan.levels.some(
      (level, i) => !files[level.file] || level.file !== (i === 3 ? 'atlas.json' : 'LOD' + i + '.glb'),
    ) ||
    atlas.recipe.species !== recipe.species
  )
    throw Error('Invalid LOD chain or mismatched species')
  const frames = json('leaves.json')
  if (frames.species !== recipe.species || frames.seed !== recipe.seed || frames.levels.length !== 3)
    throw Error('Attachment recipe mismatch')
  let prior
  for (const [i, level] of frames.levels.entries()) {
    const ids = new Set(level.leaves.map((l) => l.id))
    if (
      level.level !== plan.levels[i].level ||
      level.factor !== plan.levels[i].factor ||
      ids.size !== level.leaves.length ||
      level.leaves.some(
        (l) =>
          !Number.isInteger(l.id) ||
          (prior && !prior.has(l.id)) ||
          l.size.length !== 2 ||
          l.position.length !== 3 ||
          l.quaternion.length !== 4 ||
          ![...l.position, ...l.quaternion, ...l.size].every(Number.isFinite),
      )
    )
      throw Error('Invalid leaf transforms for LOD ' + i)
    prior = ids
  }
  const inventory = []
  for (const file of Object.keys(files).sort()) {
    if (!/^[\w-]+\.(glb|json|png|rgba)$/.test(file)) throw Error('Unexpected bundle entry ' + file)
    if (file.endsWith('.glb')) {
      const data = orderedGlb(Buffer.from(files[file]))
      const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
      const level = plan.levels.find((level) => level.file === file)
      if (triangleCount(gltf) !== level?.triangles) throw Error('Triangle count mismatch in ' + file)
      files[file] = data
    }
    const bytes = files[file]
    inventory.push({ file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
  }
  const drawings = metadata.native.flatMap((d) =>
    d.references.filter((ref) => ref.name === asset.name).map((ref) => ({ id: d.id, form: d.form, match: ref.match })),
  )
  return {
    version: 1,
    key: asset.key,
    botanicalName: asset.botanicalName,
    recipe,
    drawings,
    source: metadata.source,
    revision: metadata.revision,
    license: metadata.license,
    frame: 'glTF, Y up. See lod.json for bounds and percent-screen-height thresholds.',
    lod: 'lod.json',
    attachments: 'leaves.json',
    atlas: 'atlas.json',
    files: inventory,
  }
}
