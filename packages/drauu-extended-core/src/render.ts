import type { StrokeOptions } from 'perfect-freehand'
import type { Point, StrokeDraft, StrokeStyle } from './types'
import * as pf from 'perfect-freehand'
import { precisionFor } from './utils/brush'
import { createArrowHead } from './utils/dom'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Defaults of the stylus, `taper` is in world units */
export const STYLUS_DEFAULTS: StrokeOptions = {
  thinning: 0.9,
  simulatePressure: false,
  start: { taper: 5 },
  end: { taper: 5 },
}

export interface RenderOptions {
  /** Unique id of the stroke, used for the arrow marker */
  id?: string
}

/**
 * Create the SVG element of a stroke. Rendering depends only on the data,
 * so every client renders a synchronized stroke the same way.
 */
export function renderStroke(stroke: StrokeDraft, options: RenderOptions = {}): SVGElement {
  const { style } = stroke
  const p = precisionFor(style.size / 4)
  const f = (n: number) => n.toFixed(p)
  const doc = document

  let el: SVGElement
  switch (stroke.type) {
    case 'stylus': {
      el = doc.createElementNS(SVG_NS, 'path')
      el.setAttribute('fill', style.color)
      el.setAttribute('d', stylusPath(stroke.points, style, p))
      return withId(el, options)
    }
    case 'draw':
    case 'polyline': {
      el = shape('path', style)
      const pts = stroke.points
      if (isDot(pts)) {
        // a single click draws a dot
        const r = style.size / 2
        const { x, y } = pts[0]
        el.setAttribute('d', `M ${f(x - r)} ${f(y)} a ${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0 a ${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0`)
        el.setAttribute('fill', style.color)
        el.setAttribute('stroke-width', '0')
        return withId(el, options)
      }
      el.setAttribute('fill', 'transparent')
      el.setAttribute('d', stroke.type === 'draw' ? smoothPath(pts, p) : straightPath(pts, p))
      break
    }
    case 'line': {
      el = shape('line', style)
      el.setAttribute('fill', 'transparent')
      const [a, b] = stroke.points
      el.setAttribute('x1', f(a.x))
      el.setAttribute('y1', f(a.y))
      el.setAttribute('x2', f(b.x))
      el.setAttribute('y2', f(b.y))
      break
    }
    case 'rectangle': {
      el = shape('rect', style)
      const [a, b] = stroke.points
      el.setAttribute('x', f(Math.min(a.x, b.x)))
      el.setAttribute('y', f(Math.min(a.y, b.y)))
      el.setAttribute('width', f(Math.abs(b.x - a.x)))
      el.setAttribute('height', f(Math.abs(b.y - a.y)))
      if (style.cornerRadius) {
        el.setAttribute('rx', f(style.cornerRadius))
        el.setAttribute('ry', f(style.cornerRadius))
      }
      return withId(el, options)
    }
    case 'ellipse': {
      el = shape('ellipse', style)
      const [a, b] = stroke.points
      el.setAttribute('cx', f((a.x + b.x) / 2))
      el.setAttribute('cy', f((a.y + b.y) / 2))
      el.setAttribute('rx', f(Math.abs(b.x - a.x) / 2))
      el.setAttribute('ry', f(Math.abs(b.y - a.y) / 2))
      return withId(el, options)
    }
  }

  if (style.arrowEnd) {
    const markerId = `drauu-arrow-${options.id ?? Math.random().toString(36).slice(2)}`
    const g = doc.createElementNS(SVG_NS, 'g')
    g.append(createArrowHead(markerId, style.color))
    el.setAttribute('marker-end', `url(#${markerId})`)
    g.append(el)
    return withId(g, options)
  }
  return withId(el, options)
}

function withId(el: SVGElement, options: RenderOptions) {
  if (options.id)
    el.setAttribute('data-id', options.id)
  return el
}

function shape<K extends keyof SVGElementTagNameMap>(name: K, style: StrokeStyle) {
  const el = document.createElementNS(SVG_NS, name)
  el.setAttribute('fill', style.fill ?? 'transparent')
  el.setAttribute('stroke', style.color)
  el.setAttribute('stroke-width', `${+style.size.toPrecision(6)}`)
  el.setAttribute('stroke-linecap', 'round')
  if (style.dasharray)
    el.setAttribute('stroke-dasharray', style.dasharray)
  return el
}

function isDot(points: Point[]) {
  return points.length > 0 && points.every(p => p.x === points[0].x && p.y === points[0].y)
}

export function stylusPath(points: Point[], style: StrokeStyle, precision: number) {
  const stroke = pf.getStroke(points, {
    size: style.size,
    ...STYLUS_DEFAULTS,
    ...style.stylusOptions,
  })
  if (!stroke.length)
    return ''

  const d = stroke.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length]
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
      return acc
    },
    ['M', ...stroke[0], 'Q'],
  )
  d.push('Z')
  return d.map(i => typeof i === 'number' ? i.toFixed(precision) : i).join(' ')
}

export function straightPath(points: Point[], precision: number) {
  return points
    .map((p, i) => `${i ? 'L' : 'M'} ${p.x.toFixed(precision)},${p.y.toFixed(precision)}`)
    .join(' ')
}

// https://francoisromain.medium.com/smooth-a-svg-path-with-cubic-bezier-curves-e37b49d46c74
function controlPoint(current: Point, previous?: Point, next?: Point, reverse?: boolean) {
  const p = previous || current
  const n = next || current
  const smoothing = 0.2
  const lx = n.x - p.x
  const ly = n.y - p.y
  const angle = Math.atan2(ly, lx) + (reverse ? Math.PI : 0)
  const length = Math.sqrt(lx ** 2 + ly ** 2) * smoothing
  return { x: current.x + Math.cos(angle) * length, y: current.y + Math.sin(angle) * length }
}

export function smoothPath(points: Point[], precision: number) {
  const f = (n: number) => n.toFixed(precision)
  return points.reduce((acc, point, i, a) => {
    if (i === 0)
      return `M ${f(point.x)},${f(point.y)}`
    const cps = controlPoint(a[i - 1], a[i - 2], point)
    const cpe = controlPoint(point, a[i - 1], a[i + 1], true)
    return `${acc} C ${f(cps.x)},${f(cps.y)} ${f(cpe.x)},${f(cpe.y)} ${f(point.x)},${f(point.y)}`
  }, '')
}
