import type { BankMesh } from '../src/bank'

// PGMaps Z-up to Three Y-up is a rotation. Preserve winding. Undo the
// nonuniform crown scaling for normals, then normalize each direction.
export function splitMesh(mesh: BankMesh, height: number, width: number) {
  if (!(height > 0 && width > 0)) throw Error('Invalid tree dimensions')
  const verts = (leaves: boolean) => {
    const pos: number[] = [],
      nrm: number[] = [],
      uv: number[] = [],
      idx: number[] = []
    const remap = new Map<number, number>()
    for (const i of mesh.indices) {
      const u = mesh.uvs[i * 2],
        v = mesh.uvs[i * 2 + 1]
      if (u >= 0 !== leaves) continue
      let n = remap.get(i)
      if (n === undefined) {
        n = pos.length / 3
        remap.set(i, n)
        const p = 3 * i
        const x = mesh.positions[p] * width,
          y = mesh.positions[p + 2] * height,
          z = -mesh.positions[p + 1] * width
        pos.push(x, y, z)
        const nx = mesh.normals[p] / width,
          ny = mesh.normals[p + 2] / height,
          nz = -mesh.normals[p + 1] / width
        const length = Math.hypot(nx, ny, nz) || 1
        nrm.push(nx / length, ny / length, nz / length)
        if (leaves) uv.push(u, v)
        else uv.push(Math.atan2(z, x) / (Math.PI * 2) + 0.5, y * 0.5)
      }
      idx.push(n)
    }
    if (leaves && (idx.length % 6 || idx.some((i, k) => i !== Math.floor(k / 6) * 4 + [0, 1, 2, 0, 2, 3][k % 6])))
      throw Error('Shared leaf geometry must consist of indexed quads')
    return {
      pos: Float32Array.from(pos),
      nrm: Float32Array.from(nrm),
      uv: Float32Array.from(uv),
      idx: Uint32Array.from(idx),
    }
  }
  const bark = verts(false),
    leaves = verts(true)
  let radius = 0
  for (const { pos } of [bark, leaves])
    for (let i = 0; i < pos.length; i += 3)
      radius = Math.max(radius, Math.hypot(pos[i], pos[i + 1] - height / 2, pos[i + 2]))
  return { bark, leaves, radius }
}

// All the foliage in a generated trial model uses one spray. Isolate that
// cell before a renderer computes coverage or resamples its texture array.
export function isolateSpray(
  mesh: BankMesh,
  sheet: { width: number; height: number; pixels: Uint8Array },
  cell: number,
) {
  const { width, height, pixels } = sheet
  if (width % cell || height % cell || pixels.length !== 4 * width * height) throw Error('Invalid foliage sheet')
  const uvs = mesh.uvs.slice()
  let x = -1,
    y = -1
  for (let i = 0; i < uvs.length; i += 2) {
    if (uvs[i] < 0) continue
    const u = uvs[i] * width,
      v = uvs[i + 1] * height
    if (x < 0) {
      x = Math.floor(u / cell) * cell
      y = Math.floor(v / cell) * cell
    }
    if (x < 0 || y < 0 || x + cell > width || y + cell > height || u < x || u >= x + cell || v < y || v >= y + cell)
      throw Error('Expected a single spray cell')
    uvs[i] = (u - x) / cell
    uvs[i + 1] = (v - y) / cell
  }
  if (x < 0) throw Error('No foliage in trial mesh')
  const data = new Uint8Array(4 * cell * cell)
  for (let j = 0; j < cell; j++) {
    const start = 4 * ((y + j) * width + x)
    data.set(pixels.subarray(start, start + 4 * cell), j * 4 * cell)
  }
  return { mesh: { ...mesh, uvs }, spray: { width: cell, height: cell, pixels: data, isolated: true } }
}
