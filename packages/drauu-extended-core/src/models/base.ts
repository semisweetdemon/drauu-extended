import type { Drauu } from '../drauu'
import type { Brush, Point, StrokeDraft, StrokeStyle, StrokeType } from '../types'
import { precisionFor, resolveBrush } from '../utils/brush'

/**
 * A drawing tool. It turns pointer input into a `StrokeDraft`;
 * rendering, history and synchronization are handled by `Drauu`.
 */
export abstract class BaseModel {
  event: PointerEvent = undefined!
  point: Point = undefined!
  start: Point = undefined!

  /**
   * World units per screen pixel, captured when the stroke starts.
   */
  pixelSize = 1

  private _strokeBrush: Brush | null = null

  constructor(protected drauu: Drauu) {}

  onSelected(): void {
  }

  onUnselected(): void {
  }

  onStart(_point: Point): void {
  }

  /**
   * @returns whether the draft changed
   */
  onMove(_point: Point): boolean {
    return false
  }

  /**
   * Current geometry of the stroke being drawn, for the preview.
   */
  draft(): StrokeDraft | null {
    return null
  }

  /**
   * Final stroke, or `null` to discard it (e.g. too small).
   */
  onEnd(_point: Point): StrokeDraft | null {
    return this.draft()
  }

  /**
   * During a stroke: the brush captured at its start, with lengths
   * already converted to world units (see `Brush.sizeUnit`).
   */
  get brush(): Brush {
    return this._strokeBrush ?? this.drauu.brush
  }

  /**
   * Multiplier from brush units to world units for the current stroke.
   */
  get unitScale() {
    return this.drauu.brush.sizeUnit === 'screen' ? this.pixelSize : 1
  }

  /**
   * Decimal places used when storing coordinates of the current stroke.
   */
  get precision() {
    return precisionFor(this.pixelSize)
  }

  get shiftPressed() {
    return this.drauu.shiftPressed
  }

  get altPressed() {
    return this.drauu.altPressed
  }

  /**
   * Style of the current stroke, in world units.
   */
  style(overrides?: Partial<StrokeStyle>): StrokeStyle {
    const b = this.brush
    const style: StrokeStyle = { color: b.color, size: b.size }
    if (b.fill !== undefined)
      style.fill = b.fill
    if (b.dasharray)
      style.dasharray = b.dasharray
    if (b.cornerRadius)
      style.cornerRadius = b.cornerRadius
    if (b.arrowEnd)
      style.arrowEnd = true
    return { ...style, ...overrides }
  }

  protected makeDraft(type: StrokeType, points: Point[], overrides?: Partial<StrokeStyle>): StrokeDraft {
    return { type, points, style: this.style(overrides) }
  }

  /**
   * Pointer position in world coordinates (pan / zoom applied).
   */
  getMousePosition(event: PointerEvent): Point {
    return {
      ...this.drauu.clientToWorld(event),
      pressure: event.pressure,
    }
  }

  /**
   * Round coordinates to the precision of the stroke, so stored and
   * synchronized data stays compact.
   */
  protected round(points: Point[], keepPressure = false): Point[] {
    const p = this.precision
    return points.map((pt) => {
      const out: Point = { x: +pt.x.toFixed(p), y: +pt.y.toFixed(p) }
      if (keepPressure && pt.pressure !== undefined)
        out.pressure = +pt.pressure.toFixed(3)
      return out
    })
  }

  private _setEvent(event: PointerEvent) {
    this.event = event
    this.point = this.getMousePosition(event)
  }

  /**
   * @internal
   */
  _eventDown(event: PointerEvent) {
    this.pixelSize = this.drauu.worldUnitsPerPixel()
    this._strokeBrush = resolveBrush(this.drauu.brush, this.pixelSize)
    this._setEvent(event)
    this.start = this.point
    this.onStart(this.point)
  }

  /**
   * @internal
   */
  _eventMove(event: PointerEvent) {
    this._setEvent(event)
    return this.onMove(this.point)
  }

  /**
   * @internal
   */
  _eventUp(event: PointerEvent) {
    this._setEvent(event)
    try {
      return this.onEnd(this.point)
    }
    finally {
      this._strokeBrush = null
    }
  }
}

/**
 * Corners of the box from `start` to `point`,
 * Shift keeps it square, Alt grows it from the center.
 */
export function boxCorners(start: Point, point: Point, square: boolean, fromCenter: boolean): [Point, Point] {
  let dx = point.x - start.x
  let dy = point.y - start.y
  if (square) {
    const d = Math.min(Math.abs(dx), Math.abs(dy))
    dx = Math.sign(dx || 1) * d
    dy = Math.sign(dy || 1) * d
  }
  if (fromCenter)
    return [{ x: start.x - dx, y: start.y - dy }, { x: start.x + dx, y: start.y + dy }]
  return [{ x: start.x, y: start.y }, { x: start.x + dx, y: start.y + dy }]
}
