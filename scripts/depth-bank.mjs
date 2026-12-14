// One fixed azimuth, five held-out elevations per verified native model.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { installBankModel } from '../src/assets.ts'
import { validateMesh } from '../src/bank.ts'
import { depthTrial } from '../src/depth.ts'
import { initial } from '../src/fixture.ts'

const dir = process.argv[2] ?? 'artifacts/native'
const { models, spray, version } = JSON.parse(await readFile(dir + '/index.json'))
assert.equal(version, 1)
assert.ok(models.length)
const rows = []
for (const row of models) {
  assert.match(row.file, /^[a-zA-Z]+-\d+\.json$/)
  const bytes = await readFile(dir + '/' + row.file)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256)
  const mesh = JSON.parse(bytes)
  validateMesh(row, mesh)
  installBankModel({ row, mesh, spray })
  const trials = depthTrial({ ...initial, drawing: row.drawing, variant: row.variant, shared: true })
  rows.push(...trials.map((r) => ({ file: row.file, sha256: row.sha256, ...r })))
}
function summary(values) {
  const mean = (key) => values.reduce((t, v) => t + v[key], 0) / values.length
  const measures = ['flat', 'depth', 'multiFlat', 'multiDepth', 'lowerDepth']
  for (const v of values) for (const key of measures) assert.ok(v[key] >= 0 && v[key] <= 1)
  return {
    n: values.length,
    ...Object.fromEntries(measures.map((k) => [k, mean(k)])),
    beatsSingleDepth: values.filter((v) => v.multiDepth > v.depth).length,
    beatsMultiFlat: values.filter((v) => v.multiDepth > v.multiFlat).length,
  }
}
const results = { overall: summary(rows) }
for (const angle of new Set(rows.map((v) => v.angle)))
  results[angle + '°'] = summary(rows.filter((v) => v.angle === angle))
console.table(results)
const out = process.env.PGMAPS_TREE_PROBE_OUT ?? 'artifacts'
await mkdir(out, { recursive: true })
await writeFile(out + '/depth-bank.json', JSON.stringify({ results, rows }, null, 2) + '\n')
