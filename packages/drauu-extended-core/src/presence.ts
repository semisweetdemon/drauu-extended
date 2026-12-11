import type { Drauu } from './drauu'
import type { DrawingMode, EphemeralMessage, Point, StrokeStyle, StrokeType } from './types'
import { configuredCursor, cursorSize } from './cursor'
import { renderStroke, smoothPath } from './render'
import { precisionFor } from './utils/brush'

const SVG_NS = 'http://www.w3.org/2000/svg'
/** remove a remote preview if its committed stroke never arrives */
const DRAFT_END_TIMEOUT = 3000

type Body<T extends EphemeralMessage['type']> = Omit<Extract<EphemeralMessage, { type: T }>, 'clientId' | 'time'>
type OutgoingBody = Body<'cursor'> | Body<'cursor-leave'> | Body<'draft'> | Body<'draft-end'>

interface RemoteDraft {
  kind: StrokeType
  style: StrokeStyle
  points: Point[]
  node: SVGElement | null
  /** committed stroke id we wait for before removing the preview */
  waitFor?: string
  timer?: ReturnType<typeof setTimeout>
}

interface Laser {
  style: StrokeStyle
  points: { p: Point, t: number }[]
  node: SVGGElement | null
  ended: boolean
}

/** remote cursor when the app configured none: an arrow in the client's color */
const DEFAULT_ARROW = '<path d="M0,0 L0,16 L4.5,12 L8,19.5 L10.5,18.5 L7,11.2 L12.5,11.2 Z" fill="currentColor" stroke="white" stroke-width="1.2"/>'

interface Cursor {
  x: number
  y: number
  label?: string
  color?: string
  mode?: DrawingMode
  node: SVGGElement | null
  /** markup the icon was built from, to rebuild it only when it changes */
  icon?: string
}

/**
 * The ephemeral channel: batches outgoing messages once per frame and
 * renders what others are doing (strokes in progress, lasers, cursors).
 */
export class Presence {
  private queue: OutgoingBody[] = []
  private flushScheduled = false
  private drafts = new Map<string, RemoteDraft>()
  private lasers = new Map<string, Laser>()
  private cursors = new Map<string, Cursor>()
  /** where this client's cursor was last shared, `null` after it left */
  private lastCursor: Point | null = null
  private animating = false

  constructor(private drauu: Drauu) {}

  private get session() {
    return this.drauu.options.session!
  }

  private get options() {
    return this.drauu.options.presence ?? {}
  }

  private get now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  private get laserTrail() {
    return this.options.laserTrail ?? 1000
  }

  // ---------- outgoing ----------

  /** whether anyone listens to the `ephemeral` event */
  get active() {
    return this.drauu._hasListeners('ephemeral')
  }

  private send(body: OutgoingBody) {
    if (!this.active)
      return
    const last = this.queue.at(-1)
    if (body.type === 'cursor') {
      // only the latest position matters
      const i = this.queue.findIndex(m => m.type === 'cursor')
      if (i >= 0)
        this.queue.splice(i, 1)
    }
    else if (body.type === 'draft' && last?.type === 'draft' && !body.start && last.kind === body.kind) {
      // merge points of the same stroke within one frame
      if (body.replace) {
        last.points = body.points
        last.replace = true
      }
      else {
        last.points = [...last.points, ...body.points]
      }
      return this.scheduleFlush()
    }
    this.queue.push(body)
    this.scheduleFlush()
  }

  private scheduleFlush() {
    if (this.flushScheduled)
      return
    this.flushScheduled = true
    // a timer, not requestAnimationFrame: it also runs in background tabs,
    // so e.g. `draft-end` is never stuck in the queue
    setTimeout(() => this.flush(), 16)
  }

  private flush() {
    this.flushScheduled = false
    const queue = this.queue
    this.queue = []
    const clientId = this.drauu.clientId
    const time = Date.now()
    for (const body of queue)
      this.drauu._emitEphemeral({ ...body, clientId, time } as EphemeralMessage)
  }

  private round(points: Point[]) {
    const p = precisionFor(this.drauu.worldUnitsPerPixel())
    return points.map((pt) => {
      const out: Point = { x: +pt.x.toFixed(p), y: +pt.y.toFixed(p) }
      if (pt.pressure !== undefined)
        out.pressure = +pt.pressure.toFixed(3)
      return out
    })
  }

  sendCursor(point: Point) {
    if (this.options.shareCursor === false || !this.active)
      return
    this.lastCursor = point
    const [p] = this.round([point])
    const label = this.session.meta?.name
    this.send({
      type: 'cursor',
      x: p.x,
      y: p.y,
      ...(typeof label === 'string' ? { label } : {}),
      color: this.drauu.brush.color,
      mode: this.drauu.mode,
    })
  }

  /** Share the cursor again, e.g. after a tool change, so others see its image. */
  refreshCursor() {
    if (this.lastCursor)
      this.sendCursor(this.lastCursor)
  }

  sendCursorLeave() {
    this.lastCursor = null
    if (this.options.shareCursor === false)
      return
    this.send({ type: 'cursor-leave' })
  }

  sendDraft(kind: StrokeType | 'laser', style: StrokeStyle, points: Point[], replace: boolean, start: boolean) {
    if (!this.active)
      return
    this.send({ type: 'draft', kind, style, points: this.round(points), replace, start })
  }

  sendDraftEnd(strokeId?: string) {
    this.send(strokeId ? { type: 'draft-end', strokeId } : { type: 'draft-end' })
  }

  // ---------- incoming ----------

  receive(msg: EphemeralMessage) {
    if (msg.clientId === this.drauu.clientId)
      return
    switch (msg.type) {
      case 'cursor': {
        if (this.options.showCursors === false)
          return
        const c = this.cursors.get(msg.clientId) ?? { x: 0, y: 0, node: null }
        Object.assign(c, { x: msg.x, y: msg.y, label: msg.label, color: msg.color, mode: msg.mode })
        this.cursors.set(msg.clientId, c)
        this.renderCursor(c)
        break
      }
      case 'cursor-leave':
        this.removeCursor(msg.clientId)
        break
      case 'draft':
        if (msg.kind === 'laser')
          this.laserPoints(msg.clientId, msg.style, msg.points, msg.start)
        else
          this.remoteDraft(msg.clientId, msg)
        break
      case 'draft-end': {
        this.laserEnd(msg.clientId)
        const d = this.drafts.get(msg.clientId)
        if (!d)
          return
        if (msg.strokeId && !this.drauu._hasStroke(msg.strokeId)) {
          // keep the preview until the committed stroke arrives
          d.waitFor = msg.strokeId
          d.timer = setTimeout(() => this.removeDraft(msg.clientId), DRAFT_END_TIMEOUT)
        }
        else {
          this.removeDraft(msg.clientId)
        }
        break
      }
    }
  }

  /** called when a stroke is added to the drawing */
  onStrokeAttached(id: string) {
    for (const [clientId, d] of this.drafts) {
      if (d.waitFor === id)
        this.removeDraft(clientId)
    }
  }

  private remoteDraft(clientId: string, msg: Extract<EphemeralMessage, { type: 'draft' }>) {
    let d = this.drafts.get(clientId)
    if (msg.start || !d || d.waitFor) {
      if (d)
        this.removeDraft(clientId)
      d = { kind: msg.kind as StrokeType, style: msg.style, points: [], node: null }
      this.drafts.set(clientId, d)
    }
    d.points = msg.replace ? msg.points : [...d.points, ...msg.points]
    d.style = msg.style
    const live = this.drauu.liveEl
    if (!live || !d.points.length)
      return
    const node = renderStroke({ type: d.kind, points: d.points, style: d.style })
    node.setAttribute('data-drauu-draft', clientId)
    if (d.node)
      d.node.replaceWith(node)
    else
      live.append(node)
    d.node = node
  }

  private removeDraft(clientId: string) {
    const d = this.drafts.get(clientId)
    if (!d)
      return
    clearTimeout(d.timer)
    d.node?.remove()
    this.drafts.delete(clientId)
  }

  // ---------- laser ----------

  /** add points to the laser trail of a client (local or remote) */
  laserPoints(clientId: string, style: StrokeStyle, points: Point[], start = false) {
    let laser = this.lasers.get(clientId)
    if (!laser || start) {
      laser?.node?.remove()
      laser = { style, points: [], node: null, ended: false }
      this.lasers.set(clientId, laser)
    }
    laser.ended = false
    laser.style = style
    const t = this.now
    for (const p of points)
      laser.points.push({ p, t })
    this.renderLaser(laser, t)
    this.animate()
  }

  laserEnd(clientId: string) {
    const laser = this.lasers.get(clientId)
    if (laser)
      laser.ended = true
  }

  private animate() {
    if (this.animating)
      return
    const win = this.drauu.el?.ownerDocument.defaultView
    if (!win)
      return
    // keep the window as `this`, a detached reference throws "Illegal invocation"
    const raf = (fn: FrameRequestCallback) => win.requestAnimationFrame(fn)
    this.animating = true
    const tick = () => {
      const now = this.now
      for (const [id, laser] of this.lasers) {
        this.renderLaser(laser, now)
        if (laser.ended && !laser.points.length) {
          laser.node?.remove()
          this.lasers.delete(id)
        }
      }
      if (this.lasers.size)
        raf(tick)
      else
        this.animating = false
    }
    raf(tick)
  }

  private renderLaser(laser: Laser, now: number) {
    const trail = this.laserTrail
    while (laser.points.length && laser.points[0].t < now - trail)
      laser.points.shift()

    const live = this.drauu.liveEl
    if (!live)
      return
    if (!laser.node) {
      laser.node = document.createElementNS(SVG_NS, 'g')
      laser.node.setAttribute('data-drauu-laser', '')
      laser.node.setAttribute('pointer-events', 'none')
      for (const [width, opacity] of [[3, 0.25], [1, 1]]) {
        const path = document.createElementNS(SVG_NS, 'path')
        path.setAttribute('fill', 'none')
        path.setAttribute('stroke-linecap', 'round')
        path.setAttribute('stroke-linejoin', 'round')
        path.dataset.width = `${width}`
        path.setAttribute('stroke-opacity', `${opacity}`)
        laser.node.append(path)
      }
    }
    if (laser.node.parentNode !== live)
      live.append(laser.node)

    const pts = laser.points.map(x => x.p)
    const precision = precisionFor(laser.style.size / 4)
    const d = pts.length === 1
      ? `M ${pts[0].x} ${pts[0].y} l 0 0`
      : smoothPath(pts, precision)
    // the whole trail fades as it gets older
    const age = laser.points.length ? (now - laser.points[0].t) / trail : 1
    laser.node.setAttribute('opacity', `${Math.max(0.2, 1 - age * 0.6)}`)
    for (const path of Array.from(laser.node.children) as SVGPathElement[]) {
      path.setAttribute('d', pts.length ? d : '')
      path.setAttribute('stroke', laser.style.color)
      path.setAttribute('stroke-width', `${laser.style.size * +path.dataset.width!}`)
    }
  }

  // ---------- cursors ----------

  private renderCursor(c: Cursor) {
    const overlay = this.drauu.overlayEl
    if (!overlay)
      return
    if (!c.node) {
      c.node = document.createElementNS(SVG_NS, 'g')
      c.node.setAttribute('data-drauu-cursor', '')
      c.node.setAttribute('pointer-events', 'none')
      const icon = document.createElementNS(SVG_NS, 'g')
      const text = document.createElementNS(SVG_NS, 'text')
      text.setAttribute('font-size', '12')
      text.setAttribute('font-family', 'system-ui, sans-serif')
      text.setAttribute('stroke', 'white')
      text.setAttribute('stroke-width', '3')
      text.setAttribute('paint-order', 'stroke')
      c.node.append(icon, text)
      overlay.append(c.node)
    }
    const [icon, text] = Array.from(c.node.children) as [SVGGElement, SVGTextElement]
    const color = c.color ?? '#333'
    // the same image as the client sees as its pointer (`options.cursor`)
    const style = configuredCursor(this.drauu.options.cursor, c.mode)
    const image = typeof style === 'object' ? style : null
    const markup = image ? image.svg : DEFAULT_ARROW
    if (c.icon !== markup) {
      c.icon = markup
      icon.innerHTML = markup
    }
    // `currentColor` in the image is the color of that client
    icon.style.color = color
    const hx = image?.x ?? 0
    const hy = image?.y ?? 0
    icon.setAttribute('transform', `translate(${-hx} ${-hy})`)
    const size = image ? cursorSize(image.svg) : { width: 14, height: 20 }
    text.setAttribute('x', `${Math.max(4, size.width - hx)}`)
    text.setAttribute('y', `${size.height - hy + 6}`)
    text.setAttribute('fill', color)
    text.textContent = c.label ?? ''
    const local = this.drauu._worldToLocal({ x: c.x, y: c.y })
    c.node.setAttribute('transform', `translate(${local.x} ${local.y})`)
  }

  private removeCursor(clientId: string) {
    this.cursors.get(clientId)?.node?.remove()
    this.cursors.delete(clientId)
  }

  /** cursors live in screen space: move them when the view changes */
  onViewportChanged() {
    for (const c of this.cursors.values())
      this.renderCursor(c)
  }

  // ---------- lifecycle ----------

  removePeer(clientId: string) {
    this.removeCursor(clientId)
    this.removeDraft(clientId)
    this.lasers.get(clientId)?.node?.remove()
    this.lasers.delete(clientId)
  }

  /** drop all rendered nodes (unmount); state is kept and re-rendered */
  detachNodes() {
    for (const d of this.drafts.values()) {
      d.node?.remove()
      d.node = null
    }
    for (const l of this.lasers.values()) {
      l.node?.remove()
      l.node = null
    }
    for (const c of this.cursors.values()) {
      c.node?.remove()
      c.node = null
    }
  }

  reset() {
    for (const id of [...this.cursors.keys(), ...this.drafts.keys(), ...this.lasers.keys()])
      this.removePeer(id)
    this.queue = []
  }
}
