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
export async function loadModel(base: URL, drawing: string, variant: number): Promise<BankModel> {
  const res = await fetch(new URL('index.json', base))
  if (!res.ok) throw Error('Missing shared asset bank')
  const index = await res.json()
  const row: BankRow = index.models.find((r: BankRow) => r.drawing === drawing && r.variant === variant)
  if (index.version !== 1 || !row || !/^[a-zA-Z]+$/.test(drawing) || row.file !== drawing + '-' + variant + '.json')
    throw Error('Unknown bank drawing or variant')
  const bytes = await checkedBytes(new URL(row.file, base), row.sha256)
  const mesh: BankMesh = JSON.parse(new TextDecoder().decode(bytes))
  validateMesh(row, mesh)
  return { row, mesh, spray: index.spray }
}
