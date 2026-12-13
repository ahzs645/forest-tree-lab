import type { BankMesh } from '../src/bank'
import { splitMesh } from './geometry'

// Match the array texture's square extent without changing the sheet UVs.
export function nanitePixels(
  mesh: BankMesh,
  spray: { pixels: Uint8Array; width: number; height: number },
  size: number,
) {
  const px = new Uint8ClampedArray(size * size * 4)
  const { pixels, width, height } = spray
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const p = 4 * (y * size + x)
      const s = 4 * (Math.floor((y * height) / size) * width + Math.floor((x * width) / size))
      for (let c = 0; c < 3; c++) px[p + c] = 255 * mesh.palette.foliage[c] * (0.66 + (0.5 * pixels[s + c]) / 255)
      px[p + 3] = pixels[s + 3]
    }
  return px
}
export function naniteSource(mesh: BankMesh, height: number, ratio: number) {
  const { bark, leaves, radius } = splitMesh(mesh, height, height * ratio)
  const { pos, nrm, uv } = leaves
  return { bark, leaves: { pos, nrm, uv, vpl: 4 }, radius }
}
