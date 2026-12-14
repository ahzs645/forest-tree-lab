import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { assemble } from './pack.mjs'

const { values } = parseArgs({
  options: {
    species: { type: 'string' },
    references: { type: 'boolean' },
    resume: { type: 'boolean' },
    seed: { type: 'string', default: '734' },
  },
})
const seed = Number(values.seed)
if (!Number.isInteger(seed) || seed < 0 || seed > 999999) throw Error('Use an integer seed from 0 to 999999')
const metadata = JSON.parse(
  await readFile('public/treegen/catalog.json', 'utf8').catch(() => {
    throw Error('Build the source catalogue with npm run treegen first')
  }),
)
if (values.species && values.references) throw Error('Choose --references or --species')
const names = values.references
  ? [...new Set(metadata.native.flatMap((d) => d.references.map((r) => r.name)))]
  : [values.species ?? 'Lodgepole Pine']
const trees = names.map((name) => {
  const asset = metadata.catalog.find((a) => a.name === name || a.key === name)
  if (!asset?.isTree) throw Error('Choose a tree by its catalog name or treegen/<id> key')
  return asset
})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: JSON.parse(process.env.PGMAPS_CHROME_ARGS ?? '[]'),
})
try {
  await mkdir('artifacts/packs', { recursive: true })
  for (const name of ['LICENSE-TreeGen', 'Field-references.md', 'LICENSE-Three', 'LICENSE-fflate'])
    await copyFile(join('public/treegen', name), join('artifacts/packs', name))
  const packs = []
  for (const asset of trees) {
    if (values.resume) {
      const cached = await verifiedPack(asset)
      if (cached) {
        packs.push(cached)
        continue
      }
    }
    const page = await browser.newPage()
    try {
      const pack = await bake(page, asset)
      packs.push(pack)
    } finally {
      await page.close()
    }
  }
  if (values.references)
    await writeFile(
      'artifacts/packs/references-' + seed + '.json',
      JSON.stringify({ version: 1, revision: metadata.revision, seed, packs }, null, 2),
    )
} finally {
  await browser.close()
}
// Only resume the same recipe and revision after checking every declared file.
async function verifiedPack(asset) {
  const file = asset.id + '/' + seed + '/index.json'
  const base = join('artifacts', 'packs', String(asset.id), String(seed))
  let data
  try {
    data = JSON.parse(await readFile(join(base, 'index.json'), 'utf8'))
    if (
      data?.version !== 1 ||
      data.revision !== metadata.revision ||
      data.key !== asset.key ||
      data.botanicalName !== asset.botanicalName ||
      data.recipe?.seed !== seed ||
      data.recipe.species !== asset.name ||
      data.recipe.detail !== 'balanced' ||
      data.recipe.resolution !== 256 ||
      data.attachments !== 'leaves.json' ||
      data.atlas !== 'atlas.json' ||
      data.lod !== 'lod.json' ||
      !Array.isArray(data.files) ||
      new Set(data.files.map((item) => item?.file)).size !== data.files.length ||
      ![
        'leaves.json',
        'lod.json',
        'atlas.json',
        'recipe.json',
        'colour-preview.png',
        'surface-preview.png',
        'LOD0.glb',
        'LOD1.glb',
        'LOD2.glb',
        'surface.rgba',
        'colour.rgba',
      ].every((f) => data.files.some((item) => item?.file === f))
    )
      return
    for (const item of data.files) {
      if (!/^[\w-]+\.(glb|json|png|rgba)$/.test(item?.file)) return
      const b = await readFile(join(base, item.file))
      if (b.length !== item.bytes || createHash('sha256').update(b).digest('hex') !== item.sha256) return
    }
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return
    throw error
  }
  console.log('Verified existing pack', asset.name)
  return { key: asset.key, species: asset.name, botanicalName: asset.botanicalName, drawings: data.drawings, file }
}
async function bake(page, asset) {
  const recipe = { species: asset.name, seed, detail: 'balanced', resolution: 256 }
  await page.addScriptTag({ path: 'public/treegen/generator.js' })
  const start = performance.now()
  const download = page.waitForEvent('download', { timeout: 600000 })
  const [zip] = await Promise.all([
    download,
    page.evaluate(async (recipe) => {
      const { THREE, createTree, bakeImpostor, packageWithLeaves } = TreeGen
      const renderer = new THREE.WebGLRenderer()
      const tree = createTree(recipe)
      let atlas
      try {
        atlas = bakeImpostor(renderer, tree, { system: 'depth', grid: 5, tile: 128 })
        const data = await packageWithLeaves(renderer, tree, atlas, { system: 'depth', count: 3 })
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob([data], { type: 'application/zip' }))
        link.download = 'tree.zip'
        link.click()
      } finally {
        atlas?.dispose()
        tree.dispose()
        renderer.dispose()
      }
    }, recipe),
  ])
  const files = unzipSync(await readFile(await zip.path()))
  const index = assemble(files, asset, recipe, metadata)
  const out = join('artifacts', 'packs', String(asset.id), String(seed))
  await mkdir(out, { recursive: true })
  for (const [file, bytes] of Object.entries(files)) await writeFile(join(out, file), bytes)
  await writeFile(join(out, 'index.json'), JSON.stringify(index, null, 2))
  console.log(out, asset.name, index.files.length, 'files', Math.round(performance.now() - start), 'ms')
  return {
    key: index.key,
    species: asset.name,
    botanicalName: index.botanicalName,
    drawings: index.drawings,
    file: asset.id + '/' + seed + '/index.json',
  }
}
