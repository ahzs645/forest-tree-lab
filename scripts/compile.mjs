// Local, optional generator. Never loaded by a report or the road-view build.
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { drawings, linksFor } from '../src/assets.ts'
import { chromium } from 'playwright'
import { orderedGlb } from './glb.mjs'
import { createHash } from 'node:crypto'

const root = resolve(process.env.TREEGEN_DIR ?? '.cache/ProcThreeTree')
const dest = resolve('public/treegen')
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
if (
  revision !== 'be19d12153765c600ffa72443ca9ba1872bb1e0a' ||
  execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim()
)
  throw Error('Use the clean TreeGen revision documented in README.md')
const { assetCatalog, rules } = await import(pathToFileURL(join(root, 'src/index.js')))
const { build } = createRequire(join(root, 'package.json'))('esbuild')
await mkdir(dest, { recursive: true })
const catalog = assetCatalog.map((a) => ({
  ...a,
  key: 'treegen/' + a.id,
  leafOpacity: rules({ species: a.name }).leafOpacity,
}))
const native = drawings.map((a) => ({ ...a, references: linksFor(a, catalog) }))
const metadata = { revision, license: 'MIT', source: 'https://github.com/SamG-Coder/ProcThreeTree', native, catalog }
await copyFile(join(root, 'LICENSE'), join(dest, 'LICENSE-TreeGen'))
await copyFile(join(root, 'node_modules/fflate/LICENSE'), join(dest, 'LICENSE-fflate'))
await copyFile(join(root, 'src/studies/NOTICE.md'), join(dest, 'Field-references.md'))
await copyFile(join(root, 'node_modules/three/LICENSE'), join(dest, 'LICENSE-Three'))
await writeFile(join(dest, 'catalog.json'), JSON.stringify(metadata))
await build({
  absWorkingDir: root,
  stdin: {
    contents: `
  export {createTree,rules,bakeImpostor} from './src/index.js'
  export {glb,lodBundle} from './editor/export.js'
  export * as THREE from 'three'
`,
    resolveDir: root,
  },
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'TreeGen',
  minify: true,
  outfile: join(dest, 'generator.js'),
})
console.log(
  catalog.length,
  'recipes,',
  native.length,
  'drawings,',
  catalog.filter((a) => a.leafOpacity === 0.6).length,
  '60% opacity presets',
)
if (process.argv.includes('--glb')) {
  const conifers = process.argv.includes('--conifers')
  const all = process.argv.includes('--all')
  const modelDir = join('artifacts', all ? 'all' : conifers ? 'conifers' : 'models')
  await mkdir(modelDir, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const page = await browser.newPage()
    await page.addScriptTag({ path: join(dest, 'generator.js') })
    const outputs = []
    const names = all
      ? catalog.map((a) => a.name)
      : conifers
        ? catalog.filter((a) => a.leafOpacity === 0.6 || a.botanicalName?.startsWith('Picea ')).map((a) => a.name)
        : [...new Set(native.flatMap((a) => a.references.map((r) => r.name)))]
    for (const species of names) {
      const recipe = { species, seed: 734, detail: 'balanced', resolution: 256 }
      const start = performance.now()
      const base64 = await page.evaluate(async (recipe) => {
        const tree = TreeGen.createTree(recipe)
        try {
          const data = new Uint8Array(await TreeGen.glb(tree))
          let text = ''
          for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768))
          return btoa(text)
        } finally {
          tree.dispose()
        }
      }, recipe)
      const asset = catalog.find((a) => a.name === species)
      const file = asset.id + '.glb'
      const bytes = orderedGlb(Buffer.from(base64, 'base64'))
      await writeFile(join(modelDir, file), bytes)
      outputs.push({
        key: asset.key,
        botanicalName: asset.botanicalName,
        file,
        recipe,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })
      console.log(species, bytes.length, Math.round(performance.now() - start) + ' ms')
    }
    await writeFile(join(modelDir, 'index.json'), JSON.stringify({ revision, outputs }, null, 2))
  } finally {
    await browser.close()
  }
}
