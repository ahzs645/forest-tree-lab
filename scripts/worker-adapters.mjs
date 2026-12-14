// Lab-only Vite transforms. Fail on an upstream source change instead of
// silently returning to native generation while claiming a shared model.
import { resolve } from 'node:path'
const adapter = (name) => JSON.stringify(resolve('adapters/' + name + '.ts'))
export function replaceOnce(code, before, after) {
  if (code.split(before).length !== 2) throw Error('Worker source changed near ' + before.slice(0, 80))
  return code.replace(before, () => after)
}
function worldgen(code) {
  code = replaceOnce(
    code,
    'const [layer] = await createVegetationLayers({',
    `
  const {mesh,row,spray}=await loadShared()
  const labGeometry=worldGeometry(THREE,mesh,height,width)
  const [layer] = await createVegetationLayers({
    labGeometry,labSpray:{...spray,pixels:worldSpray(spray.pixels)},`,
  )
  code = replaceOnce(code, 'cache: treeCache(),', 'cache: null,')
  const start = code.indexOf('const coarseSeed =')
  const end = code.indexOf('const material = layer.lods[0].material', start)
  if (start === -1 || end < start) throw Error('Worldgen coarse mesh hook changed')
  // Keep identical geometry until the switch to the engine's baked atlas.
  code = code.slice(0, start) + 'const coarse=labGeometry.clone()\n  confirmShared(row.sha256)\n  ' + code.slice(end)
  return `import {loadShared,confirmShared} from ${adapter('worker')}
    import {worldGeometry,worldSpray} from ${adapter('worldgen')}
    ${code}`
}
function layers(code) {
  code = replaceOnce(code, 'createLeafMaterial(tree, o)', 'createLeafMaterial(tree, {...o,labSpray:options.labSpray})')
  return replaceOnce(
    code,
    '} else if (isRock) {',
    `} else if(options.labGeometry) {
    full=options.labGeometry
    simple=full.clone()
  } else if (isRock) {`,
  )
}
function materials(code) {
  if (!code.includes('import { coverageMips,')) throw Error('Use the Worldgen worker with needle coverage support')
  return replaceOnce(
    code,
    "const sample = texture(getLeafTexture(p.leafShape === 'none' ? 'broad' : p.leafShape), uv())",
    `
  const spray=options.labSpray
  const sheet=spray?new DataTexture(spray.pixels,spray.width,spray.height,RGBAFormat):
    getLeafTexture(p.leafShape === 'none' ? 'broad' : p.leafShape)
  if(spray){
    m.alphaTest=0.45
    sheet.minFilter=LinearMipmapLinearFilter
    sheet.magFilter=LinearFilter
    sheet.generateMipmaps=!spray.isolated
    if(spray.isolated){
      // 96 -> 48 -> 24 -> 12 -> 6 -> 3. Complete the odd last step
      // with one area-averaged pixel, without crossing into other species.
      const levels=coverageMips(sheet.image,spray.width,spray.height,m.alphaTest,3)
      const last=levels.at(-1).data
      const data=new Uint8Array(4)
      for(let c=0;c<4;c++){
        let sum=0
        for(let i=c;i<last.length;i+=4)sum+=last[i]
        data[c]=Math.round(sum*4/last.length)
      }
      sheet.mipmaps=[...levels,{width:1,height:1,data}]
    }
    sheet.needsUpdate=true
    m.addEventListener('dispose',()=>sheet.dispose())
  }
  const sample=texture(sheet,uv())`,
  )
}
function nanite(code) {
  // Build the cluster hierarchy on the renderer worker. No generated-model
  // cache is shared with the stock tree grower.
  code = replaceOnce(
    code,
    'const mask = (await leafImage(look.leaf)).mask;',
    'const mask = (await sharedLayer()).mask;',
  )
  code = replaceOnce(
    code,
    'const replies = await Promise.all(jobs.map(({ job }, id) => growType(job, id)));',
    `
  const {mesh,row}=await loadShared()
  const replies=await Promise.all(jobs.map(async ({job},id)=>{
    const {bark,leaves,radius}=naniteSource(mesh,job.height,job.ratio)
    const dag=await buildDag({id,bark:structuredClone(bark),leaves:structuredClone(leaves),leafMask:job.leafMask})
    return {...dag,src:{bark,leaves},radius,height:job.height,grown:job.ratio,squash:1,ms:dag.stats.ms}
  }))
  if(replies.length)confirmShared(row.sha256)`,
  )
  code = replaceOnce(
    code,
    'const leafTex = await arrayTexture(names.map(async (n) => tinted(await leafImage(lookOf(n).leaf), lookOf(n).leafTint)), TEX);',
    'const leafTex = await arrayTexture(names.map(()=>sharedLayer()), TEX);',
  )
  return `import {loadShared,confirmShared} from ${adapter('worker')}
    import {naniteSource,nanitePixels} from ${adapter('nanite')}
    import {buildDag} from '../../src/nanite-lib/dag/build.ts'
    import {coverageScales,maskOf} from '../../src/nanite-lib/alpha.ts'
    import {fillTransparent} from '../../src/texture-pixels.ts'
    let layerPromise
    async function makeLayer(){
      const {mesh,spray}=await loadShared()
      const px=nanitePixels(mesh,spray,TEX)
      const mask=maskOf(px,TEX)
      fillTransparent(px)
      return {px,mask,alphaScales:coverageScales(px,TEX,Math.log2(TEX)+1)}
    }
    function sharedLayer(){return layerPromise??=makeLayer()}
    ${code}`
}
export function adapterPlugin(engine) {
  const hooks =
    engine === 'worldgen'
      ? {
          '/example/pgmaps-trees.ts': worldgen,
          // Only the opt-in software preview changes offscreen resolution.
          // The atmosphere, sun, foliage and output canvas stay identical.
          '/example/pgmaps-environment.ts': (code) =>
            replaceOnce(
              replaceOnce(
                code,
                'sun.shadow.mapSize.set(4096, 4096)',
                `const smallLabPreview = new URLSearchParams(self.location.search).has('smallPreview')
                const shadowSize = smallLabPreview ? 512 : 4096
                sun.shadow.mapSize.set(shadowSize, shadowSize)`,
              ),
              'new THREE.CubeRenderTarget(512,',
              'new THREE.CubeRenderTarget(smallLabPreview ? 48 : 512,',
            ),
          '/packages/trees/src/layers.ts': layers,
          '/packages/trees/src/materials.ts': materials,
        }
      : {
          '/examples/pgmaps/trees.ts': nanite,
          '/examples/pgmaps-scene.ts': (code) =>
            code.replaceAll(
              /topology:'instanced (?:dimensional envelopes|branch crowns) \/ binned ez-tree'/g,
              "topology:'shared mesh / binned Nanite'",
            ),
        }
  const pending = new Set(Object.keys(hooks))
  return {
    name: 'forest-tree-lab-' + engine,
    enforce: 'pre',
    transform(code, id) {
      for (const [suffix, patch] of Object.entries(hooks))
        if (id.endsWith(suffix)) {
          pending.delete(suffix)
          return patch(code)
        }
    },
    buildEnd(error) {
      if (!error && pending.size) throw Error('Missing renderer hooks ' + [...pending].join(', '))
    },
  }
}
