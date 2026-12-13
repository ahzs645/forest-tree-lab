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
async function bake(page, asset) {
  const recipe = { species: asset.name, seed, detail: 'balanced', resolution: 256 }
  await page.addScriptTag({ path: 'public/treegen/generator.js' })
  const start = performance.now()
  const download = page.waitForEvent('download', { timeout: 180000 })
  const [zip] = await Promise.all([
    download,
    page.evaluate(async (recipe) => {
      const { THREE, createTree, bakeImpostor, lodBundle } = TreeGen
      const renderer = new THREE.WebGLRenderer()
      const tree = createTree(recipe)
      let atlas
      try {
        atlas = bakeImpostor(renderer, tree, { system: 'depth', grid: 5, tile: 128 })
        const data = await lodBundle(renderer, tree, atlas, { system: 'depth', count: 3 })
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
