import type { Point, StrokeDraft, StrokeType } from '../types'
import { BaseModel, boxCorners } from './base'

/**
 * Rectangle; `EllipseModel` reuses it with another type.
 */
export class RectModel extends BaseModel {
  protected type: StrokeType = 'rectangle'
  private end: Point | null = null

  override onStart(point: Point) {
    this.end = point
  }

  override onMove(point: Point) {
    this.end = point
    return true
  }

  private corners() {
    return this.end ? boxCorners(this.start, this.end, this.shiftPressed, this.altPressed) : null
  }

  override draft(): StrokeDraft | null {
    const c = this.corners()
    return c ? this.makeDraft(this.type, c) : null
  }

  override onEnd(): StrokeDraft | null {
    const c = this.corners()
    this.end = null
    if (!c || c[0].x === c[1].x || c[0].y === c[1].y)
      return null
    return this.makeDraft(this.type, this.round(c))
  }
}
