// Renderer-neutral reader for the v1 native bank. Each comparison requests one
// drawing and variant. The same digest follows it through the worker protocol.
export interface BankRow {
  drawing: string
  species: string
  variant: number
  file: string
  sha256: string
  triangles: number
  smartId?: string
  cards?: {
    version: number
    width: number
    height: number
    views: number
    file: string
    sha256: string
    sourceSha256: string
  }
  reference?: {
    key: string
    revision: string
    recipe: { species: string }
    source: { triangles: number; sha256: string; file: string }
    attachments: number
    match: string
    material: string
    spraySha256: string
  }
}
export interface BankMesh {
  positions: number[]
  normals: number[]
  indices: number[]
  uvs: number[]
  bark: number[]
  palette: { foliage: number[]; bark: number[] }
}
export interface BankModel {
  row: BankRow
  mesh: BankMesh
  cards?: Uint8ClampedArray
  spray: { width: number; height: number; sha256: string }
}
export function validateMesh(row: BankRow, mesh: BankMesh) {
  const count = mesh.positions.length / 3
  if (
    !Number.isInteger(count) ||
    !count ||
    count > 65536 ||
    mesh.normals.length !== 3 * count ||
    mesh.uvs.length !== 2 * count ||
    mesh.bark.length !== count ||
    !row.triangles ||
    mesh.indices.length !== 3 * row.triangles ||
    mesh.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count) ||
    [mesh.positions, mesh.normals, mesh.uvs, mesh.bark].some((values) => !values.every(Number.isFinite))
  )
    throw Error('Invalid shared geometry for ' + row.file)
}
export async function checkedBytes(url: URL, hash: string) {
  const res = await fetch(url)
  if (!res.ok) throw Error('Missing shared asset ' + url.pathname)
  const bytes = await res.arrayBuffer()
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  if (hash !== digest) throw Error('Shared asset checksum mismatch for ' + url.pathname)
  return bytes
}
export async function loadModel(base: URL, drawing: string, variant: number, withCards = false): Promise<BankModel> {
  const res = await fetch(new URL('index.json', base))
  if (!res.ok) throw Error('Missing shared asset bank')
  const index = await res.json()
  const row: BankRow = index.models.find((r: BankRow) => r.drawing === drawing && r.variant === variant)
  if (index.version !== 1 || !row || !/^[a-zA-Z]+$/.test(drawing) || row.file !== drawing + '-' + variant + '.json')
    throw Error('Unknown bank drawing or variant')
  const bytes = await checkedBytes(new URL(row.file, base), row.sha256)
  const mesh: BankMesh = JSON.parse(new TextDecoder().decode(bytes))
  validateMesh(row, mesh)
  const model: BankModel = { row, mesh, spray: index.spray }
  if (withCards) {
    const c = row.cards
    if (
      !c ||
      c.version !== 1 ||
      c.width !== 58 ||
      c.height !== 192 ||
      c.views !== 16 ||
      c.file !== c.sha256 + '.cards' ||
      !/^[a-f0-9]{64}$/.test(c.sha256) ||
      c.sourceSha256 !== row.sha256 ||
      row.reference?.spraySha256 !== index.spray.sha256
    )
      throw Error('Stale or missing trial cards')
    const data = await checkedBytes(new URL(c.file, base), c.sha256)
    if (data.byteLength !== c.width * c.height * c.views * 8) throw Error('Incomplete trial cards')
    model.cards = new Uint8ClampedArray(data)
  }
  return model
}

// Frame order on disk is [colour, normal/depth] per bearing. Eight views
// select every second bearing of the same 16-view bake.
export function compiledFrame(model: BankModel, views: number, i: number) {
  const c = model.row.cards,
    bytes = model.cards
  if (!c || !bytes || ![8, 16].includes(views) || !Number.isInteger(i) || i < 0 || i >= views)
    throw Error('Missing compiled frame')
  const size = c.width * c.height * 4
  const offset = 2 * size * i * (c.views / views)
  return { colour: bytes.subarray(offset, offset + size), surface: bytes.subarray(offset + size, offset + 2 * size) }
}
