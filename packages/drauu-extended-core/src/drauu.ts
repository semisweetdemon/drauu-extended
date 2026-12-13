import type { Bounds, Brush, ClientPoint, DrawingMode, EphemeralMessage, EventsMap, Operation, OperationBody, Options, Point, Snapshot, Stroke, StrokeDraft, Viewport } from './types'
import type { StrokeGeometry } from './utils/geometry'
import { createNanoEvents } from 'nanoevents'
import { cssCursor, localCursor } from './cursor'
import { createModels, EraserModel } from './models'
import { isValidOperation, isValidStroke, validateOperation } from './ops'
import { Presence } from './presence'
import { renderStroke } from './render'
import { guid } from './utils'
import { strokeGeometry } from './utils/geometry'
import { DEFAULT_VIEWPORT, ViewportController } from './viewport'

const SVG_NS = 'http://www.w3.org/2000/svg'
const LAYER_ATTR = 'data-drauu-layer'
const SEEN_LIMIT = 5000

interface HistoryEntry {
  forward: OperationBody
  backward: OperationBody
  /** id of the operation this entry was sent as */
  opId?: string
}

interface PendingOperation {
  op: Operation
  /** how to take it back, `null` when it changed nothing locally */
  inverse: OperationBody | null
}

function compareStrokes(a: Stroke, b: Stroke) {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

function cloneStroke(s: Stroke): Stroke {
  return JSON.parse(JSON.stringify(s))
}

export class Drauu {
  /** The SVG element drauu is mounted to */
  el: SVGSVGElement | null = null
  /**
   * Group with the viewport transform; everything inside is in world units.
   * @internal
   */
  layer: SVGGElement | null = null
  /**
   * Committed strokes and the local preview, inside `layer`.
   * @internal
   */
  strokesEl: SVGGElement | null = null
  /**
   * Remote strokes in progress, lasers, eraser cursor; inside `layer`.
   * @internal
   */
  liveEl: SVGGElement | null = null
  /**
   * Screen-space overlay above `layer` (cursors of others).
   * @internal
   */
  overlayEl: SVGGElement | null = null
  /** @internal */
  shiftPressed = false
  /** @internal */
  altPressed = false

  private _svgPoint: DOMPoint | null = null
  private _drawing = false

  private _emitter = createNanoEvents<EventsMap>()
  private _originalPointerId: number | null = null
  private _models = createModels(this)
  private _currentNode: SVGElement | undefined
  private _history: HistoryEntry[] = []
  private _historyIndex = 0
  private _disposables: (() => void)[] = []
  private _viewport: ViewportController

  /** strokes in stacking order */
  private _strokes: Stroke[] = []
  private _byId = new Map<string, Stroke>()
  private _nodes = new Map<string, SVGElement>()
  private _geometryCache = new Map<string, StrokeGeometry>()
  private _seen = new Set<string>()
  /** CSS cursor drauu set on `el`, `null` when it leaves the cursor alone */
  private _appliedCursor: string | null = null
  /** local operations not confirmed by the server yet (`session.serverOrder`) */
  private _pending: PendingOperation[] = []
  private _uid = guid().slice(0, 8)
  private _presence = new Presence(this)
  /** pointer is over the event target */
  private _hovered = false

  constructor(public options: Options = {}) {
    if (!this.options.brush)
      this.options.brush = { color: 'black', size: 3, mode: 'stylus' }
    // nested groups always exist, so they can be changed at runtime
    this.options.session = { ...this.options.session }
    this.options.presence = { ...this.options.presence }
    this.options.viewport = { ...this.options.viewport }
    if (!this.options.session.clientId)
      this.options.session.clientId = guid()
    this._viewport = new ViewportController(this)
    if (options.el)
      this.mount(options.el, options.eventTarget, options.window)
  }


  /** @internal */
  get model() {
    return this._models[this.mode]
  }

  /** Whether a stroke is being drawn right now */
  get drawing() {
    return this._drawing
  }

  get mounted() {
    return !!this.el
  }

  get mode() {
    return this.options.brush!.mode || 'stylus'
  }

  set mode(v: DrawingMode) {
    // finish with the current tool first: a new model never saw the
    // pointerdown, and the eraser has to send what it already erased
    this._abortDrawing()
    const unselected = this._models[this.mode]
    unselected.onUnselected()

    this.options.brush!.mode = v
    this.model.onSelected()
    this._updateCursor()
    this._presence.refreshCursor()
  }

  /**
   * Show the cursor of the current tool (`options.cursor`).
   * Called on mode changes and on hover, so brush color and eraser size follow.
   */
  private _updateCursor() {
    if (!this.el)
      return
    const style = localCursor(this.options.cursor, this.brush)
    if (!style && this._appliedCursor === null)
      return // never touched: leave the app's own cursor
    const css = style ? cssCursor(style, this.brush.color) : ''
    if (css === (this._appliedCursor ?? ''))
      return
    this._appliedCursor = style ? css : null
    this._viewport.setBaseCursor(css)
  }

  get brush() {
    return this.options.brush!
  }

  set brush(v: Brush) {
    this.options.brush = v
  }

  private resolveSelector<T>(selector: string | T | null | undefined): T | null {
    if (typeof selector === 'string')
      return document.querySelector(selector) as unknown as T
    else
      return selector || null
  }

  mount(el: string | SVGSVGElement, eventEl?: string | Element, listenWindow: Window = window) {
    if (this.el)
      throw new Error('[drauu] already mounted, unmount previous target first')

    this.el = this.resolveSelector(el)

    if (!this.el)
      throw new Error('[drauu] target element not found')
    if (this.el.tagName.toLocaleLowerCase() !== 'svg')
      throw new Error('[drauu] can only mount to a SVG element')
    if (!this.el.createSVGPoint)
      throw new Error('[drauu] SVG element must be create by document.createElementNS(\'http://www.w3.org/2000/svg\', \'svg\')')

    this._svgPoint = this.el.createSVGPoint()

    // move existing content into the viewport layer
    const layer = this.el.ownerDocument.createElementNS(SVG_NS, 'g')
    layer.setAttribute(LAYER_ATTR, '')
    layer.append(...Array.from(this.el.childNodes))
    const group = (name: string) => {
      const g = this.el!.ownerDocument.createElementNS(SVG_NS, 'g')
      g.setAttribute(`data-drauu-${name}`, '')
      return g
    }
    this.strokesEl = group('strokes')
    this.liveEl = group('live')
    this.overlayEl = group('overlay')
    this.overlayEl.setAttribute('pointer-events', 'none')
    layer.append(this.strokesEl, this.liveEl)
    this.el.append(layer, this.overlayEl)
    this.layer = layer
    this._viewport.apply()
    for (const stroke of this._strokes)
      this._renderNode(stroke)

    const target: SVGSVGElement = this.resolveSelector(eventEl as any) || this.el!

    const start = this.eventStart.bind(this)
    const move = this.eventMove.bind(this)
    const end = this.eventEnd.bind(this)
    const keyboard = this.eventKeyboard.bind(this)
    const touchMove = this.touchMove.bind(this)
    const wheel = (e: WheelEvent) => this._viewport.handleWheel(e)
    const hover = (e: PointerEvent) => {
      this._updateCursor()
      if (this._presence.active)
        this._presence.sendCursor(this.clientToWorld(e))
    }
    const enter = () => {
      this._hovered = true
    }
    const leave = () => {
      this._hovered = false
      this._presence.sendCursorLeave()
    }
    // keyup never arrives when the window loses focus with a key held
    const blur = () => this._releaseKeys()

    target.addEventListener('pointerdown', start, { passive: false })
    listenWindow.addEventListener('pointermove', move, { passive: false })
    listenWindow.addEventListener('pointerup', end, { passive: false })
    listenWindow.addEventListener('pointercancel', end, { passive: false })
    listenWindow.addEventListener('keydown', keyboard, false)
    listenWindow.addEventListener('keyup', keyboard, false)
    listenWindow.addEventListener('touchmove', touchMove, { passive: false })
    target.addEventListener('wheel', wheel as EventListener, { passive: false })
    target.addEventListener('pointermove', hover as EventListener)
    target.addEventListener('pointerenter', enter)
    target.addEventListener('pointerleave', leave)
    listenWindow.addEventListener('blur', blur)

    this._disposables.push(() => {
      target.removeEventListener('pointermove', hover as EventListener)
      target.removeEventListener('pointerenter', enter)
      target.removeEventListener('pointerleave', leave)
      listenWindow.removeEventListener('blur', blur)
      target.removeEventListener('pointerdown', start)
      listenWindow.removeEventListener('pointermove', move)
      listenWindow.removeEventListener('pointerup', end)
      listenWindow.removeEventListener('pointercancel', end)
      listenWindow.removeEventListener('keydown', keyboard, false)
      listenWindow.removeEventListener('keyup', keyboard, false)
      listenWindow.removeEventListener('touchmove', touchMove)
      target.removeEventListener('wheel', wheel as EventListener)
    })

    this._appliedCursor = null
    this._updateCursor()
    this._emitter.emit('mounted')
  }

  unmount() {
    this._disposables.forEach(fn => fn())
    this._disposables.length = 0
    this._abortDrawing()
    this._releaseKeys()
    this._hovered = false
    this._viewport.reset()
    // the strokes stay in memory and are rendered again on the next mount
    this._nodes.forEach(node => node.remove())
    this._nodes.clear()
    this._presence.detachNodes()
    this.strokesEl?.remove()
    this.liveEl?.remove()
    this.overlayEl?.remove()
    if (this.el && this.layer) {
      // unwrap the layer, leaving foreign content in place
      this.layer.removeAttribute('transform')
      this.layer.replaceWith(...Array.from(this.layer.childNodes))
    }
    this.strokesEl = null
    this.liveEl = null
    this.overlayEl = null
    this.layer = null
    this.el = null

    this._emitter.emit('unmounted')
  }

  on<K extends keyof EventsMap>(type: K, fn: EventsMap[K]) {
    return this._emitter.on(type, fn)
  }

  /**
   * Undo the last own change. Changes of other clients are never undone.
   * The undo itself is sent to others as a new operation.
   */
  undo() {
    if (this.drawing || this.readonly)
      return false
    while (this.canUndo()) {
      const index = this._historyIndex - 1
      const applied = this._applyStep(this._history[index].backward)
      if (applied) {
        this._historyIndex = index
        this._emitLocal(applied)
        this._emitter.emit('changed')
        return true
      }
      // others changed these strokes since: the step no longer applies
      this._history.splice(index, 1)
      this._historyIndex = index
    }
    this._emitter.emit('changed')
    return false
  }

  redo() {
    if (this.drawing || this.readonly)
      return false
    while (this.canRedo()) {
      const index = this._historyIndex
      const applied = this._applyStep(this._history[index].forward)
      if (applied) {
        this._historyIndex = index + 1
        this._emitLocal(applied)
        this._emitter.emit('changed')
        return true
      }
      this._history.splice(index, 1)
    }
    this._emitter.emit('changed')
    return false
  }

  /**
   * Apply an undo / redo step, unless it conflicts with the current state:
   * a `replace` whose strokes are gone would bring back what others erased
   * (the applied operation lists only the strokes that still exist, so the
   * server could not tell). A step that changes nothing is skipped too.
   */
  private _applyStep(body: OperationBody) {
    if (!validateOperation(body, id => this._byId.has(id)))
      return null
    return this._applyBody(body)
  }

  canRedo() {
    return this._historyIndex < this._history.length
  }

  canUndo() {
    return this._historyIndex > 0
  }

  private eventMove(event: PointerEvent) {
    if (this._viewport.handleMove(event)) {
      event.preventDefault()
      return
    }
    if (!this.acceptsInput(event) || !this.drawing)
      return

    if (this.model._eventMove(event)) {
      event.stopPropagation()
      event.preventDefault()
      this._updatePreview()
      this._live(false)
      this._emitter.emit('changed')
    }
  }

  private eventStart(event: PointerEvent) {
    const handled = this._viewport.handleDown(event)
    if (handled === 'consumed') {
      event.stopPropagation()
      event.preventDefault()
      return
    }
    if (handled === 'ignored' || this.mode === 'pan' || !this.acceptsInput(event) || !this.acceptsStart(event))
      return
    if (this.readonly && this.mode !== 'laser')
      return
    event.stopPropagation()
    event.preventDefault()
    if (this._currentNode)
      this.cancel()
    this._drawing = true
    this._originalPointerId = event.pointerId
    this._emitter.emit('start')
    this.model._eventDown(event)
    this._updatePreview()
    this._live(true)
    this._emitter.emit('changed')
  }

  private eventEnd(event: PointerEvent) {
    if (this._viewport.handleUp(event))
      return
    if (!this.acceptsInput(event) || !this.drawing)
      return
    this._finishStroke(event)
    this._drawing = false
    this._emitter.emit('end')
    this._emitter.emit('changed')
    this._originalPointerId = null
  }

  private touchMove(event: TouchEvent) {
    const touches = Array.from(event.touches)
    /**
     * If you use an apple pencil on iPadOS and have "Scribble" enabled, you need to cancel the move event,
     * otherwise drauu will only register every second stroke.
     */
    if (touches.some(touch => touch.touchType === 'stylus' && touch.identifier === this._originalPointerId)) {
      event.preventDefault()
    }
  }

  private acceptsInput(event: PointerEvent) {
    return (!this.options.acceptsInputTypes || this.options.acceptsInputTypes.includes(event.pointerType as any))
      && !(this._originalPointerId !== null && this._originalPointerId !== event.pointerId)
  }

  private acceptsStart(event: PointerEvent) {
    const buttons = this.options.acceptsButtons ?? [0]
    if (!buttons.includes(event.button))
      return false
    return this.options.shouldAcceptInput?.(event) ?? true
  }

  /** Forget held modifier keys and Space, e.g. when the window loses focus. */
  private _releaseKeys() {
    this._viewport.releaseKeys()
    if (!this.shiftPressed && !this.altPressed)
      return
    this.shiftPressed = false
    this.altPressed = false
    if (this.drawing && this.model.point && this.model.onMove(this.model.point)) {
      this._updatePreview()
      this._live(false)
      this._emitter.emit('changed')
    }
  }

  /** @internal */
  get _isHovered() {
    return this._hovered
  }

  private eventKeyboard(event: KeyboardEvent) {
    this._viewport.handleKey(event)
    if (this.shiftPressed === event.shiftKey && this.altPressed === event.altKey)
      return
    this.shiftPressed = event.shiftKey
    this.altPressed = event.altKey
    // redraw
    if (this.drawing && this.model.point) {
      if (this.model.onMove(this.model.point)) {
        this._updatePreview()
        this._live(false)
        this._emitter.emit('changed')
      }
    }
  }

  // ---------- strokes & session ----------

  get clientId(): string {
    return this.options.session!.clientId!
  }

  /**
   * Whether this client may clear the whole canvas (see `session.master`).
   * Can be changed at runtime, e.g. when the master role is handed over.
   */
  get isMaster() {
    return this.options.session!.master !== false
  }

  set isMaster(v: boolean) {
    this.options.session!.master = v
  }

  /**
   * All strokes in stacking order (copies).
   */
  getStrokes(): Stroke[] {
    return this._strokes.map(cloneStroke)
  }

  getStroke(id: string): Stroke | undefined {
    const s = this._byId.get(id)
    return s && cloneStroke(s)
  }

  /**
   * Whether the eraser may touch this stroke (see `session.eraseOthers`).
   */
  canErase(stroke: Stroke) {
    return this.options.session!.eraseOthers !== false || stroke.clientId === this.clientId
  }

  /**
   * Clear the canvas.
   * - `'all'`: every stroke, only for the master.
   * - `'own'`: only strokes of this client.
   *
   * Defaults to `'all'` for the master and `'own'` for others.
   * The master can undo a clear; for other clients a `clear` operation
   * also drops their undo history.
   *
   * @returns whether anything was done
   */
  clear(scope: 'all' | 'own' = this.isMaster ? 'all' : 'own') {
    if (this.readonly)
      return false
    this._abortDrawing()
    if (scope === 'all') {
      if (!this.isMaster)
        return false
      if (!this._strokes.length)
        return false
      this._commitLocal({ type: 'clear' })
    }
    else {
      const ids = this._strokes.filter(s => s.clientId === this.clientId).map(s => s.id)
      if (!ids.length)
        return false
      this._commitLocal({ type: 'remove', ids })
    }
    this._emitter.emit('changed')
    return true
  }

  /**
   * Apply an operation received from another client.
   * It is not added to the local undo history and not emitted again.
   * Duplicates (same `id`) are ignored.
   *
   * @returns whether the operation was applied
   */
  applyOperation(op: Operation) {
    // operations come from the network: a malformed one would fail halfway
    if (!isValidOperation(op))
      return false
    // with `serverOrder` the server echoes our own operations as confirmation
    const pendingIndex = this._pending.findIndex(p => p.op.id === op.id)
    if (pendingIndex >= 0) {
      this._pending.splice(pendingIndex, 1)
      return true
    }
    if (this._seen.has(op.id))
      return false
    this._markSeen(op.id)
    if (op.type === 'clear') {
      // history refers to strokes that no longer exist
      this._history.length = 0
      this._historyIndex = 0
    }
    const applied = this._pending.length
      ? this._rebase(() => !!this._applyBody(op))
      : !!this._applyBody(op)
    if (!applied)
      return false
    this._emitter.emit('changed')
    return true
  }

  /**
   * The server rejected a local operation (`session.serverOrder`):
   * take back its effect and drop it from the undo history.
   * Emits `rejected`.
   *
   * @returns whether the operation was still waiting for confirmation
   */
  rejectOperation(id: string) {
    if (!this._pending.some(p => p.op.id === id))
      return false
    this._rebase(() => true, id)
    this._emitter.emit('changed')
    return true
  }

  /**
   * Take back unconfirmed local operations, run `apply`, then put them
   * back on top; those that no longer fit (or `drop`) are rejected.
   */
  private _rebase<T>(apply: () => T, drop?: string): T {
    const pending = this._pending
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].inverse)
        this._applyBody(pending[i].inverse!)
    }
    const result = apply()
    this._pending = []
    for (const { op } of pending) {
      if (op.id === drop || !validateOperation(op, id => this._byId.has(id))) {
        this._dropHistory(op.id)
        this._emitter.emit('rejected', JSON.parse(JSON.stringify(op)))
        continue
      }
      const applied = this._applyBody(op)
      this._pending.push({ op, inverse: applied && this._inverse(applied.body, applied.removed) })
    }
    return result
  }

  /** Forget the undo step of a rejected operation. */
  private _dropHistory(opId: string) {
    const index = this._history.findIndex(e => e.opId === opId)
    if (index < 0) {
      // an undo / redo was rejected: the history no longer matches the state
      this._history.length = 0
      this._historyIndex = 0
      return
    }
    this._history.splice(index, 1)
    if (index < this._historyIndex)
      this._historyIndex--
  }

  /**
   * Snapshot of all strokes, e.g. to store the session
   * or to send the current state to a client that joins.
   */
  serialize(): Snapshot {
    return { version: 1, strokes: this.getStrokes() }
  }

  /**
   * Replace all strokes with a snapshot (from `serialize`, object or JSON).
   * Resets the undo history and emits no operation.
   */
  deserialize(snapshot: Snapshot | string) {
    const data: Snapshot = typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot
    if (!data || data.version !== 1 || !Array.isArray(data.strokes))
      throw new Error('[drauu] unsupported snapshot')
    if (!data.strokes.every(isValidStroke))
      throw new Error('[drauu] invalid stroke in snapshot')
    this.cancel()
    for (const s of [...this._strokes])
      this._detach(s.id)
    for (const s of data.strokes)
      this._attach(cloneStroke(s))
    this._pending = []
    this._history.length = 0
    this._historyIndex = 0
    this._emitter.emit('changed')
  }

  /**
   * SVG markup of the drawing in world coordinates
   * (the viewport is not included), e.g. for export.
   * Empty when not mounted.
   */
  dump() {
    return this.strokesEl?.innerHTML ?? ''
  }

  // ---------- readonly & ephemeral ----------

  /**
   * View only, see `Options.readonly`. Switching it on drops a stroke
   * being drawn.
   */
  get readonly() {
    return !!this.options.readonly
  }

  set readonly(v: boolean) {
    this.options.readonly = v
    if (v && this.drawing && this.mode !== 'laser')
      this._abortDrawing()
  }

  /**
   * Apply a message from another client's `ephemeral` event:
   * its cursor, the stroke it is drawing, its laser pointer.
   */
  applyEphemeral(message: EphemeralMessage) {
    this._presence.receive(message)
  }

  /**
   * Remove everything shown for a client (cursor, stroke in progress,
   * laser), e.g. when it disconnects. Its strokes stay.
   */
  removePeer(clientId: string) {
    this._presence.removePeer(clientId)
  }

  /**
   * Send what is being drawn right now through the ephemeral channel.
   */
  private _live(start: boolean) {
    if (this.mode === 'laser') {
      const style = this.model.style()
      this._presence.laserPoints(this.clientId, style, [this.model.point], start)
      this._presence.sendDraft('laser', style, [this.model.point], false, start)
      return
    }
    if (this.model instanceof EraserModel || !this._presence.active)
      return
    const draft = this.model.draft()
    if (!draft)
      return
    // freehand strokes stream new points, shapes resend their two corners
    const append = draft.type === 'stylus' || draft.type === 'draw'
    const points = append && !start ? [this.model.point] : draft.points
    this._presence.sendDraft(draft.type, draft.style, points, !append, start)
  }

  /**
   * @internal
   */
  _hasListeners(event: keyof EventsMap) {
    return !!(this._emitter.events[event]?.length)
  }

  /**
   * @internal
   */
  _emitEphemeral(message: EphemeralMessage) {
    this._emitter.emit('ephemeral', message)
  }

  /**
   * @internal
   */
  _hasStroke(id: string) {
    return this._byId.has(id)
  }

  /**
   * @internal
   */
  _worldToLocal(point: Point): Point {
    return this._viewport.worldToLocal(point)
  }

  /**
   * Drop the stroke being drawn.
   */
  cancel() {
    if (this.drawing && this.mode === 'laser') {
      this._presence.laserEnd(this.clientId)
      this._presence.sendDraftEnd()
    }
    else if (this.drawing && !(this.model instanceof EraserModel) && this._currentNode) {
      this._presence.sendDraftEnd()
    }
    if (this.drawing && this.model instanceof EraserModel) {
      // the eraser already changed strokes: keep them consistent
      this.model.onEnd()
      const change = this.model._takeChange()
      if (change)
        this._record(change.body, change.inverse)
    }
    if (this._currentNode) {
      this._currentNode.remove()
      this._currentNode = undefined
      this._emitter.emit('canceled')
    }
  }

  private _updatePreview() {
    if (!this.strokesEl)
      return
    const draft = this.model.draft()
    if (!draft) {
      this._currentNode?.remove()
      this._currentNode = undefined
      return
    }
    const node = renderStroke(draft, { id: `${this._uid}-preview` })
    node.removeAttribute('data-id')
    if (this._currentNode)
      this._currentNode.replaceWith(node)
    else
      this.strokesEl.append(node)
    this._currentNode = node
  }

  private _finishStroke(event: PointerEvent) {
    if (this.mode === 'laser') {
      this.model._eventUp(event)
      this._presence.laserEnd(this.clientId)
      this._presence.sendDraftEnd()
      return
    }
    if (this.model instanceof EraserModel) {
      this.model._eventUp(event)
      const change = this.model._takeChange()
      if (change)
        this._record(change.body, change.inverse)
      return
    }

    const draft = this.model._eventUp(event)
    this._currentNode?.remove()
    this._currentNode = undefined
    if (!draft) {
      this._presence.sendDraftEnd()
      this._emitter.emit('canceled')
      return
    }
    const stroke = this._createStroke(draft)
    this._presence.sendDraftEnd(stroke.id)
    this._commitLocal({ type: 'add', strokes: [stroke] })
    this._emitter.emit('committed', this._nodes.get(stroke.id), cloneStroke(stroke))
  }

  private _createStroke(draft: StrokeDraft): Stroke {
    const stroke: Stroke = {
      id: guid(),
      type: draft.type,
      points: draft.points,
      style: JSON.parse(JSON.stringify(draft.style)),
      clientId: this.clientId,
      createdAt: Date.now(),
    }
    const meta = this.options.session!.meta
    if (meta)
      stroke.meta = { ...meta }
    return stroke
  }

  /**
   * Apply a local change, record it for undo and emit it.
   */
  private _commitLocal(body: OperationBody) {
    const result = this._applyBody(body)
    if (!result)
      return
    this._record(result.body, this._inverse(result.body, result.removed))
  }

  /**
   * Record a change that is already applied (eraser).
   */
  private _record(body: OperationBody, inverse: OperationBody) {
    this._history.length = this._historyIndex
    this._history.push({ forward: body, backward: inverse, opId: this._emitLocal({ body, removed: [] }, inverse)?.id })
    this._historyIndex++
  }

  /**
   * Send an applied local change to others.
   * @param applied the change as applied, from `_applyBody`
   * @param inverse how to take it back, computed from `applied` when omitted
   */
  private _emitLocal(applied: { body: OperationBody, removed: Stroke[] } | null, inverse?: OperationBody) {
    if (!applied)
      return null
    const op = { ...JSON.parse(JSON.stringify(applied.body)), id: guid(), clientId: this.clientId, time: Date.now() } as Operation
    this._markSeen(op.id)
    if (this.options.session!.serverOrder)
      this._pending.push({ op, inverse: inverse ?? this._inverse(applied.body, applied.removed) })
    this._emitter.emit('operation', op)
    return op
  }

  private _markSeen(id: string) {
    this._seen.add(id)
    if (this._seen.size > SEEN_LIMIT)
      this._seen.delete(this._seen.values().next().value!)
  }

  /**
   * Apply an operation to the state and DOM.
   * @returns what actually changed (missing strokes skipped) and the
   *   removed strokes, or `null` when nothing changed
   */
  private _applyBody(body: OperationBody): { body: OperationBody, removed: Stroke[] } | null {
    switch (body.type) {
      case 'add': {
        const strokes = body.strokes.filter(s => this._attach(cloneStroke(s)))
        return strokes.length ? { body: { type: 'add', strokes }, removed: [] } : null
      }
      case 'remove': {
        const removed = this._detachAll(body.ids)
        return removed.length ? { body: { type: 'remove', ids: removed.map(s => s.id) }, removed } : null
      }
      case 'replace': {
        const removed = this._detachAll(body.remove)
        const added = body.add.filter(s => this._attach(cloneStroke(s)))
        if (!removed.length && !added.length)
          return null
        return { body: { type: 'replace', remove: removed.map(s => s.id), add: added }, removed }
      }
      case 'clear': {
        const removed = this._detachAll(this._strokes.map(s => s.id))
        return removed.length ? { body: { type: 'clear' }, removed } : null
      }
    }
  }

  private _detachAll(ids: string[]) {
    return ids.map(id => this._detach(id)).filter((s): s is Stroke => !!s)
  }

  private _inverse(body: OperationBody, removed: Stroke[]): OperationBody {
    switch (body.type) {
      case 'add':
        return { type: 'remove', ids: body.strokes.map(s => s.id) }
      case 'remove':
      case 'clear':
        return { type: 'add', strokes: removed }
      case 'replace':
        return { type: 'replace', remove: body.add.map(s => s.id), add: removed }
    }
  }

  /**
   * Insert a stroke into the state and DOM (no operation).
   *
   * @internal
   */
  _attach(stroke: Stroke) {
    if (this._byId.has(stroke.id))
      return false
    // binary search for the stacking position
    let lo = 0
    let hi = this._strokes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (compareStrokes(this._strokes[mid], stroke) < 0)
        lo = mid + 1
      else
        hi = mid
    }
    this._strokes.splice(lo, 0, stroke)
    this._byId.set(stroke.id, stroke)
    this._renderNode(stroke, this._strokes[lo + 1])
    this._presence.onStrokeAttached(stroke.id)
    return true
  }

  /**
   * Remove a stroke from the state and DOM (no operation).
   *
   * @internal
   */
  _detach(id: string): Stroke | null {
    const stroke = this._byId.get(id)
    if (!stroke)
      return null
    this._byId.delete(id)
    this._strokes.splice(this._strokes.indexOf(stroke), 1)
    this._geometryCache.delete(id)
    this._nodes.get(id)?.remove()
    this._nodes.delete(id)
    return stroke
  }

  /**
   * Live strokes, for tools. Do not mutate.
   *
   * @internal
   */
  _strokesSnapshot(): readonly Stroke[] {
    return this._strokes.slice()
  }

  /**
   * @internal
   */
  _geometry(stroke: Stroke): StrokeGeometry {
    let geo = this._geometryCache.get(stroke.id)
    if (!geo) {
      geo = strokeGeometry(stroke)
      this._geometryCache.set(stroke.id, geo)
    }
    return geo
  }

  private _renderNode(stroke: Stroke, next?: Stroke) {
    if (!this.strokesEl)
      return
    const node = renderStroke(stroke, { id: stroke.id })
    // markers need unique ids when two instances show the same strokes
    const marker = node.querySelector('marker')
    if (marker) {
      const markerId = `${this._uid}-${marker.id}`
      marker.id = markerId
      node.querySelector('[marker-end]')?.setAttribute('marker-end', `url(#${markerId})`)
    }
    const before = next && this._nodes.get(next.id)
    if (before)
      before.before(node)
    else if (this._currentNode && this._currentNode.parentNode === this.strokesEl)
      this._currentNode.before(node)
    else
      this.strokesEl.append(node)
    this._nodes.set(stroke.id, node)
  }

  // ---------- viewport ----------

  /**
   * Current pan / zoom state: `local = world * zoom + (x, y)`.
   */
  get viewport(): Viewport {
    return this._viewport.state
  }

  /**
   * Whether a pan or pinch gesture is in progress.
   */
  get panning() {
    return this._viewport.panning
  }

  setViewport(v: Partial<Viewport>) {
    this._viewport.set(v)
  }

  resetViewport() {
    this._viewport.set(DEFAULT_VIEWPORT)
  }

  /**
   * Set the zoom level, keeping `origin` fixed on the screen: a pointer
   * event or `{ clientX, clientY }`. Defaults to the center of the SVG element.
   */
  zoomTo(zoom: number, origin?: ClientPoint) {
    this._viewport.zoomAtLocal(zoom, this._clientToLocal(origin ?? this._clientCenter()))
  }

  /**
   * Multiply the zoom level by `factor`, see `zoomTo`.
   */
  zoomBy(factor: number, origin?: ClientPoint) {
    this.zoomTo(this._viewport.state.zoom * factor, origin)
  }

  /**
   * Move the canvas by a distance in screen pixels.
   */
  panBy(dx: number, dy: number) {
    this._viewport.panByClient(dx, dy)
  }

  /**
   * Center the view on a world point, optionally changing the zoom.
   */
  centerOn(point: Point, zoom = this._viewport.state.zoom) {
    const z = this._viewport.clampZoom(zoom)
    const center = this._clientToLocal(this._clientCenter())
    this._viewport.set({ zoom: z, x: center.x - point.x * z, y: center.y - point.y * z })
  }

  /**
   * Bounding box of all strokes in world coordinates,
   * `null` when the drawing is empty or not mounted.
   */
  getBounds(): Bounds | null {
    if (!this.strokesEl || !this._strokes.length)
      return null
    try {
      const { x, y, width, height } = this.strokesEl.getBBox()
      return { x, y, width, height }
    }
    catch {
      return null
    }
  }

  /**
   * Fit the whole drawing into the view.
   */
  zoomToFit(padding = 20) {
    if (!this.el)
      return
    const box = this.getBounds()
    if (!box)
      return this.resetViewport()
    const rect = this.el.getBoundingClientRect()
    const a = this._clientToLocal({ clientX: rect.left + padding, clientY: rect.top + padding })
    const b = this._clientToLocal({ clientX: rect.right - padding, clientY: rect.bottom - padding })
    const zoom = Math.min(
      Math.abs(b.x - a.x) / (box.width || 1),
      Math.abs(b.y - a.y) / (box.height || 1),
    )
    this.centerOn({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, zoom)
  }

  /**
   * Convert client (screen) coordinates to world coordinates.
   */
  clientToWorld(point: ClientPoint): Point {
    return this._viewport.localToWorld(this._clientToLocal(point))
  }

  /**
   * Convert world coordinates to client (screen) coordinates.
   */
  worldToClient(point: Point): ClientPoint {
    const p = this._localToClient(this._viewport.worldToLocal(point))
    return { clientX: p.x, clientY: p.y }
  }

  /**
   * World units per screen pixel at the current view
   * (accounts for the viewport, `viewBox`, CSS transforms and scale options).
   */
  worldUnitsPerPixel() {
    if (!this.el)
      return 1
    const a = this.clientToWorld({ clientX: 0, clientY: 0 })
    const b = this.clientToWorld({ clientX: 1, clientY: 0 })
    const d = Math.hypot(b.x - a.x, b.y - a.y)
    return Number.isFinite(d) && d > 0 ? d : 1
  }

  /**
   * Pointer id of the current stroke.
   *
   * @internal
   */
  get _strokePointerId() {
    return this.drawing ? this._originalPointerId : null
  }

  /**
   * @internal
   */
  _emitViewportChanged(viewport: Viewport) {
    this._presence.onViewportChanged()
    this._emitter.emit('viewportChanged', viewport)
  }

  /**
   * Stop the current stroke, e.g. when a pinch gesture starts.
   * The eraser keeps what was erased so far, other tools discard the stroke.
   *
   * @internal
   */
  _abortDrawing() {
    if (!this.drawing)
      return
    this.cancel()
    this._drawing = false
    this._originalPointerId = null
    this._emitter.emit('end')
    this._emitter.emit('changed')
  }

  /**
   * Client coordinates -> local coordinates of the SVG element
   * (before the viewport transform).
   *
   * @internal
   */
  _clientToLocal(point: ClientPoint): Point {
    const el = this.el!
    const cssZoom = this.options.cssZoom ?? 1
    const scale = this.options.coordinateScale ?? 1
    const offset = this.options.offset ?? { x: 0, y: 0 }

    if (this.options.coordinateTransform === false) {
      const rect = el.getBoundingClientRect()
      const win = el.ownerDocument.defaultView
      const pageX = point.clientX + (win?.scrollX ?? 0)
      const pageY = point.clientY + (win?.scrollY ?? 0)
      return {
        x: (pageX / cssZoom - rect.left + offset.x) * scale,
        y: (pageY / cssZoom - rect.top + offset.y) * scale,
      }
    }

    const p = this._svgPoint!
    p.x = point.clientX / cssZoom + offset.x
    p.y = point.clientY / cssZoom + offset.y
    const loc = p.matrixTransform(el.getScreenCTM()?.inverse())
    return { x: loc.x * scale, y: loc.y * scale }
  }

  private _localToClient(point: Point): Point {
    const el = this.el!
    const cssZoom = this.options.cssZoom ?? 1
    const scale = this.options.coordinateScale ?? 1
    const offset = this.options.offset ?? { x: 0, y: 0 }

    if (this.options.coordinateTransform === false) {
      const rect = el.getBoundingClientRect()
      const win = el.ownerDocument.defaultView
      return {
        x: (point.x / scale - offset.x + rect.left) * cssZoom - (win?.scrollX ?? 0),
        y: (point.y / scale - offset.y + rect.top) * cssZoom - (win?.scrollY ?? 0),
      }
    }

    const p = this._svgPoint!
    p.x = point.x / scale
    p.y = point.y / scale
    const loc = p.matrixTransform(el.getScreenCTM() ?? undefined)
    return { x: (loc.x - offset.x) * cssZoom, y: (loc.y - offset.y) * cssZoom }
  }

  private _clientCenter(): ClientPoint {
    const rect = this.el!.getBoundingClientRect()
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }
  }
}

export function createDrauu(options?: Options) {
  return new Drauu(options)
}
