import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { access, cp, readFile, writeFile, rm, mkdir, mkdtemp, rename } from 'node:fs/promises'
import { read, smartModels } from './smart-models.mjs'
import { adapterPlugin, replaceOnce } from './worker-adapters.mjs'

if (!process.argv[2]) throw Error('Pass the PGMaps checkout with installed renderer dependencies')
const pg = resolve(process.argv[2])
const bank = resolve('artifacts/native')
const index = read(join(bank, 'index.json'))
const smart = resolve('public/engines/smartimposter')
const hash = smartModels(pg, bank, index)
if (hash !== read(join(smart, 'engine-manifest.json')).modelHash)
  throw Error('The SmartImposter atlas differs. Rebuild with the generated model overrides and import it first.')
await mkdir('.cache', { recursive: true })
const stage = await mkdtemp(resolve('.cache/link-'))
try {
  await cp(bank, join(stage, 'bank'), { recursive: true })
  await writeFile(join(stage, 'bank/index.json'), JSON.stringify({ ...index, smartModelHash: hash }, null, 2))
  const si = join(stage, 'smartimposter')
  await mkdir(si)
  const path = '../../engines/smartimposter/'
  const entry = await readFile(join(smart, 'pgmaps-engine.js'), 'utf8')
  await writeFile(
    join(si, 'pgmaps-engine.js'),
    replaceOnce(
      replaceOnce(entry, "'./pkg/", "'" + path + 'pkg/'),
      "new URL('assets/'",
      "new URL('" + path + "assets/'",
    ),
  )
  const scene = await readFile(join(smart, 'scene.mjs'), 'utf8')
  const marker = 'function speciesDrawing(byName, species, form, selector = 0) {'
  const boundary = scene.indexOf('\n}', scene.indexOf(marker))
  if (!scene.includes(marker) || boundary < 0) throw Error('SmartImposter scene hook changed')
  await writeFile(
    join(si, 'scene.mjs'),
    scene.slice(0, scene.indexOf(marker)) +
      marker +
      `
    const model=labModels.get(labQuery.get('sha256'))
    if(!model || !byName.has(model))throw Error('Drawing missing from SmartImposter atlas')
    if(!labConfirmed)self.postMessage({type:'lab-model-used',sha256:labQuery.get('sha256')})
    labConfirmed=true
    return byName.get(model)
  ` +
      scene.slice(boundary) +
      `
  const labQuery=new URLSearchParams(location.search)
  const labModels=new Map(${JSON.stringify(index.models.filter((r) => r.smartId).map((r) => [r.sha256, r.smartId]))})
  let labConfirmed=false
  `,
  )
  for (const engine of ['worldgen', 'nanite']) {
    const world = engine === 'worldgen'
    const dir = join(pg, 'vendor', world ? 'threejs-worldgen' : 'threejs-nanites')
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()
    if (commit !== read('public/engines/' + engine + '/engine.json').commit)
      throw Error(engine + ' worker source does not match imported worker')
    const { build } = await import(pathToFileURL(join(dir, 'node_modules/vite/dist/node/index.js')).href)
    if (world) process.env.PGMAPS_SCENE_WORKER = '1'
    const outDir = join(stage, engine)
    await build({
      root: world ? join(dir, 'example') : dir,
      mode: world ? 'production' : 'pgmaps-worker',
      base: './',
      plugins: [adapterPlugin(engine)],
      build: { outDir, emptyOutDir: true },
      logLevel: 'warn',
    })
    await access(join(outDir, 'pgmaps-engine.js'))
    console.log(engine, 'shared worker built from', commit)
  }
  await rm('public/shared', { force: true, recursive: true })
  await rename(stage, 'public/shared')
  console.log(
    index.models.length,
    'meshes,',
    index.models.filter((row) => row.smartId).length,
    'verified SmartImposter slots',
  )
} finally {
  await rm(stage, { recursive: true, force: true })
}
