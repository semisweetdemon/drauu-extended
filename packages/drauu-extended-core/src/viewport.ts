import type { Drauu } from './drauu'
import type { Point, Viewport, ViewportOptions } from './types'

interface ClientPoint {
  clientX: number
  clientY: number
}

const LINE_HEIGHT = 16

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }

/**
 * Holds the pan / zoom state of the canvas and handles the related gestures:
 * - mouse wheel / trackpad (pinch is reported as ctrl+wheel)
 * - middle mouse button drag, Space + drag, or the `pan` mode
 * - two-finger touch pinch & pan
 *
 * The viewport maps world coordinates (the ones stored in the drawing) to
 * the local coordinates of the SVG element:
 *
 *   local = world * zoom + (x, y)
 */
export class ViewportController {
  spacePressed = false

  private _state: Viewport = { ...DEFAULT_VIEWPORT }
  private _panPointerId: number | null = null
  private _panLast: Point | null = null
  private _touches = new Map<number, ClientPoint>()
  private _pinch: { distance: number, center: ClientPoint } | null = null
  private _savedCursor: string | null = null

  constructor(private drauu: Drauu) {
    const initial = this.options.initial
    if (initial)
      this._state = { ...this._state, ...initial }
  }

  get options(): ViewportOptions {
    return this.drauu.options.viewport ?? {}
  }

  get enabled() {
    return this.options.enabled !== false
  }

  get minZoom() {
    return this.options.minZoom ?? 0.1
  }

  get maxZoom() {
    return this.options.maxZoom ?? 20
  }

  get state(): Viewport {
    return { ...this._state }
  }

  /** `true` while a pan or pinch gesture is in progress */
  get panning() {
    return this._panPointerId !== null || this._pinch !== null
  }

  clampZoom(zoom: number) {
    return Math.min(this.maxZoom, Math.max(this.minZoom, zoom))
  }

  /**
   * Set the state as is, without zoom limits.
   */
  set(v: Partial<Viewport>) {
    const next: Viewport = {
      x: v.x ?? this._state.x,
      y: v.y ?? this._state.y,
      zoom: v.zoom ?? this._state.zoom,
    }
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || !Number.isFinite(next.zoom) || next.zoom <= 0)
      return
    if (next.x === this._state.x && next.y === this._state.y && next.zoom === this._state.zoom)
      return
    this._state = next
    this.apply()
    this.drauu._emitViewportChanged(this.state)
  }

  /** Writes the current state to the content layer */
  apply() {
    const layer = this.drauu.layer
    if (!layer)
      return
    const { x, y, zoom } = this._state
    if (x === 0 && y === 0 && zoom === 1)
      layer.removeAttribute('transform')
    else
      layer.setAttribute('transform', `matrix(${zoom} 0 0 ${zoom} ${x} ${y})`)
  }

  /** Zoom keeping the given local point fixed on the screen */
  zoomAtLocal(zoom: number, origin: Point) {
    const { x, y, zoom: prev } = this._state
    // if the view is already outside the limits (set via `setViewport`),
    // allow moving back towards them, but never jump
    const lower = Math.min(this.minZoom, prev)
    const upper = Math.max(this.maxZoom, prev)
    const next = Math.min(upper, Math.max(lower, zoom))
    const wx = (origin.x - x) / prev
    const wy = (origin.y - y) / prev
    this.set({ zoom: next, x: origin.x - wx * next, y: origin.y - wy * next })
  }

  localToWorld(p: Point): Point {
    const { x, y, zoom } = this._state
    return { ...p, x: (p.x - x) / zoom, y: (p.y - y) / zoom }
  }

  worldToLocal(p: Point): Point {
    const { x, y, zoom } = this._state
    return { ...p, x: p.x * zoom + x, y: p.y * zoom + y }
  }

  // ---------- gestures ----------

  /**
   * - `'consumed'`: a viewport gesture took the event (it is stopped)
   * - `'ignored'`: must not start a stroke, but is left to the page
   *   (an extra finger, e.g. for an external pinch handler)
   * - `false`: not related to the viewport
   */
  handleDown(event: PointerEvent): 'consumed' | 'ignored' | false {
    if (event.pointerType === 'touch') {
      this._touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })

      // multi-touch never draws: drop a stroke started by the first finger
      if (this._touches.size >= 2) {
        const strokeId = this.drauu._strokePointerId
        if (strokeId !== null && this._touches.has(strokeId))
          this.drauu._abortDrawing()

        if (this.enabled && this.options.touch !== false) {
          if (!this._pinch) {
            this.endPan()
            this.startPinch()
          }
          return 'consumed'
        }
        return 'ignored'
      }
    }

    if (!this.enabled)
      return false

    const wantsPan = event.button === 1
      || (event.button === 0 && (this.spacePressed || this.drauu.mode === 'pan'))
    if (wantsPan && !this.panning) {
      this._panPointerId = event.pointerId
      this._panLast = { x: event.clientX, y: event.clientY }
      this.setCursor('grabbing')
      return 'consumed'
    }
    return false
  }

  handleMove(event: PointerEvent): boolean {
    if (this._touches.has(event.pointerId))
      this._touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })

    if (this._pinch) {
      if (this._touches.has(event.pointerId))
        this.updatePinch()
      return true
    }

    if (this._panPointerId === event.pointerId && this._panLast) {
      this.panByClient(event.clientX - this._panLast.x, event.clientY - this._panLast.y)
      this._panLast = { x: event.clientX, y: event.clientY }
      return true
    }
    return false
  }

  handleUp(event: PointerEvent): boolean {
    const wasTouch = this._touches.delete(event.pointerId)

    if (this._pinch) {
      if (wasTouch && this._touches.size < 2)
        this._pinch = null
      return true
    }
    // a finger left over from a pinch should not draw anything
    if (wasTouch && this._touches.size > 0 && !this.drauu.drawing)
      return true

    if (this._panPointerId === event.pointerId) {
      this.endPan()
      return true
    }
    return false
  }

  handleWheel(event: WheelEvent) {
    if (!this.enabled)
      return
    const mode = this.options.wheel ?? 'zoom'
    if (mode === false)
      return

    event.preventDefault()

    const factor = event.deltaMode === 1 ? LINE_HEIGHT : event.deltaMode === 2 ? 800 : 1
    const dx = event.deltaX * factor
    const dy = event.deltaY * factor

    // trackpad pinch is reported as a wheel event with ctrlKey
    const zoom = event.ctrlKey || event.metaKey || (mode === 'zoom' && !event.shiftKey)
    if (zoom) {
      const speed = event.ctrlKey && event.deltaMode === 0 ? 0.01 : 0.002
      const next = this._state.zoom * Math.exp(-dy * speed)
      this.zoomAtLocal(next, this.drauu._clientToLocal(event))
    }
    else if (event.shiftKey && dx === 0) {
      this.panByClient(-dy, 0)
    }
    else {
      this.panByClient(-dx, -dy)
    }
  }

  handleKey(event: KeyboardEvent) {
    if (event.code !== 'Space' || isEditable(event.target))
      return
    const pressed = event.type === 'keydown'
    // over the canvas Space only pans: no page scroll, no click on a focused
    // button (buttons fire on keyup); key repeats are covered too
    if (this.enabled && (this.drauu._isHovered || this.spacePressed))
      event.preventDefault()
    if (pressed === this.spacePressed)
      return
    this.spacePressed = pressed
    if (!this.panning) {
      if (pressed && this.enabled)
        this.setCursor('grab')
      else if (!pressed)
        this.restoreCursor()
    }
  }

  /** Space is no longer held, e.g. the window lost focus. */
  releaseKeys() {
    if (!this.spacePressed)
      return
    this.spacePressed = false
    if (!this.panning)
      this.restoreCursor()
  }

  /** Pan by a distance in client (screen) pixels */
  panByClient(dx: number, dy: number) {
    if (!dx && !dy)
      return
    const a = this.drauu._clientToLocal({ clientX: 0, clientY: 0 })
    const b = this.drauu._clientToLocal({ clientX: dx, clientY: dy })
    this.set({ x: this._state.x + b.x - a.x, y: this._state.y + b.y - a.y })
  }

  reset() {
    this._touches.clear()
    this._pinch = null
    this.endPan()
    this.spacePressed = false
    this.restoreCursor()
  }

  private endPan() {
    this._panPointerId = null
    this._panLast = null
    if (this.spacePressed && this.enabled)
      this.setCursor('grab')
    else
      this.restoreCursor()
  }

  private pinchMetrics() {
    const [a, b] = Array.from(this._touches.values())
    return {
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
      center: { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 },
    }
  }

  private startPinch() {
    this._pinch = this.pinchMetrics()
  }

  private updatePinch() {
    if (!this._pinch || this._touches.size < 2)
      return
    const prev = this._pinch
    const next = this.pinchMetrics()
    this.panByClient(next.center.clientX - prev.center.clientX, next.center.clientY - prev.center.clientY)
    this.zoomAtLocal(this._state.zoom * next.distance / prev.distance, this.drauu._clientToLocal(next.center))
    this._pinch = next
  }

  /**
   * The cursor drauu wants; kept aside while the viewport shows grab / grabbing.
   *
   * @internal
   */
  setBaseCursor(cursor: string) {
    if (this._savedCursor !== null)
      this._savedCursor = cursor
    else if (this.drauu.el)
      this.drauu.el.style.cursor = cursor
  }

  private setCursor(cursor: string) {
    const el = this.drauu.el
    if (!el)
      return
    if (this._savedCursor === null)
      this._savedCursor = el.style.cursor
    el.style.cursor = cursor
  }

  private restoreCursor() {
    const el = this.drauu.el
    if (!el || this._savedCursor === null)
      return
    el.style.cursor = this._savedCursor
    this._savedCursor = null
  }
}

function isEditable(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el || !el.tagName)
    return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable
}
