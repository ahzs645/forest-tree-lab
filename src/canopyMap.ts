import canopy from './canopy.json'
import { canopyAt, rings } from './habitat'
import type { Plot } from './stands'

// Display the actual north-up sample, independent of camera and density.
export function showSample(canvas: HTMLCanvasElement, plot: Plot, harvest: boolean, output: HTMLElement) {
  const ctx = canvas.getContext('2d')!
  const source = canopy[plot]
  const caption = 'North up · 100 × 100 m · July 2024'
  output.textContent = plot === 'tabor' ? caption : 'North up · 100 × 100 m · May 2025'
  ctx.setTransform(canvas.width / 100, 0, 0, -canvas.height / 100, canvas.width / 2, canvas.height / 2)
  for (let j = 0; j < 100; j++)
    for (let i = 0; i < 100; i++) {
      const h = source.cells[Math.floor(j / 5) * 20 + Math.floor(i / 5)]?.[0]
      const t = Math.min(1, (h ?? 0) / 320)
      ctx.fillStyle =
        source.mask[j][i] === '.'
          ? '#ffe199'
          : source.mask[j][i] === '?' || h == null
            ? '#999'
            : 'rgb(' +
              Math.round(212 - 203 * t) +
              ',' +
              Math.round(228 - 155 * t) +
              ',' +
              Math.round(147 - 82 * t) +
              ')'
      ctx.fillRect(i - 50, j - 50, 1, 1)
    }
  // Shared VRI boundary between features 15934143 and 15935138,
  // clipped to the Purden hectare and offset from the EPSG:3153 centre.
  if (plot === 'purden') {
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(-50, -10.9)
    ctx.lineTo(-4.39, 7.52)
    ctx.lineTo(16.12, 11.8)
    ctx.lineTo(50, 35.89)
    ctx.strokeStyle = '#103937'
    ctx.lineWidth = 1.1
    ctx.stroke()
    ctx.strokeStyle = '#85fffa'
    ctx.lineWidth = 0.65
    ctx.setLineDash([2, 1])
    ctx.stroke()
    ctx.restore()
  }
  if (harvest) {
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 0.85
    ctx.beginPath()
    for (const ring of rings) {
      ctx.moveTo(...ring[0])
      for (const p of ring.slice(1)) ctx.lineTo(...p)
      ctx.closePath()
    }
    ctx.stroke()
  }
  const text = output.textContent
  canvas.onpointerleave = () => {
    output.textContent = text
  }
  canvas.onpointermove = (event) => {
    const box = canvas.getBoundingClientRect()
    const x = ((event.clientX - box.left) * 100) / box.width - 50
    const y = 50 - ((event.clientY - box.top) * 100) / box.height
    const p = canopyAt(plot, x, y)
    output.textContent = !p
      ? 'No measurement'
      : (p.gap ? 'Gap' : 'Canopy') +
        ' · ' +
        (p.height == null ? 'Unknown local height' : p.height.toFixed(1) + ' m local P90')
  }
}
