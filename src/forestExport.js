import { planStand } from './standExport'
import { foliage } from './treegen'

// Separate the original PGMaps scene and instance identity from glTF transforms.
// Terrain, scene lighting and treatment geometry belong to the host.
export async function forestArchive(scene, settings, catalog, progress) {
  const { THREE: T, createForestModel, forestGLB } = window.TreeGen
  const { zipSync, strToU8 } = await import('fflate')
  const plants = planStand(scene, settings, catalog)
  const buckets = new Map()
  for (const plant of plants) {
    if (!buckets.has(plant.species)) buckets.set(plant.species, [])
    buckets.get(plant.species).push(plant)
  }
  const models = [],
    batches = [],
    groups = []
  const quality = { detail: 0.028, resolution: 128, meshlets: false }
  try {
    for (const [species, records] of buckets) {
      progress('Building ' + species + '…')
      await new Promise((r) => setTimeout(r, 0))
      const recipe = { species, seed: 734, ...foliage(species, 0) }
      const tree = createForestModel(recipe, quality)
      const model = models.push(tree) - 1
      const bounds = new T.Box3().setFromObject(tree, true),
        size = bounds.getSize(new T.Vector3())
      const width = Math.max(size.x, size.z)
      if (!(width > 0 && size.y > 0)) throw Error('Empty prototype ' + species)
      const matrices = new Float32Array(records.length * 16),
        colours = new Float32Array(records.length * 4)
      records.forEach((p, i) => {
        const sy = p.height === null ? 1 : p.height / size.y,
          sx = p.width === null ? 1 : p.width / width
        // The source tone is seeded per stem and independent of grouping/order.
        new T.Matrix4()
          .makeRotationY(2 * Math.PI * p.tone)
          .scale(new T.Vector3(sx, sy, sx))
          .setPosition(p.x, p.z - scene.origin.elevationMeters - bounds.min.y * sy, -p.y)
          .toArray(matrices, 16 * i)
        const v = 0.8 + 0.4 * p.tone
        colours.set([v, v, v, 1], i * 4)
      })
      groups.push({ recipe, triangles: tree.stats.triangles, records })
      batches.push({ model, matrices, colours })
    }
    const glb = await forestGLB(
      { models, batches, plan: { instances: plants } },
      {
        progress: (i, n) => progress('Writing prototype ' + i + ' of ' + n + '…'),
      },
    )
    const manifest = {
      version: 1,
      revision: catalog.revision,
      source: catalog.source,
      quality,
      settings,
      groups,
      frame:
        'Metres, X east, Y up relative to scene origin, Z south. Record order per species matches each instanced mesh.',
      notes: [
        'Stem locations are simulated. Herbs and shrub identities are illustrative. Young trees use scaled models.',
        'The GLB contains vegetation only. Refer to scene.json for the original terrain, treatment and tree records.',
      ],
    }
    const files = {
      'forest.glb': new Uint8Array(glb),
      'instances.json': strToU8(JSON.stringify(manifest)),
      'scene.json': strToU8(JSON.stringify(scene)),
    }
    const { withBase } = await import('./url')
    for (const path of [
      'LICENSE',
      'NOTICE.md',
      'treegen/LICENSE-TreeGen',
      'treegen/LICENSE-Three',
      'treegen/LICENSE-fflate',
      'treegen/Field-references.md',
    ]) {
      const r = await fetch(withBase('/' + path))
      if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw Error('Missing attribution ' + path)
      files[path] = new Uint8Array(await r.arrayBuffer())
    }
    return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
  } finally {
    for (const m of models) m.dispose()
  }
}
