import type { Drauu, Options } from '../src'
import { createDrauu } from '../src'

const SVG_NS = 'http://www.w3.org/2000/svg'

const instances: Drauu[] = []

/** Unmount every instance of the test: they listen on `window`. */
export function cleanup() {
  for (const drauu of instances.splice(0)) {
    if (drauu.mounted)
      drauu.unmount()
  }
  document.body.innerHTML = ''
}

/**
 * A mounted instance. `coordinateTransform: false` with an element at 0,0
 * makes client coordinates equal to world coordinates.
 */
export function setup(options: Options = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement
  document.body.append(svg)
  const drauu = createDrauu({
    el: svg,
    coordinateTransform: false,
    brush: { mode: 'line', color: 'red', size: 2 },
    ...options,
  })
  instances.push(drauu)
  return { drauu, svg }
}

/** Two clients connected by a plain relay. */
export function pair(options: Options = {}) {
  const a = setup({ ...options, session: { ...options.session, clientId: 'a' } })
  const b = setup({ ...options, session: { ...options.session, clientId: 'b' } })
  a.drauu.on('operation', op => b.drauu.applyOperation(op))
  b.drauu.on('operation', op => a.drauu.applyOperation(op))
  return { a, b }
}

type PointerInit = Partial<PointerEventInit>

function pointerEvent(type: string, x: number, y: number, init: PointerInit = {}) {
  return new PointerEvent(type, {
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    bubbles: true,
    cancelable: true,
    ...init,
  })
}

export function down(svg: SVGSVGElement, x: number, y: number, init?: PointerInit) {
  svg.dispatchEvent(pointerEvent('pointerdown', x, y, init))
}

export function move(x: number, y: number, init?: PointerInit) {
  window.dispatchEvent(pointerEvent('pointermove', x, y, init))
}

export function up(x: number, y: number, init?: PointerInit) {
  window.dispatchEvent(pointerEvent('pointerup', x, y, init))
}

/** A whole gesture through the given points. */
export function gesture(svg: SVGSVGElement, points: [number, number][], init?: PointerInit) {
  const [first, ...rest] = points
  down(svg, first[0], first[1], init)
  for (const [x, y] of rest)
    move(x, y, init)
  const last = points.at(-1)!
  up(last[0], last[1], init)
}

export function key(type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent(type, { code, cancelable: true, ...init })
  window.dispatchEvent(event)
  return event
}

export function ids(strokes: { id: string }[]) {
  return strokes.map(s => s.id).sort()
}
