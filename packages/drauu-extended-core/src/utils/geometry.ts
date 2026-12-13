import type { Point, Stroke } from '../types'

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function distToSegmentSq(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = dx * dx + dy * dy
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0
  t = Math.max(0, Math.min(1, t))
  const x = a.x + dx * t - p.x
  const y = a.y + dy * t - p.y
  return x * x + y * y
}

function cross(o: Point, a: Point, b: Point) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** Distance between segments ab and cd */
export function segmentDistance(a: Point, b: Point, c: Point, d: Point) {
  if (segmentsIntersect(a, b, c, d))
    return 0
  return Math.sqrt(Math.min(
    distToSegmentSq(a, c, d),
    distToSegmentSq(b, c, d),
    distToSegmentSq(c, a, b),
    distToSegmentSq(d, a, b),
  ))
}

export function pointInPolygon(p: Point, poly: Point[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)
      inside = !inside
  }
  return inside
}

export function boundsOf(points: Point[], pad = 0): Box {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX)
      minX = p.x
    if (p.y < minY)
      minY = p.y
    if (p.x > maxX)
      maxX = p.x
    if (p.y > maxY)
      maxY = p.y
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
}

export function boxesOverlap(a: Box, b: Box) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
}

/**
 * Insert points so that no segment is longer than `step`.
 * Pressure is interpolated.
 */
export function densify(points: Point[], step: number): Point[] {
  if (points.length < 2 || !(step > 0))
    return points.slice()
  const out: Point[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const n = Math.min(10000, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let k = 1; k < n; k++) {
      const t = k / n
      const p: Point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      if (a.pressure !== undefined && b.pressure !== undefined)
        p.pressure = a.pressure + (b.pressure - a.pressure) * t
      out.push(p)
    }
    out.push(b)
  }
  return out
}

export interface StrokeGeometry {
  /** center line in world coordinates */
  line: Point[]
  closed: boolean
  /** half of the stroke width */
  half: number
  /** filled closed shape */
  filled: boolean
  box: Box
}

const ELLIPSE_SEGMENTS = 64

/**
 * Center line of a stroke, used for hit testing and splitting.
 */
export function strokeGeometry(stroke: Stroke): StrokeGeometry {
  const { type, points, style } = stroke
  let line: Point[]
  let closed = false

  if (type === 'rectangle' || type === 'ellipse') {
    const [a, b] = points
    const x1 = Math.min(a.x, b.x)
    const x2 = Math.max(a.x, b.x)
    const y1 = Math.min(a.y, b.y)
    const y2 = Math.max(a.y, b.y)
    closed = true
    if (type === 'rectangle') {
      line = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }]
    }
    else {
      const cx = (x1 + x2) / 2
      const cy = (y1 + y2) / 2
      const rx = (x2 - x1) / 2
      const ry = (y2 - y1) / 2
      line = []
      for (let i = 0; i <= ELLIPSE_SEGMENTS; i++) {
        const t = i / ELLIPSE_SEGMENTS * Math.PI * 2
        line.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry })
      }
    }
  }
  else {
    line = points
  }

  const fill = style.fill
  const filled = closed && !!fill && fill !== 'transparent' && fill !== 'none'
  const half = style.size / 2
  return { line, closed, half, filled, box: boundsOf(line, half) }
}
