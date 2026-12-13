import type { Point, StrokeDraft } from '../types'
import { simplify } from '../utils/simplify'
import { BaseModel } from './base'

export class DrawModel extends BaseModel {
  points: Point[] = []
  private count = 0

  override onStart(point: Point) {
    this.points = [point]
    this.count = 0
  }

  override onMove(point: Point) {
    this.points.push(point)
    this.count += 1
    if (this.count > 5) {
      this.points = simplify(this.points, this.pixelSize, true)
      this.count = 0
    }
    return true
  }

  override draft(): StrokeDraft | null {
    if (!this.points.length)
      return null
    return this.makeDraft('draw', this.points, { fill: undefined })
  }

  override onEnd(): StrokeDraft | null {
    const points = this.points
    this.points = []
    if (!points.length)
      return null
    return this.makeDraft('draw', this.round(simplify(points, this.pixelSize, true)), { fill: undefined })
  }
}
