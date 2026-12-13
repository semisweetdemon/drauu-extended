import type { Point, StrokeDraft } from '../types'
import { BaseModel } from './base'

export class LineModel extends BaseModel {
  private end: Point | null = null

  override onStart(point: Point) {
    this.end = point
  }

  override onMove(point: Point) {
    this.end = point
    return true
  }

  private corners(): [Point, Point] | null {
    if (!this.end)
      return null
    const start = this.start
    let { x, y } = this.end

    if (this.shiftPressed) {
      // snap to 0 / 45 / 90 degrees
      const dx = x - start.x
      const dy = y - start.y
      if (dy !== 0) {
        const slope = Math.round(dx / dy)
        if (Math.abs(slope) <= 1) {
          x = start.x + dy * slope
          y = start.y + dy
        }
        else {
          x = start.x + dx
          y = start.y
        }
      }
    }

    if (this.altPressed)
      return [{ x: start.x * 2 - x, y: start.y * 2 - y }, { x, y }]
    return [{ x: start.x, y: start.y }, { x, y }]
  }

  override draft(): StrokeDraft | null {
    const c = this.corners()
    return c ? this.makeDraft('line', c, { fill: undefined }) : null
  }

  override onEnd(): StrokeDraft | null {
    const c = this.corners()
    this.end = null
    if (!c || Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) < 5 * this.pixelSize)
      return null
    return this.makeDraft('line', this.round(c), { fill: undefined })
  }
}
