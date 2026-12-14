import { bcFloor, glslSwatch } from './forestLight'
// Native plot pass. The normal PGMaps tree shaders run unmodified into the
// same depth buffer as the ground. Store a material tag in the spare alpha
// channel so exposure never relies on colour or screen-space thresholds.
import { Matrix4, Vector3, type PerspectiveCamera } from 'three'
import { mulberry32, treeSunDirection } from './pgmaps/forest'
import type { ScenePackage } from './pgmaps/scenePackage'
import type { Settings } from './fixture'
import { cut, understoreyTargets } from './habitat'

const geometryVertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 tint;
uniform mat4 transform;
out vec3 world, colour;
void main(){
  world=position; colour=tint;
  gl_Position=transform*vec4(position,1.);
}`
const geometryFragment = `#version 300 es
precision highp float;
in vec3 world,colour;
uniform sampler2D forest;
uniform float daylight, age, moss;
out vec4 pixel;
float hash(vec2 p){
  vec3 v=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
  vec2 f=fract(p),i=floor(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  vec2 p=world.xy;
  vec2 mask=texture(forest,p/160.+.5).rg;
  float light=.29+.71*mask.r;
  vec3 base=colour;
  if(colour.x<0.){
    float gap=age<0.?0.:1.-mask.g/max(.01,mask.r);
    float cover=.46*noise(p*.17)+.29*noise(p*.63)+.17*noise(p*2.4)+.08*noise(p*8.);
    float humus=smoothstep(.28,.73,cover+.15*(1.-light));
    vec3 litter=${glslSwatch(bcFloor.litter)}*(.85+.44*cover);
    vec3 floorColour=mix(litter,${glslSwatch(bcFloor.moss)},humus*moss);
    vec3 opening=mix(${glslSwatch(bcFloor.cut)},vec3(.49,.515,.235),smoothstep(0.,14.,age));
    base=mix(floorColour,opening,gap);
    float margin=smoothstep(50.,70.,max(abs(p.x),abs(p.y)));
    base=mix(base,vec3(.365,.395,.254),.66*margin);
    float detail=1.-smoothstep(.065,.18,length(fwidth(p)));
    base*=.76+.44*cover+.11*detail*(hash(floor(p*14.))-.5);
  }
  pixel=vec4(base*daylight*light,.5);
}`
const composeVertex = `#version 300 es
out vec2 uv;
void main(){
  uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(2.*uv-1.,0.,1.);
}`
const composeFragment = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
uniform sampler2D frame, distanceMap;
uniform vec2 stops;
uniform float extinction;
uniform mat4 inverseProjection;
out vec4 pixel;
void main(){
  vec4 sampleColour=texture(frame,uv);
  vec3 horizon=vec3(.81,.868,.87);
  if(sampleColour.a<.25){
    pixel=vec4(mix(horizon,vec3(.41,.633,.805),smoothstep(.26,1.24,uv.y)),1.);
    return;
  }
  float ev=sampleColour.a>.75?stops.x:stops.y;
  vec3 lit=sampleColour.rgb*exp2(ev/2.2);
  float depth=texture(distanceMap,uv).r;
  vec4 view=inverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);
  float air=1.-exp(-extinction*length(view.xyz/view.w));
  pixel=vec4(mix(lit,horizon,air),1.);
}`

// Project a crown shadow along the sun vector. Texture red holds the
// remaining light, green/red distinguishes a harvest from intact ground.
function shadowSheet(scene: ScenePackage) {
  const map = document.createElement('canvas')
  map.width = map.height = 1024
  const ctx = map.getContext('2d')!
  ctx.translate(512, 512)
  ctx.scale(1024 / 160, 1024 / 160)
  ctx.fillStyle = '#fff'
  ctx.fillRect(-80, -80, 160, 160)
  for (const opening of scene.openings) {
    ctx.fillStyle = '#f00'
    ctx.beginPath()
    for (const ring of opening.rings) {
      ctx.moveTo(...ring[0])
      for (const point of ring.slice(1)) ctx.lineTo(...point)
      ctx.closePath()
    }
    ctx.fill('evenodd')
  }
  const [sx, sy, sz] = treeSunDirection(scene.environment!.sunPosition)
  const { fields, data } = scene.trees
  for (let i = 0; i < data.length; i += fields.length) {
    const x = data[i],
      y = data[i + 1],
      h = data[i + 4],
      radius = data[i + 5] / 2
    const dx = (-sx * h) / sz,
      dy = (sy * h) / sz
    const base = data[i + 7],
      mid = (base + 1) / 2
    const spread = radius + (Math.hypot(dx, dy) * (1 - base)) / 2
    ctx.fillStyle = 'rgba(0,0,0,.32)'
    ctx.beginPath()
    ctx.ellipse(x, y, radius * 0.65, radius * 0.65, 0, 0, 2 * Math.PI)
    ctx.fill()
    for (const [scale, alpha] of [
      [1.16, 0.23],
      [0.98, 0.42],
      [0.73, 0.36],
    ]) {
      ctx.fillStyle = 'rgba(0,0,0,' + alpha + ')'
      ctx.beginPath()
      ctx.ellipse(x + mid * dx, y + mid * dy, spread * scale, radius * scale, Math.atan2(dy, dx), 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.lineWidth = Math.max(0.08, h * 0.01)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + mid * dx, y + mid * dy)
    ctx.strokeStyle = 'rgba(0,0,0,.36)'
    ctx.stroke()
  }
  return map
}

function surfaces(scene: ScenePackage, s: Settings) {
  const values: number[] = []
  const point = (v: Vector3, c: Vector3) => values.push(v.x, v.y, v.z, c.x, c.y, c.z)
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ])
    values.push(x * 650, y * 650, 0, -1, 0, 0)
  const up = new Vector3(0, 0, 1)
  const [sx, sy, sz] = treeSunDirection(scene.environment!.sunPosition)
  const sunlight = new Vector3(sx, -sy, sz)
  const rng = mulberry32(9042)
  function wood(origin: Vector3, axis: Vector3, radius: number, taper: number, sides: number) {
    const end = origin.clone().add(axis)
    const u = new Vector3()
      .crossVectors(axis, Math.abs(axis.z) > 0.98 * axis.length() ? new Vector3(1, 0, 0) : up)
      .normalize()
    const v = new Vector3().crossVectors(axis, u).normalize()
    const rim = (i: number) =>
      u
        .clone()
        .multiplyScalar(Math.cos((i * 2 * Math.PI) / sides))
        .addScaledVector(v, Math.sin((i * 2 * Math.PI) / sides))
    const cap = new Vector3(0.74, 0.59, 0.39)
    for (let k = 0; k < sides; k++) {
      const a = rim(k),
        b = rim(k + 1)
      const bark = new Vector3(0.37, 0.28, 0.195).multiplyScalar(
        0.78 + 0.49 * Math.max(0, sunlight.dot(a)) + 0.14 * rng(),
      )
      const p = origin.clone().addScaledVector(a, radius),
        q = origin.clone().addScaledVector(b, radius)
      const r = end.clone().addScaledVector(a, radius * taper),
        t = end.clone().addScaledVector(b, radius * taper)
      for (const pt of [p, q, r, r, q, t]) point(pt, bark)
      for (const pt of [end, t, r, origin, p, q]) point(pt, cap)
    }
  }
  const table = scene.treated
  if (table)
    for (let i = 0; i < table.data.length; i += table.fields.length) {
      const [x, y, , code, len, diameter, bearing] = table.data.slice(i, i + table.fields.length)
      const kind = table.kinds[code],
        angle = (bearing * Math.PI) / 180
      const lying = kind === 'log' || kind === 'felled'
      const base = new Vector3(x, y, lying ? diameter / 2 : 0)
      const axis = lying ? new Vector3(Math.sin(angle) * len, Math.cos(angle) * len, 0) : up.clone().multiplyScalar(len)
      wood(base, axis, diameter / 2, kind === 'felled' ? 0.15 : kind === 'snag' ? 0.55 : 0.85, 8)
      if (kind === 'felled' || kind === 'snag') {
        for (let j = 0; j < 14; j++) {
          const f = 0.36 + j * 0.043,
            dir = (j % 2 ? -1 : 1) * (0.62 + rng() * 0.7) + angle
          const reach = (1 - f) * len * 0.21
          const branch = new Vector3(Math.sin(dir), Math.cos(dir), rng() * 0.6).multiplyScalar(reach)
          wood(base.clone().addScaledVector(axis, f), branch, diameter * 0.13, 0.14, 4)
        }
      }
    }
  // Small herb tufts are illustrative. The worker scene carries shared
  // shrub and juvenile forms independently of this native ground detail.
  if (s.understorey && s.plot) {
    const grass = mulberry32(8403)
    const density = understoreyTargets(s.plot).herbCoverPct / 100
    for (let i = 0; i < 6500; i++) {
      const x = grass() * 100 - 50,
        y = grass() * 100 - 50
      const open = s.harvest && cut(x, y)
      if (grass() > (open ? 0.42 + 0.02 * s.age : 4 * density)) continue
      const c = new Vector3(0.45 + grass() * 0.17, 0.51 + grass() * 0.15, 0.21)
      for (let j = 0; j < 6; j++) {
        const dx = grass() - 0.5,
          dy = grass() - 0.5
        point(new Vector3(x + dy * 0.2, y - dx * 0.2, 0), c)
        point(new Vector3(x - dy * 0.2, y + dx * 0.2, 0), c)
        point(new Vector3(x + dx, y + dy, 0.16 + 0.51 * grass()), c)
      }
    }
  }
  return new Float32Array(values)
}

export function landscapePass(gl: WebGL2RenderingContext) {
  function program(vertex: string, fragment: string) {
    const p = gl.createProgram()!
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader) ?? 'Landscape shader failed')
      gl.attachShader(p, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) ?? 'Landscape program failed')
    return p
  }
  const geom = program(geometryVertex, geometryFragment),
    compose = program(composeVertex, composeFragment)
  const fb = gl.createFramebuffer(),
    vao = gl.createVertexArray(),
    buffer = gl.createBuffer()
  function texture(filter: number) {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tex
  }
  gl.activeTexture(gl.TEXTURE0)
  const shadow = texture(gl.LINEAR)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  const attachment = (format: number, slot: number) => {
    const tex = texture(gl.NEAREST)
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, tex, 0)
    return tex
  }
  const colour = attachment(gl.RGBA8, gl.COLOR_ATTACHMENT0)
  const depth = attachment(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT)
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw Error('Landscape framebuffer unavailable')
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12)
  }
  gl.bindVertexArray(null)
  let cache = '',
    vertices = 0
  return {
    begin(scene: ScenePackage, s: Settings, camera: PerspectiveCamera) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.disable(gl.BLEND)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(true)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, shadow)
      const key = [
        s.plot,
        s.lidar,
        s.understorey,
        s.harvest,
        s.age,
        s.hour,
        s.adaptive,
        s.adaptive ? s.distance : 0,
        s.competition,
      ].join('/')
      if (cache !== key) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shadowSheet(scene))
        const mesh = surfaces(scene, s)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
        vertices = mesh.length / 6
        cache = key
      }
      gl.useProgram(geom)
      const transform = new Matrix4()
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(new Matrix4().makeTranslation(0, 0, 600))
      gl.uniformMatrix4fv(gl.getUniformLocation(geom, 'transform'), false, transform.elements)
      gl.uniform1i(gl.getUniformLocation(geom, 'forest'), 0)
      gl.uniform1f(
        gl.getUniformLocation(geom, 'daylight'),
        0.46 + 0.66 * treeSunDirection(scene.environment!.sunPosition)[2],
      )
      gl.uniform1f(gl.getUniformLocation(geom, 'moss'), s.understorey ? 1 : 0)
      gl.uniform1f(gl.getUniformLocation(geom, 'age'), s.harvest ? s.age : -1)
      gl.bindVertexArray(vao)
      gl.drawArrays(gl.TRIANGLES, 0, vertices)
      gl.bindVertexArray(null)
      return vertices / 3
    },
    finish(scene: ScenePackage, s: Settings, camera: PerspectiveCamera) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.disable(gl.DEPTH_TEST)
      gl.useProgram(compose)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, depth)
      gl.uniform1i(gl.getUniformLocation(compose, 'distanceMap'), 1)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, colour)
      gl.uniform1i(gl.getUniformLocation(compose, 'frame'), 0)
      gl.uniform2f(gl.getUniformLocation(compose, 'stops'), s.canopyEV, s.groundEV)
      const km = scene.environment!.visibilityKm
      gl.uniform1f(gl.getUniformLocation(compose, 'extinction'), km >= 1000 ? 0 : 3.912 / (1000 * km))
      gl.uniformMatrix4fv(
        gl.getUniformLocation(compose, 'inverseProjection'),
        false,
        camera.projectionMatrixInverse.elements,
      )
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      for (const tex of [shadow, colour, depth]) gl.deleteTexture(tex)
      gl.deleteFramebuffer(fb)
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
      gl.deleteProgram(geom)
      gl.deleteProgram(compose)
    },
  }
}
