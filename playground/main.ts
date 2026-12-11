import type { Brush, DrawingMode } from 'drauu-extended'
import { createDrauu } from 'drauu-extended'
import 'virtual:windi.css'
import './style.css'

// #region create
const drauu = createDrauu({
  el: '#svg',
  brush: {
    color: '#000',
    size: 3,
  },
  // acceptsInputTypes: ['pen'],
  viewport: {
    wheel: 'zoom',
    minZoom: 0.1,
    maxZoom: 20,
  },
})
// #endregion create

// keep toolbar buttons from taking focus, so Space pans instead of clicking them
document.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()))

// --- viewport ---
const svgEl = drauu.el!
const zoomResetEl = document.getElementById('zoom-reset')!

// #region viewport-sync
function syncViewport() {
  const { x, y, zoom } = drauu.viewport
  zoomResetEl.textContent = `${Math.round(zoom * 100)}%`
  // the background grid behaves like a map layer that follows the viewport
  const size = 24 * zoom
  svgEl.style.setProperty('--grid-size', `${size}px`)
  svgEl.style.backgroundPosition = `${x - size / 2}px ${y - size / 2}px`
}
drauu.on('viewportChanged', syncViewport)
syncViewport()
// #endregion viewport-sync

// #region zoom-buttons
document.getElementById('zoom-in')?.addEventListener('click', () => drauu.zoomBy(1.25))
document.getElementById('zoom-out')?.addEventListener('click', () => drauu.zoomBy(1 / 1.25))
zoomResetEl.addEventListener('click', () => drauu.resetViewport())
document.getElementById('zoom-fit')?.addEventListener('click', () => drauu.zoomToFit(40))
// #endregion zoom-buttons

// #region brush-size
const sizeEl = document.getElementById('size')! as HTMLInputElement
sizeEl.addEventListener('input', () => (drauu.brush.size = +sizeEl.value))
// #endregion brush-size

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) {
    if (e.shiftKey)
      drauu.redo()
    else drauu.undo()
    return
  }

  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
    return

  if (e.code === 'KeyL') {
    drauu.mode = 'line'
  }
  else if (e.code === 'KeyD') {
    drauu.mode = 'draw'
  }
  else if (e.code === 'KeyS') {
    drauu.mode = 'stylus'
  }
  else if (e.code === 'KeyR') {
    drauu.mode = 'rectangle'
  }
  else if (e.code === 'KeyE') {
    drauu.mode = 'ellipse'
  }
  else if (e.code === 'KeyC') {
    drauu.clear()
  }
  else if (e.code === 'KeyH') {
    document.getElementById('m-pan')!.click()
  }
  else if (e.code === 'Digit0') {
    drauu.resetViewport()
  }
  else if (e.code === 'KeyF') {
    drauu.zoomToFit(40)
  }
  else if (e.code === 'Equal') {
    drauu.brush.size = Math.min(10, drauu.brush.size + 0.5)
    sizeEl.value = `${drauu.brush.size}`
  }
  else if (e.code === 'Minus') {
    drauu.brush.size = Math.max(1, drauu.brush.size - 0.5)
    sizeEl.value = `${drauu.brush.size}`
  }
})

// #region history-buttons
document.getElementById('undo')?.addEventListener('click', () => drauu.undo())
document.getElementById('redo')?.addEventListener('click', () => drauu.redo())
document.getElementById('clear')?.addEventListener('click', () => drauu.clear())
// #endregion history-buttons
// #region export
document.getElementById('download')?.addEventListener('click', () => {
  // export the drawing in world coordinates, independent of the current view
  const box = drauu.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 }
  const pad = 10
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + pad * 2} ${box.height + pad * 2}`)
  svg.setAttribute('width', `${box.width + pad * 2}`)
  svg.setAttribute('height', `${box.height + pad * 2}`)
  svg.innerHTML = drauu.dump()
  const data = svg.outerHTML
  const blob = new Blob([data], { type: 'image/svg+xml' })
  const elem = window.document.createElement('a')
  elem.href = window.URL.createObjectURL(blob)
  elem.download = 'drauu.svg'
  document.body.appendChild(elem)
  elem.click()
  document.body.removeChild(elem)
})
// #endregion export

// #region modes
const modes: { el: HTMLElement, brush: Partial<Brush> }[] = [
  { el: document.getElementById('m-stylus')!, brush: { mode: 'stylus', arrowEnd: false } },
  { el: document.getElementById('m-eraser')!, brush: { mode: 'eraseLine', eraserMode: 'stroke', arrowEnd: false } },
  { el: document.getElementById('m-eraser-partial')!, brush: { mode: 'eraseLine', eraserMode: 'partial', arrowEnd: false } },
  { el: document.getElementById('m-pan')!, brush: { mode: 'pan', arrowEnd: false } },
  { el: document.getElementById('m-laser')!, brush: { mode: 'laser', arrowEnd: false } },
  { el: document.getElementById('m-draw')!, brush: { mode: 'draw', arrowEnd: false } },
  { el: document.getElementById('m-line')!, brush: { mode: 'line', arrowEnd: false } },
  { el: document.getElementById('m-arrow')!, brush: { mode: 'line', arrowEnd: true } },
  { el: document.getElementById('m-rect')!, brush: { mode: 'rectangle', arrowEnd: false } },
  { el: document.getElementById('m-ellipse')!, brush: { mode: 'ellipse', arrowEnd: false } },
]
modes.forEach(({ el, brush }) => {
  el.addEventListener('click', () => {
    modes.forEach(({ el }) => el.classList.remove('active'))
    el.classList.add('active')
    drauu.brush.arrowEnd = brush.arrowEnd
    if (brush.eraserMode)
      drauu.brush.eraserMode = brush.eraserMode
    drauu.mode = brush.mode as DrawingMode
    svgEl.style.cursor = brush.mode === 'pan' ? 'grab' : ''
  })
})
// #endregion modes

// #region dasharray
const lines: { el: HTMLElement, value: string | undefined }[] = [
  { el: document.getElementById('l-solid')!, value: undefined },
  { el: document.getElementById('l-dashed')!, value: '4' },
  { el: document.getElementById('l-dotted')!, value: '1 7' },
]

lines.forEach(({ el, value }) => {
  el.addEventListener('click', () => {
    lines.forEach(({ el }) => el.classList.remove('active'))
    el.classList.add('active')
    drauu.brush.dasharray = value
  })
})
// #endregion dasharray

const colors = Array.from(document.querySelectorAll('[data-color]'))
colors.forEach((i) => {
  i.addEventListener('click', () => {
    colors.forEach(i => i.classList.remove('active'))
    i.classList.add('active')
    drauu.brush.color = (i as HTMLElement).dataset.color!
  })
})
