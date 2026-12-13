import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
// Preserve landscape assets, extra variants, atlas slot order and dimensions
// from the host. Replace only ID matches with verified shared bank data.
export function smartModels(pg, bank, index) {
  const original = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/forestry/smartimposter-models.ts'], {
    cwd: pg,
    maxBuffer: 80 * 1024 * 1024,
    env: { ...process.env, PGMAPS_SMARTIMPOSTER_MODELS_DIR: '' },
  })
  const input = JSON.parse(original)
  const ids = new Map(input.models.map((m) => [m.id, m]))
  const out = resolve('artifacts/smartimposter')
  mkdirSync(out, { recursive: true })
  for (const row of index.models) {
    const raw = readFileSync(join(bank, row.file))
    if (sha256(raw) !== row.sha256) throw Error('Bad digest for ' + row.file)
    const id = row.drawing + (row.variant ? '_v' + row.variant : '')
    const target = ids.get(id)
    if (!target) continue
    const mesh = JSON.parse(raw)
    Object.assign(target, mesh)
    row.smartId = id
    writeFileSync(join(out, id + '.json'), JSON.stringify(target))
  }
  const spray = readFileSync(join(bank, index.spray.file))
  if (sha256(spray) !== index.spray.sha256 || !isDeepStrictEqual(input.spray.data, Array.from(spray)))
    throw Error('The SmartImposter spray sheet differs from the model bank')
  const models = JSON.stringify(input)
  writeFileSync('artifacts/smartimposter-models.json', models)
  return sha256(models)
}
