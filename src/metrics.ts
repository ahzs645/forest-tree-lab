export type Rect = { x: number; y: number; w: number; h: number }
export const full = { x: 0, y: 0, w: 1, h: 1 }
export function compare(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, rect = full) {
  if (!a.length || a.length !== b.length || !(width > 0) || a.length % (4 * width)) throw Error('Mismatched samples')
  const height = a.length / (4 * width)
  if (!(rect.x >= 0 && rect.y >= 0 && rect.w > 0 && rect.h > 0)) throw Error('Empty patch')
  // The darker quartile reduces the contribution of bright gaps between crowns.
  const histA = new Uint32Array(256),
    histB = new Uint32Array(256)
  const luma = (p: Uint8ClampedArray, i: number) => p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722
  let r = 0,
    c = 0,
    n = 0,
    err = 0,
    both = 0,
    either = 0,
    ref = 0,
    card = 0
  const tree = (p: Uint8ClampedArray, i: number) =>
    Math.abs(p[i] - 217) + Math.abs(p[i + 1] - 227) + Math.abs(p[i + 2] - 219) > 10
  for (let y = Math.floor(rect.y * height); y < Math.min(height, (rect.y + rect.h) * height); y++)
    for (let x = Math.floor(rect.x * width); x < Math.min(width, (rect.x + rect.w) * width); x++) {
      const i = 4 * (y * width + x),
        u = luma(a, i),
        v = luma(b, i)
      histA[Math.round(u)]++
      histB[Math.round(v)]++
      r += u
      c += v
      err += Math.abs(u - v)
      n++
      const left = tree(a, i),
        right = tree(b, i)
      if (left) ref++
      if (right) card++
      if (left && right) both++
      if (left || right) either++
    }
  if (!n) throw Error('Empty patch')
  function quartile(hist: Uint32Array) {
    let count = 0
    return hist.findIndex((x) => {
      count += x
      return count >= n / 4
    })
  }
  const darkReference = quartile(histA),
    darkCandidate = quartile(histB)
  return {
    darkReference,
    darkCandidate,
    darkStops: darkReference && darkCandidate ? 2.2 * Math.log2(darkReference / darkCandidate) : null,
    reference: r / n,
    candidate: c / n,
    mae: err / n,
    overlap: either ? both / either : null,
    areaError: ref ? Math.abs(card / ref - 1) : null,
    // Display-referred approximation, to check again after tone mapping.
    stops: r && c ? Math.log2(r / c) * 2.2 : null,
  }
}
