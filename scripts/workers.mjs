// Import only the renderer build products and their distribution notices.
import { access, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (!process.argv[2]) throw Error('Pass the path of a built PGMaps checkout or an unpacked lab distribution')
const root = resolve(process.argv[2])
const pgmaps = existsSync(join(root, 'public/engines'))
const source = pgmaps ? join(root, 'public') : root
const engines = ['worldgen', 'nanite', 'smartimposter']
await mkdir('.cache', { recursive: true })
const tmp = await mkdtemp('.cache/import-')
try {
  const licenses = join(tmp, 'licenses')
  await mkdir(licenses)
  for (const id of engines) {
    const dir = join(source, 'engines', id)
    const manifest = JSON.parse(await readFile(join(dir, 'engine.json'), 'utf8'))
    if (manifest.id !== id || manifest.entry !== 'pgmaps-engine.js') throw Error('Unexpected worker manifest for ' + id)
    await access(join(dir, manifest.entry))
    if (id === 'smartimposter') await access(join(dir, 'LICENSE-SMARTIMPOSTER'))
    await cp(dir, join(tmp, 'engines', id), { recursive: true })
    console.log(id, manifest.commit, manifest.dirty ? '(modified)' : '')
  }
  const files = {
    worldgen: 'vendor/threejs-worldgen/LICENSE',
    nanite: 'vendor/threejs-nanites/LICENSE',
    'ez-tree': 'vendor/threejs-nanites/node_modules/@dgreenheck/ez-tree/LICENSE',
    'meshoptimizer.md': 'node_modules/meshoptimizer/LICENSE.md',
    three: 'node_modules/three/LICENSE',
  }
  for (const [name, file] of Object.entries(files))
    await cp(join(root, pgmaps ? file : 'licenses/' + name), join(licenses, name))
  if (pgmaps) {
    await writeFile(
      join(licenses, 'worldgen-changes.txt'),
      'This distribution uses the PGMaps Worldgen worker. See engines/worldgen/engine.json for its build revision and modification status.\n',
    )
  } else {
    for (const name of ['worldgen-changes.txt', 'worldgen.patch'])
      if (existsSync(join(root, 'licenses', name))) await cp(join(root, 'licenses', name), join(licenses, name))
  }
  await mkdir('public', { recursive: true })
  for (const name of ['engines', 'licenses']) {
    await rm(join('public', name), { recursive: true, force: true })
    await rename(join(tmp, name), join('public', name))
  }
} finally {
  await rm(tmp, { recursive: true, force: true })
}
