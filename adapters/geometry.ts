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
