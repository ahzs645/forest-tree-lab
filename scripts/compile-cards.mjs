import { encode } from 'fast-png'
import { bakeTreeView } from '../src/pgmaps/impostorBake.ts'
import { restoreMesh } from '../src/assets.ts'
import { sha256 } from './smart-models.mjs'

// One 16-view bake also supplies the eight-view control (every other bearing).
// Store the cells consecutively to keep both paths byte-identical.
export function compileCards(drawing, source) {
  const mesh = restoreMesh(source)
  const width = 58,
    height = 192,
    views = 16
  const frames = Array.from({ length: views }, (_, i) =>
    bakeTreeView(mesh, drawing, (i * 2 * Math.PI) / views, width, height),
  )
  const data = Buffer.concat(frames.flatMap((f) => [Buffer.from(f.colour), Buffer.from(f.surface)]))
  const sha = sha256(data)
  return {
    data,
    metadata: { version: 1, width, height, views, sourceSha256: source.row.sha256, sha256: sha, file: sha + '.cards' },
  }
}

export function agreement(reference, candidate) {
  const { width, height, views } = reference.metadata
  const frame = width * height * 4
  const scores = []
  for (let v = 0; v < views; v++) {
    let a = 0,
      b = 0,
      both = 0
    for (let i = 2 * frame * v + 3; i < 2 * frame * v + frame; i += 4) {
      const x = reference.data[i] >= 115,
        y = candidate.data[i] >= 115
      a += Number(x)
      b += Number(y)
      both += Number(x && y)
    }
    if (!a || !b) throw Error('Empty view in candidate comparison')
    scores.push({ overlap: both / (a + b - both), areaError: Math.abs(b / a - 1) })
  }
  return {
    mean: scores.reduce((s, e) => s + e.overlap, 0) / views,
    minimum: Math.min(...scores.map((s) => s.overlap)),
    maxAreaError: Math.max(...scores.map((s) => s.areaError)),
  }
}

// Keep the three sources aligned by bearing on one lossless contact sheet.
export function previewCards(control, reference, selected) {
  const { width, height, views } = reference.metadata
  const stride = width * 4
  const data = new Uint8Array(stride * views * height * 3)
  for (const [row, source] of [control, reference, selected].entries()) {
    for (let v = 0; v < views; v++) {
      for (let y = 0; y < height; y++) {
        const from = (2 * v * height + y) * stride
        data.set(source.data.subarray(from, from + stride), ((row * height + y) * views + v) * stride)
      }
    }
  }
  return encode({ width: width * views, height: height * 3, channels: 4, data })
}
