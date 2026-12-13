import type { Point, StrokeDraft } from '../types'
import { STYLUS_DEFAULTS } from '../render'
import { BaseModel } from './base'

export class StylusModel extends BaseModel {
  points: Point[] = []

  override onStart(point: Point) {
    this.points = [point]
  }

  override onMove(point: Point) {
    this.points.push(point)
    return true
  }

  override draft(): StrokeDraft | null {
    if (!this.points.length)
      return null
    return this.makeDraft('stylus', this.points, { stylusOptions: this.stylusOptions() })
  }

  override onEnd(): StrokeDraft | null {
    const points = this.points
    this.points = []
    if (!points.length)
      return null
    return this.makeDraft('stylus', this.round(points, true), { stylusOptions: this.stylusOptions() })
  }

  /** Full stylus options in world units, stored with the stroke */
  private stylusOptions() {
    const unit = this.unitScale
    const user = this.brush.stylusOptions ?? {}
    return {
      ...STYLUS_DEFAULTS,
      ...user,
      start: { taper: 5 * unit, ...user.start },
      end: { taper: 5 * unit, ...user.end },
    }
  }
}
