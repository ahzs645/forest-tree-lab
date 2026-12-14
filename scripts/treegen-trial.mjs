// Offline, optional trial. Keep both the release files and the stock workers untouched.
import { mkdir, readFile, writeFile, cp, mkdtemp, rename, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { Vector3, Quaternion, Box3 } from 'three'
import { compileCards, agreement, previewCards } from './compile-cards.mjs'
import { revision, trialSpecies, foliage, hasTrial } from '../src/treegen.ts'
import { sprayCellUv, sprayKind } from '../src/pgmaps/treeSprays.ts'
import { validateMesh } from '../src/bank.ts'
import { sha256, read } from './smart-models.mjs'
import { replaceOnce } from './worker-adapters.mjs'

const root = resolve(process.env.TREEGEN_DIR ?? '.cache/ProcThreeTree')
const check = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const catalogue = read('public/treegen/catalog.json')
if (
  catalogue.revision !== revision ||
  check('rev-parse', 'HEAD') !== revision ||
  check('status', '--porcelain', '--untracked-files=no')
)
  throw Error('Compile the pinned, clean TreeGen checkout first')
const { createForestModel, getLeafTransforms } = await import(pathToFileURL(join(root, 'src/index.js')))
const manifest = read('public/engines/smartimposter/engine-manifest.json')
const bank = read('public/shared/bank/index.json')
const bytes = await readFile('artifacts/smartimposter-models.json')
if (sha256(bytes) !== manifest.modelHash || bank.smartModelHash !== manifest.modelHash)
  throw Error('Run connect against the stock workers first')
const pack = JSON.parse(bytes)
const composition = manifest.source.composition
const source = resolve(
  process.argv[2] ?? '../PGMaps',
  'vendor/smartimposter-webgpu/target/composed',
  composition.inputsSha256,
)
const { bakePack } = await import(pathToFileURL(join(source, 'pgmaps/bake.mjs')))

// Replace TreeGen's material-specific blade geometry with the shared PGMaps
// cutout sheet. A second, crossed conifer spray keeps the crown visible edge-on.
// The PGMaps sheet includes a transparent margin around each needle tuft.
function convert(tree, drawing, palette) {
  const positions = [],
    normals = [],
    indices = [],
    bark = [],
    uvs = []
  const bounds = new Box3()
  const point = new Vector3(),
    normal = new Vector3()
  function vertex(p, n, isBark, u = -1, v = -1) {
    bounds.expandByPoint(p)
    positions.push(p.x, -p.z, p.y)
    normals.push(n.x, -n.z, n.y)
    bark.push(Number(isBark))
    uvs.push(u, v)
  }
  const wood = tree.children.find((c) => c.name === 'bark').geometry
  for (let i = 0; i < wood.attributes.position.count; i++)
    vertex(
      point.fromBufferAttribute(wood.attributes.position, i),
      normal.fromBufferAttribute(wood.attributes.normal, i),
      true,
    )
  for (const i of wood.index.array) indices.push(i)
  const [u0, v0, u1, v1] = sprayCellUv(sprayKind(drawing))
  const orientation = new Quaternion(),
    base = new Vector3()
  const leaves = getLeafTransforms(tree)
  if (!leaves.length) throw Error('Missing attachment frames for ' + drawing)
  for (const frame of leaves) {
    const [width, length] = frame.size
    orientation.fromArray(frame.quaternion)
    base.fromArray(frame.position)
    for (const crossed of drawing !== 'shrub' ? [false, true] : [false]) {
      const i = bark.length
      normal.set(crossed ? -1 : 0, 0, crossed ? 0 : 1).applyQuaternion(orientation)
      for (const [x, y] of [
        [-0.5, 0],
        [0.5, 0],
        [0.5, 1],
        [-0.5, 1],
      ]) {
        const span = x * width * (drawing !== 'shrub' ? 1.5 : 1)
        point
          .set(crossed ? 0 : span, y * length * (drawing !== 'shrub' ? 1.25 : 1), crossed ? span : 0)
          .applyQuaternion(orientation)
          .add(base)
        vertex(point, normal, false, y ? u1 : u0, x > 0 ? v1 : v0)
      }
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
    }
  }
  const size = bounds.getSize(new Vector3()),
    width = Math.max(size.x, size.z)
  for (let i = 0; i < positions.length; i++) {
    const vertical = i % 3 === 2
    const scale = vertical ? size.y : width
    positions[i] = (positions[i] - (vertical ? bounds.min.y : 0)) / scale
    normals[i] *= scale
  }
  return { mesh: { positions, normals, bark, uvs, indices, palette }, attachments: leaves.length }
}

const stage = await mkdtemp(resolve('.cache/trial-'))
try {
  const directory = join(stage, 'bank')
  await mkdir(directory)
  const spray = await readFile('public/shared/bank/spray.rgba')
  if (sha256(spray) !== bank.spray.sha256 || !spray.equals(Buffer.from(pack.spray.data)))
    throw Error('Spray sheet mismatch')
  await writeFile(join(directory, 'spray.rgba'), spray)
  const models = []
  const policy = read('scripts/treegen-profile.json')
  for (const row of bank.models.filter((m) => hasTrial(m.drawing, m.variant))) {
    const { drawing, variant } = row
    const species = trialSpecies[drawing]
    const slot = pack.models.find((m) => m.id === row.smartId)
    const item = catalogue.catalog.find((a) => a.name === species)
    const match = drawing === 'shrub' ? 'illustrative' : drawing === 'spruce' ? 'parent' : 'species'
    const link = catalogue.native.find((d) => d.drawing === drawing)?.references.find((r) => r.name === species)
    if (
      !slot ||
      !item ||
      (match !== 'illustrative' && link?.match !== match) ||
      (match === 'species' && row.botanicalName !== item.botanicalName)
    )
      throw Error('Check identity ' + drawing)
    const control = await readFile(join('public/shared/bank', row.file))
    if (sha256(control) !== row.sha256) throw Error('Control mesh mismatch')
    const recipe = { species, seed: policy.seeds[variant], ...foliage(species, 0) }
    function build(detail) {
      const options = { detail, resolution: 128, meshlets: false }
      const tree = createForestModel(recipe, options)
      try {
        const { mesh, attachments } = convert(tree, drawing, row.palette)
        const data = JSON.stringify(mesh)
        const model = {
          ...row,
          triangles: mesh.indices.length / 3,
          sha256: sha256(data),
          bytes: Buffer.byteLength(data),
          reference: {
            revision,
            key: item.key,
            botanicalName: item.botanicalName,
            match,
            recipe,
            options,
            attachments,
            material: 'PGMaps spray and palette',
            controlSha256: row.sha256,
            spraySha256: bank.spray.sha256,
          },
        }
        validateMesh(model, mesh)
        return { data, model, mesh, cards: compileCards(drawing, { mesh, row: model }) }
      } finally {
        tree.dispose()
      }
    }
    const original = build(policy.referenceDetail)
    const history = []
    let selected = original
    for (const detail of policy.candidateDetails) {
      if (match === 'illustrative') break
      const candidate = build(detail)
      const score = agreement(original.cards, candidate.cards)
      history.push({ detail, triangles: candidate.model.triangles, ...score })
      if (
        candidate.model.triangles < selected.model.triangles &&
        score.minimum >= policy.minOverlap &&
        score.mean >= policy.meanOverlap &&
        score.maxAreaError <= policy.maxAreaError
      ) {
        selected = candidate
        break
      }
    }
    const { data, model, mesh, cards } = selected
    const parent = original.model
    model.reference.source = {
      file: parent.sha256 + '.json',
      sha256: parent.sha256,
      triangles: parent.triangles,
      options: parent.reference.options,
      attachments: parent.reference.attachments,
    }
    model.reference.candidates = history
    model.cards = cards.metadata
    const controlCards = compileCards(drawing, { row, mesh: JSON.parse(control) })
    const comparison = previewCards(controlCards, original.cards, cards)
    model.reference.preview = { file: drawing + '-' + variant + '.png', sha256: sha256(comparison) }
    await writeFile(join(directory, model.reference.preview.file), comparison)
    await writeFile(join(directory, model.reference.source.file), original.data)
    await writeFile(join(directory, cards.metadata.file), cards.data)
    await writeFile(join(directory, model.file), data)
    Object.assign(slot, mesh)
    models.push(model)
    console.log(row.file, parent.triangles, '->', model.triangles, history.map((h) => h.mean.toFixed(2)).join('/'))
  }
  const hash = sha256(JSON.stringify(pack))
  await writeFile(
    join(directory, 'index.json'),
    JSON.stringify({ ...bank, models, policy, smartModelHash: hash }, null, 2),
  )
  // Worldgen and Nanite read ../bank at runtime. The SmartImposter worker
  // needs a newly baked atlas and a matching digest-to-slot lookup.
  for (const id of ['nanite', 'worldgen']) await cp('public/shared/' + id, join(stage, id), { recursive: true })
  const smart = join(stage, 'smartimposter')
  await mkdir(smart)
  const entry = await readFile('public/shared/smartimposter/pgmaps-engine.js', 'utf8')
  await writeFile(
    join(smart, 'pgmaps-engine.js'),
    replaceOnce(entry, "new URL('../../engines/smartimposter/assets/'", "new URL('assets/'"),
  )
  const scene = await readFile('public/shared/smartimposter/scene.mjs', 'utf8')
  const pairs = (rows) => JSON.stringify(rows.filter((r) => r.smartId).map((r) => [r.sha256, r.smartId]))
  await writeFile(join(smart, 'scene.mjs'), replaceOnce(scene, pairs(bank.models), pairs(models)))
  await bakePack(pack, join(smart, 'assets'), hash.slice(0, 12))
  await rm('public/trial', { recursive: true, force: true })
  await rename(stage, 'public/trial')
  console.log('Trial atlas', hash)
} finally {
  await rm(stage, { recursive: true, force: true })
}
