/**
 * Example: drauu over a map driven by its own camera.
 *
 * The camera is the source of truth (inertia, smooth zoom, its own pan tool,
 * its own zoom range). drauu only mirrors it via `setViewport`, with its own
 * gestures turned off.
 */
import { createDrauu } from 'drauu-extended'
import 'virtual:windi.css'
import './style.css'

const stage = document.getElementById('stage')!
const canvas = document.getElementById('map') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!

// ---------- a tiny camera, like one in a game / map engine ----------

const MIN_ZOOM = 0.0005
const MAX_ZOOM = 4
const camera = { x: 0, y: 0, zoom: 1, targetZoom: 1, vx: 0, vy: 0 }
let zoomAnchor: { x: number, y: number, wx: number, wy: number } | null = null
let pan: { id: number, x: number, y: number, t: number } | null = null
let tool: 'draw' | 'pan' = 'draw'

function local(e: { clientX: number, clientY: number }) {
  const r = stage.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

stage.addEventListener('wheel', (e) => {
  e.preventDefault()
  const p = local(e)
  camera.targetZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.targetZoom * Math.exp(-e.deltaY * 0.002)))
  zoomAnchor = { ...p, wx: (p.x - camera.x) / camera.zoom, wy: (p.y - camera.y) / camera.zoom }
}, { passive: false })

// capture phase: the camera sees the event before drauu decides about it
// #region capture
stage.addEventListener('pointerdown', (e) => {
  if (e.button === 1 || e.button === 2 || (e.button === 0 && tool === 'pan')) {
    pan = { id: e.pointerId, ...local(e), t: performance.now() }
    camera.vx = camera.vy = 0
    zoomAnchor = null
    stage.style.cursor = 'grabbing'
  }
}, { capture: true })
// #endregion capture
stage.addEventListener('contextmenu', e => e.preventDefault())

window.addEventListener('pointermove', (e) => {
  if (!pan || e.pointerId !== pan.id)
    return
  const p = local(e)
  const now = performance.now()
  const frames = Math.max(now - pan.t, 1) / (1000 / 60)
  camera.vx = (p.x - pan.x) / frames
  camera.vy = (p.y - pan.y) / frames
  camera.x += p.x - pan.x
  camera.y += p.y - pan.y
  pan = { id: pan.id, ...p, t: now }
})
window.addEventListener('pointerup', (e) => {
  if (!pan || e.pointerId !== pan.id)
    return
  if (performance.now() - pan.t > 80)
    camera.vx = camera.vy = 0
  pan = null
  stage.style.cursor = tool === 'pan' ? 'grab' : ''
})

function updateCamera() {
  camera.zoom += (camera.targetZoom - camera.zoom) * 0.15
  if (Math.abs(camera.zoom - camera.targetZoom) < camera.targetZoom * 0.001)
    camera.zoom = camera.targetZoom
  if (zoomAnchor) {
    camera.x = zoomAnchor.x - zoomAnchor.wx * camera.zoom
    camera.y = zoomAnchor.y - zoomAnchor.wy * camera.zoom
    if (camera.zoom === camera.targetZoom)
      zoomAnchor = null
  }
  else if (!pan) {
    camera.vx *= 0.9
    camera.vy *= 0.9
    camera.x += camera.vx
    camera.y += camera.vy
  }
}

// ---------- the "map": a grid that adapts to the zoom level ----------

function drawMap() {
  const dpr = window.devicePixelRatio || 1
  const w = stage.clientWidth
  const h = stage.clientHeight
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr
    canvas.height = h * dpr
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  // pick a grid step that is 40..400 px on screen
  let step = 1
  while (step * camera.zoom < 40) step *= 10
  while (step * camera.zoom > 400) step /= 10

  for (const [s, color] of [[step, '#eef0f3'], [step * 10, '#d1d5db']] as const) {
    ctx.strokeStyle = color
    ctx.beginPath()
    const x0 = Math.floor(-camera.x / camera.zoom / s) * s
    const y0 = Math.floor(-camera.y / camera.zoom / s) * s
    for (let x = x0; x * camera.zoom + camera.x < w; x += s) {
      const sx = Math.round(x * camera.zoom + camera.x) + 0.5
      ctx.moveTo(sx, 0)
      ctx.lineTo(sx, h)
    }
    for (let y = y0; y * camera.zoom + camera.y < h; y += s) {
      const sy = Math.round(y * camera.zoom + camera.y) + 0.5
      ctx.moveTo(0, sy)
      ctx.lineTo(w, sy)
    }
    ctx.stroke()
  }
}

// ---------- drauu mirrors the camera ----------

// #region external-create
const drauu = createDrauu({
  el: '#svg',
  brush: { mode: 'stylus', color: '#2656bf', size: 4, sizeUnit: 'screen' },
  viewport: { enabled: false }, // the camera owns all gestures and limits
  acceptsButtons: [0], // middle / right buttons belong to the camera
  shouldAcceptInput: () => tool === 'draw',
})
// #endregion external-create

const zoomEl = document.getElementById('zoom')!

// #region external-frame
function frame() {
  updateCamera()
  drawMap()
  drauu.setViewport({ x: camera.x, y: camera.y, zoom: camera.zoom })
  zoomEl.textContent = `zoom ${camera.zoom.toPrecision(3)}`
  requestAnimationFrame(frame)
}
// #endregion external-frame
requestAnimationFrame(frame)

// ---------- toolbar ----------

document.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()))

const tools = { draw: document.getElementById('t-draw')!, pan: document.getElementById('t-pan')! }
for (const [name, el] of Object.entries(tools)) {
  el.addEventListener('click', () => {
    tool = name as typeof tool
    Object.values(tools).forEach(t => t.classList.toggle('active', t === el))
    stage.style.cursor = tool === 'pan' ? 'grab' : ''
  })
}

const screenSizeEl = document.getElementById('screen-size') as HTMLInputElement
screenSizeEl.addEventListener('change', () => {
  drauu.brush.sizeUnit = screenSizeEl.checked ? 'screen' : 'world'
})

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey))
    e.shiftKey ? drauu.redo() : drauu.undo()
})
