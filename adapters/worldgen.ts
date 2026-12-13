import type * as THREE from 'three'
import { splitMesh } from './geometry'
import type { BankMesh } from '../src/bank'

// Retain the engine's own materials, wind and atlas baker. Group zero draws
// wood and group one draws the alpha-tested sprays.
export function worldGeometry(three: typeof THREE, mesh: BankMesh, height: number, width: number) {
  const { bark, leaves } = splitMesh(mesh, height, width)
  const geometry = new three.BufferGeometry()
  for (const [key, attr, size] of [
    ['pos', 'position', 3],
    ['nrm', 'normal', 3],
    ['uv', 'uv', 2],
  ] as const) {
    const buffer = new Float32Array(bark[key].length + leaves[key].length)
    buffer.set(bark[key])
    buffer.set(leaves[key], bark[key].length)
    geometry.setAttribute(attr, new three.BufferAttribute(buffer, size))
  }
  const offset = bark.pos.length / 3
  const index = new Uint32Array(bark.idx.length + leaves.idx.length)
  index.set(bark.idx)
  for (let i = 0; i < leaves.idx.length; i++) index[bark.idx.length + i] = offset + leaves.idx[i]
  geometry.setIndex(new three.BufferAttribute(index, 1))
  geometry.addGroup(0, bark.idx.length, 0)
  geometry.addGroup(bark.idx.length, leaves.idx.length, 1)
  const count = offset + leaves.pos.length / 3
  const colors = new Float32Array(count * 3),
    cards = new Float32Array(count).fill(-1)
  const linear = (color: number[]) => new three.Color().fromArray(color).convertSRGBToLinear().toArray()
  const barkColor = linear(mesh.palette.bark),
    leavesColor = linear(mesh.palette.foliage)
  for (let i = 0; i < count; i++) {
    colors.set(i < offset ? barkColor : leavesColor, 3 * i)
    if (i >= offset) cards[i] = (Math.floor((i - offset) / 4) * 0.61803398875) % 1
  }
  geometry.setAttribute('color', new three.BufferAttribute(colors, 3))
  geometry.setAttribute('cardRandom', new three.BufferAttribute(cards, 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

// The spray texel encodes a lightness factor. Match PGMaps' 0.66 + 0.5L
// response before passing it to the linear material, preserving coverage.
export function worldSpray(pixels: Uint8Array) {
  const data = pixels.slice()
  for (let p = 0; p < data.length; p += 4) {
    const gain = Math.min(1, 0.66 + (0.5 * pixels[p]) / 255)
    data[p] = data[p + 1] = data[p + 2] = Math.round(255 * Math.pow(gain, 2.2))
  }
  return data
}
