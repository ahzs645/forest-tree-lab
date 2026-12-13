// GLTFExporter encodes images asynchronously. Equal seeds can complete the
// PNG jobs in a different order. Canonicalize only the trailing image views
// emitted by TreeGen, leaving mesh data and each encoded texture intact.
export function orderedGlb(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length)
    throw Error('Invalid binary glTF')
  const end = 20 + bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.toString('utf8', 20, end))
  if (!doc.meshes.length) throw Error('No mesh')
  const images = doc.images ?? []
  const start = doc.bufferViews.length - images.length
  if (images.every((img, i) => img.bufferView === start + i)) return bytes
  if (
    new Set(images.map((img) => img.bufferView)).size !== images.length ||
    images.some((img) => !(img.bufferView >= start && img.bufferView < doc.bufferViews.length)) ||
    doc.accessors.some((a) => a.bufferView >= start)
  )
    throw Error('Unexpected TreeGen image layout')
  const views = images.map((img) => doc.bufferViews[img.bufferView])
  const binary = bytes.subarray(end + 8)
  let offset = doc.bufferViews[start].byteOffset
  const chunks = [binary.subarray(0, offset)]
  views.forEach((view, i) => {
    const data = binary.subarray(view.byteOffset, view.byteOffset + view.byteLength)
    const padding = (4 - (data.length % 4)) % 4
    chunks.push(data, Buffer.alloc(padding))
    doc.bufferViews[start + i] = { ...view, byteOffset: offset }
    images[i].bufferView = start + i
    offset += data.length + padding
  })
  if (offset !== binary.length) throw Error('Unexpected TreeGen image alignment')
  const json = Buffer.from(JSON.stringify(doc))
  const header = Buffer.from(bytes.subarray(0, 20))
  const length = Math.ceil(json.length / 4) * 4
  header.writeUInt32LE(length, 12)
  header.writeUInt32LE(28 + length + offset, 8)
  return Buffer.concat([header, json, Buffer.alloc(length - json.length, 32), bytes.subarray(end, end + 8), ...chunks])
}
