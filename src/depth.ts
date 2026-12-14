import { bakeTreeView } from './pgmaps/impostorBake'
import { CONE_BASE_DIAMETER } from './pgmaps/forest'
import { specimen } from './assets'
import type { Settings } from './fixture'

// Tilt the mesh around its centre for an orthographic reference. The camera
// sits on +x. The baked depth stores the nearest surface in tree heights.
export function depthTrial(s: Settings) {
  const asset = specimen(s.drawing, s.variant, s.branchlets, s.shared)
  const { mesh, drawing } = asset,
    scale = asset.crownRatio / CONE_BASE_DIAMETER
  const w = 58,
    h = 192
  function capture(angle: number) {
    if (!angle) return { angle, view: bakeTreeView(mesh, drawing, 0, w, h), range: 1 }
    // The side bake encodes ±0.25 tree heights. Tilted crowns need more
    // range. Scale only the orthographic depth axis and undo it on read.
    const range = 2.4
    const sin = Math.sin((angle * Math.PI) / 180),
      cos = Math.cos((angle * Math.PI) / 180)
    const pos = mesh.attributes.positions.value.slice()
    for (let i = 0; i < pos.length; i += 3) {
      const depth = pos[i] * scale,
        z = pos[i + 2] - 0.5
      pos[i] = (depth * cos + z * sin) / (scale * range)
      pos[i + 2] = 0.5 + z * cos - depth * sin
    }
    const tilted = {
      ...mesh,
      attributes: { ...mesh.attributes, positions: { ...mesh.attributes.positions, value: pos } },
    }
    return { angle, view: bakeTreeView(tilted, drawing, 0, w, h), range }
  }
  const cards = [0, 25, 55].map(capture)
  return [15, 30, 45, 60, 75].map((angle) => {
    const ref = capture(angle).view
    const closest = cards.reduce((a, b) => (Math.abs(angle - a.angle) <= Math.abs(angle - b.angle) ? a : b))
    // Looking down further reveals hidden surfaces. Reconstructing from
    // above also stretches the sparse vertical samples of a foreshortened card.
    const lower = cards.filter((c) => c.angle <= angle).at(-1)!
    function overlap(source: ReturnType<typeof capture>, useDepth: boolean) {
      const side = source.view
      const delta = ((angle - source.angle) * Math.PI) / 180
      const cos = Math.cos(delta),
        sin = Math.sin(delta)
      const mask = new Uint8Array(w * h)
      for (let i = 0; i < mask.length; i++) {
        if (side.colour[4 * i + 3] < 0.45 * 255) continue
        const d = useDepth ? ((side.surface[4 * i + 3] / 255 - 0.5) * source.range) / 2 : 0
        const y = Math.floor(h / 2 + (Math.floor(i / w) + 0.5 - h / 2) * cos + d * h * sin)
        if (y >= 0 && y < h) mask[y * w + (i % w)] = 1
      }
      let shared = 0,
        union = 0
      for (let i = 0; i < mask.length; i++) {
        const a = ref.colour[i * 4 + 3] >= 0.45 * 255
        if (a || mask[i]) union++
        if (a && mask[i]) shared++
      }
      return shared / union
    }
    return {
      angle,
      flat: overlap(cards[0], false),
      depth: overlap(cards[0], true),
      sourceAngle: closest.angle,
      multiFlat: overlap(closest, false),
      multiDepth: overlap(closest, true),
      lowerAngle: lower.angle,
      lowerDepth: overlap(lower, true),
    }
  })
}
