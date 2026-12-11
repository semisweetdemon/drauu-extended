import type { OperationBody, Point, Stroke, StrokeType } from '../types'
import type { StrokeGeometry } from '../utils/geometry'
import { guid } from '../utils'
import { boundsOf, boxesOverlap, densify, distToSegmentSq, pointInPolygon, segmentDistance } from '../utils/geometry'
import { BaseModel } from './base'

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * Eraser with a radius in screen pixels (`brush.eraserSize`).
 * In `stroke` mode it removes touched strokes, in `partial` mode it cuts
 * them; one gesture becomes one `remove` or `replace` operation.
 */
export class EraserModel extends BaseModel {
  private prev: Point | null = null
  private radius = 0
  /** strokes that existed before the gesture and were removed by it */
  private removed = new Map<string, Stroke>()
  /** pieces created by the gesture that still exist */
  private added = new Map<string, Stroke>()
  private cursor: SVGCircleElement | null = null

  get eraserMode() {
    return this.drauu.brush.eraserMode ?? 'stroke'
  }

  override onStart(point: Point) {
    this.radius = (this.drauu.brush.eraserSize ?? 16) / 2 * this.pixelSize
    this.removed.clear()
    this.added.clear()
    this.prev = point
    this.showCursor(point)
    this.erase(point, point)
  }

  override onMove(point: Point) {
    this.erase(this.prev ?? point, point)
    this.prev = point
    this.showCursor(point)
    return true
  }

  override onEnd() {
    this.prev = null
    this.cursor?.remove()
    this.cursor = null
    return null
  }

  /**
   * Operation for the whole gesture, with its inverse.
   *
   * @internal
   */
  _takeChange(): { body: OperationBody, inverse: OperationBody } | null {
    const removed = [...this.removed.values()]
    const added = [...this.added.values()]
    this.removed.clear()
    this.added.clear()
    if (!removed.length && !added.length)
      return null
    if (!added.length) {
      return {
        body: { type: 'remove', ids: removed.map(s => s.id) },
        inverse: { type: 'add', strokes: removed },
      }
    }
    return {
      body: { type: 'replace', remove: removed.map(s => s.id), add: added },
      inverse: { type: 'replace', remove: added.map(s => s.id), add: removed },
    }
  }

  private showCursor(point: Point) {
    const layer = this.drauu.liveEl
    if (!layer)
      return
    if (!this.cursor) {
      this.cursor = document.createElementNS(SVG_NS, 'circle')
      this.cursor.setAttribute('data-drauu-ui', 'eraser')
      this.cursor.setAttribute('fill', 'rgba(128,128,128,0.15)')
      this.cursor.setAttribute('stroke', 'rgba(128,128,128,0.8)')
      this.cursor.setAttribute('pointer-events', 'none')
    }
    this.cursor.setAttribute('cx', `${point.x}`)
    this.cursor.setAttribute('cy', `${point.y}`)
    this.cursor.setAttribute('r', `${this.radius}`)
    this.cursor.setAttribute('stroke-width', `${this.pixelSize}`)
    layer.append(this.cursor)
  }

  private erase(a: Point, b: Point) {
    const segBox = boundsOf([a, b], this.radius)
    for (const stroke of this.drauu._strokesSnapshot()) {
      if (!this.drauu.canErase(stroke))
        continue
      const geo = this.drauu._geometry(stroke)
      if (!boxesOverlap(segBox, geo.box))
        continue
      const reach = this.radius + geo.half

      if (this.eraserMode === 'stroke' || geo.filled) {
        if (hits(geo, a, b, reach))
          this.removeStroke(stroke)
        continue
      }

      const pieces = this.cut(stroke, geo, a, b, reach)
      if (!pieces)
        continue
      this.removeStroke(stroke)
      for (const piece of pieces) {
        this.drauu._attach(piece)
        this.added.set(piece.id, piece)
      }
    }
  }

  private removeStroke(stroke: Stroke) {
    this.drauu._detach(stroke.id)
    if (this.added.has(stroke.id))
      this.added.delete(stroke.id)
    else
      this.removed.set(stroke.id, stroke)
  }

  /**
   * Split a stroke where the eraser segment `ab` covers it.
   * @returns the remaining pieces, or `null` when untouched
   */
  private cut(stroke: Stroke, geo: StrokeGeometry, a: Point, b: Point, reach: number): Stroke[] | null {
    const reachSq = reach * reach
    const line = geo.line

    if (line.length === 1)
      return distToSegmentSq(line[0], a, b) <= reachSq ? [] : null

    // add points only where the eraser passes, so cuts are accurate
    // without inflating the rest of the stroke
    const step = Math.max(this.radius / 2, this.pixelSize)
    const pts: Point[] = [line[0]]
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1]
      const q = line[i]
      if (segmentDistance(p, q, a, b) <= reach)
        pts.push(...densify([p, q], step).slice(1))
      else
        pts.push(q)
    }

    const erased = pts.map(p => distToSegmentSq(p, a, b) <= reachSq)
    if (!erased.includes(true))
      return null

    // runs of kept points: [start, end] indexes, inclusive
    const runs: [number, number][] = []
    let from = -1
    for (let i = 0; i <= pts.length; i++) {
      const keep = i < pts.length && !erased[i]
      if (keep && from < 0)
        from = i
      if (!keep && from >= 0) {
        runs.push([from, i - 1])
        from = -1
      }
    }

    const last = pts.length - 1
    let pieces = runs.map(([s, e]) => ({ points: pts.slice(s, e + 1), cutStart: s > 0, cutEnd: e < last }))

    // a closed outline cut once stays one piece: join its two ends
    if (geo.closed && pieces.length > 1 && !pieces[0].cutStart && !pieces.at(-1)!.cutEnd) {
      const head = pieces.shift()!
      const tail = pieces.pop()!
      pieces.push({ points: [...tail.points, ...head.points.slice(1)], cutStart: true, cutEnd: true })
    }
    if (geo.closed)
      pieces = pieces.map(p => ({ ...p, cutStart: true, cutEnd: true }))

    return pieces
      .filter(p => p.points.length >= 2)
      .map(p => this.piece(stroke, p.points, p.cutStart, p.cutEnd))
  }

  private piece(stroke: Stroke, points: Point[], cutStart: boolean, cutEnd: boolean): Stroke {
    const type: StrokeType = stroke.type === 'stylus' || stroke.type === 'draw' ? stroke.type : 'polyline'
    const style = { ...stroke.style }
    delete style.fill
    delete style.cornerRadius
    if (cutEnd)
      delete style.arrowEnd
    if (type === 'stylus' && style.stylusOptions) {
      // no taper where the stroke was cut
      const o = { ...style.stylusOptions }
      if (cutStart)
        o.start = { ...o.start, taper: 0 }
      if (cutEnd)
        o.end = { ...o.end, taper: 0 }
      style.stylusOptions = o
    }
    const piece: Stroke = {
      id: guid(),
      type,
      points: this.round(points, type === 'stylus'),
      style,
      clientId: stroke.clientId,
      createdAt: stroke.createdAt,
    }
    if (stroke.meta)
      piece.meta = stroke.meta
    return piece
  }
}

function hits(geo: StrokeGeometry, a: Point, b: Point, reach: number) {
  const line = geo.line
  if (line.length === 1)
    return distToSegmentSq(line[0], a, b) <= reach * reach
  for (let i = 1; i < line.length; i++) {
    if (segmentDistance(line[i - 1], line[i], a, b) <= reach)
      return true
  }
  return geo.filled && (pointInPolygon(a, line) || pointInPolygon(b, line))
}
