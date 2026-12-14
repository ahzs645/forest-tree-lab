// forest-light-v1. The renderer converts these sRGB swatches to its working space.
// Match PGMaps' BC floor while keeping each renderer's terrain masks and shadows.
export const bcFloor = { litter: 0x67523a, moss: 0x49582e, cut: 0x835f3d } as const

export function glslSwatch(rgb: number) {
  return 'vec3(' + [16, 8, 0].map((n) => (((rgb >> n) & 255) / 255).toFixed(6)).join(',') + ')'
}
