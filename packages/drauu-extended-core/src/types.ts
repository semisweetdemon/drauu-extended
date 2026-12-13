import type { StrokeOptions } from 'perfect-freehand'

/**
 * - `pan`: hand tool, dragging with the primary button moves the canvas.
 * - `laser`: laser pointer, a trail that fades and is never stored;
 *   shown to others through the ephemeral channel.
 */
export type DrawingMode = 'draw' | 'stylus' | 'line' | 'rectangle' | 'ellipse' | 'eraseLine' | 'pan' | 'laser'

export interface Brush {
  /**
   * Current tool. Change it with `drauu.mode` rather than here,
   * so a stroke in progress is finished first.
   *
   * @default 'stylus'
   */
  mode?: DrawingMode

  /**
   * Stroke color
   */
  color: string

  /**
   * Stroke width
   */
  size: number

  /**
   * Color filled, only works in `rectangle` and `ellipse` mode.
   * @default 'transparent'
   */
  fill?: string

  /**
   * Pattern of dashes, set to `undefined` for solid line.
   * @see https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dasharray
   */
  dasharray?: string

  /**
   * Corner radius of the rectangle.
   * Works only in `rectangle` mode.
   *
   * @default 0
   */
  cornerRadius?: number

  /**
   * Show an arrow at the end of the line.
   * Works only in `draw` and `line` mode.
   *
   * @default false
   */
  arrowEnd?: boolean

  /**
   * Unit of `size`, `cornerRadius`, `dasharray` and lengths in `stylusOptions`.
   * - `'world'`: drawing units, strokes scale together with the zoom.
   * - `'screen'`: screen pixels at the moment the stroke starts; the stroke
   *   is then stored in world units and scales with the zoom afterwards.
   *   Use it when the zoom range is wide (e.g. maps), so a stroke always
   *   looks the same width while drawing.
   *
   * @default 'world'
   */
  sizeUnit?: 'world' | 'screen'

  /**
   * Options for 'perfect-freehand'
   */
  stylusOptions?: StrokeOptions

  /**
   * Eraser behaviour in `eraseLine` mode.
   * - `'stroke'`: removes every stroke it touches as a whole.
   * - `'partial'`: cuts away only the touched parts; a stroke may be split
   *   into several. Filled shapes are always removed as a whole.
   *
   * @default 'stroke'
   */
  eraserMode?: 'stroke' | 'partial'

  /**
   * Eraser diameter in screen pixels.
   *
   * @default 16
   */
  eraserSize?: number
}

// ---------- data model ----------

export type StrokeType = 'stylus' | 'draw' | 'line' | 'rectangle' | 'ellipse' | 'polyline'

/**
 * Visual style of a stored stroke. All lengths are in world units.
 */
export interface StrokeStyle {
  color: string
  size: number
  fill?: string
  dasharray?: string
  cornerRadius?: number
  arrowEnd?: boolean
  stylusOptions?: StrokeOptions
}

/**
 * A stroke as stored and synchronized. Strokes are immutable:
 * every change is an `add`, `remove` or `replace` of whole strokes.
 *
 * Geometry by `type` (world coordinates):
 * - `stylus`, `draw`, `polyline`: the points of the line
 * - `line`: start and end
 * - `rectangle`, `ellipse`: two opposite corners of the bounding box
 */
export interface Stroke {
  id: string
  type: StrokeType
  points: Point[]
  style: StrokeStyle
  /** `clientId` of the author */
  clientId: string
  /** ms since epoch, also defines the stacking order */
  createdAt: number
  /** Free-form data from `session.meta` */
  meta?: Record<string, unknown>
}

export interface StrokeDraft {
  type: StrokeType
  points: Point[]
  style: StrokeStyle
}

export type OperationBody =
  | { type: 'add', strokes: Stroke[] }
  | { type: 'remove', ids: string[] }
  | { type: 'replace', remove: string[], add: Stroke[] }
  | { type: 'clear' }

/**
 * A change of the drawing, JSON-serializable.
 * Send the ones from the `operation` event to other clients
 * and apply them there with `applyOperation`.
 */
export type Operation = OperationBody & {
  /** unique id, used to ignore duplicates (e.g. an echo from the server) */
  id: string
  /** `clientId` of the client that made the change */
  clientId: string
  /** ms since epoch */
  time: number
}

export interface Snapshot {
  version: 1
  strokes: Stroke[]
}

export interface SessionOptions {
  /**
   * Id of this client, written to every stroke and operation.
   *
   * @default random id
   */
  clientId?: string

  /**
   * The master (e.g. the creator of the session) may clear the whole canvas.
   * Others can only clear their own strokes. This is a client-side rule:
   * a server should also reject `clear` operations from non-masters.
   *
   * @default true
   */
  master?: boolean

  /**
   * Whether the eraser may touch strokes of other clients.
   *
   * @default true
   */
  eraseOthers?: boolean

  /**
   * Data copied to `meta` of every new stroke (author name, color, ...).
   * `meta.name` is also used as the label of this client's cursor.
   */
  meta?: Record<string, unknown>

  /**
   * Operations are ordered by a server: it applies them one by one, sends
   * every accepted operation to all clients including the sender (that is
   * the confirmation) and rejects conflicting ones (see `validateOperation`),
   * telling the sender with `rejectOperation(id)`.
   *
   * Local changes still show at once. Until confirmed they are kept aside:
   * when an operation of another client arrives first, they are re-applied
   * on top of it, and dropped if they no longer fit (e.g. two clients erased
   * parts of the same stroke at the same time).
   *
   * Without it operations are simply applied in the order they arrive,
   * which is enough for a plain relay.
   *
   * @default false
   */
  serverOrder?: boolean
}

/**
 * What is shown of others, and shared with them, through the ephemeral
 * channel (`ephemeral` event / `applyEphemeral`).
 */
export interface PresenceOptions {
  /**
   * Send the pointer position to others.
   *
   * @default true
   */
  shareCursor?: boolean

  /**
   * Show cursors of others.
   *
   * @default true
   */
  showCursors?: boolean

  /**
   * How long the laser trail stays visible, ms.
   *
   * @default 1000
   */
  laserTrail?: number
}

/**
 * Short-lived state shared between clients: cursors, strokes being drawn,
 * the laser pointer. Never stored, not part of the history.
 * Can go through an unreliable / lossy transport.
 */
export type EphemeralMessage = {
  clientId: string
  time: number
} & (
  | {
    type: 'cursor'
    /** world coordinates */
    x: number
    y: number
    label?: string
    color?: string
    /** current tool, to show the matching cursor (`Options.cursor`) */
    mode?: DrawingMode
  }
  | { type: 'cursor-leave' }
  | {
    /** a stroke being drawn, or the laser pointer */
    type: 'draft'
    kind: StrokeType | 'laser'
    style: StrokeStyle
    points: Point[]
    /** `true`: `points` replace the previous ones, otherwise they are appended */
    replace: boolean
    /** first message of the stroke */
    start: boolean
  }
  | {
    type: 'draft-end'
    /** id of the stroke that was committed, absent when canceled */
    strokeId?: string
  }
)

/**
 * A position on the screen, in CSS pixels of the viewport.
 * Pointer and mouse events can be passed as is.
 */
export interface ClientPoint {
  clientX: number
  clientY: number
}

/**
 * A box in world coordinates.
 */
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
  pressure?: number
}

/**
 * Pan / zoom state of the canvas.
 *
 * Maps world coordinates (the ones stored in the drawing)
 * to the local coordinates of the SVG element:
 * `local = world * zoom + (x, y)`
 */
export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface ViewportOptions {
  /**
   * Enable the built-in pan / zoom gestures
   * (wheel, middle mouse button, Space + drag, two-finger pinch).
   * The viewport API (`setViewport`, `zoomTo`, ...) works regardless.
   *
   * Set to `false` when an external camera drives the view:
   * call `setViewport` from it on every change.
   *
   * @default true
   */
  enabled?: boolean

  /**
   * What the mouse wheel does without modifiers.
   * - `'zoom'`: wheel zooms, Shift + wheel pans horizontally (map-like)
   * - `'pan'`: wheel pans, Ctrl / Cmd + wheel zooms (whiteboard-like)
   * - `false`: wheel is ignored
   *
   * Trackpad pinch always zooms.
   *
   * @default 'zoom'
   */
  wheel?: 'zoom' | 'pan' | false

  /**
   * Two-finger touch pinch / pan.
   *
   * @default true
   */
  touch?: boolean

  /**
   * Zoom limits of the built-in gestures and of `zoomTo`, `zoomBy`,
   * `centerOn`, `zoomToFit`. `setViewport` is never clamped, so an
   * external camera can use any range.
   *
   * @default 0.1
   */
  minZoom?: number

  /**
   * @default 20
   */
  maxZoom?: number

  /**
   * Initial viewport.
   *
   * @default { x: 0, y: 0, zoom: 1 }
   */
  initial?: Partial<Viewport>
}

/**
 * A cursor image. `currentColor` in the markup becomes the color of the
 * client (its brush color), so one image serves everybody.
 */
export interface CursorImage {
  /** SVG markup with `width` and `height` on the root element (at most 128px) */
  svg: string
  /** hotspot: the point that clicks, in px from the top left @default 0 */
  x?: number
  /** @default 0 */
  y?: number
}

/** A cursor image, or any CSS `cursor` value such as `'crosshair'`. */
export type CursorStyle = CursorImage | string

/**
 * One cursor for everybody: it is the pointer of this client, and other
 * clients draw it for this client's cursor (`presence`), in its color and
 * with its name. Give every client the same options.
 */
export interface CursorOptions {
  /** for all tools */
  default?: CursorStyle
  /** per tool, takes precedence over `default` */
  modes?: Partial<Record<DrawingMode, CursorStyle>>
}

export interface Options {
  el?: string | SVGSVGElement

  brush?: Brush

  /**
   * Filter out events based on input type
   *
   * @default ['mouse', 'touch', 'pen']
   */
  acceptsInputTypes?: ('mouse' | 'touch' | 'pen')[]

  /**
   * Pointer buttons that start a stroke (`PointerEvent.button`):
   * 0 primary / pen tip, 1 middle, 2 right, 5 pen eraser.
   * Other buttons are left to the page, e.g. an external camera.
   *
   * @default [0]
   */
  acceptsButtons?: number[]

  /**
   * Decide per `pointerdown` whether it may start a stroke.
   * Called after `acceptsInputTypes` and `acceptsButtons`.
   * Rejected events are not stopped and keep bubbling,
   * e.g. return `false` while your own pan tool is active.
   */
  shouldAcceptInput?: (event: PointerEvent) => boolean

  /**
   * Use different element to listen on the events
   *
   * @default the `el` option
   */
  eventTarget?: string | Element

  /**
   * Listen to a different window for mouse events.
   * Useful when you have an iframe or a popup.
   *
   * @default window
   */
  window?: Window

  /**
   * When you apply a scale transform to the svg container,
   * set this property to let drauu aware of the currect coordinates.
   * @default 1
   */
  coordinateScale?: number

  /**
   * Apply SVG CTM transform when calculating the coordinates.
   *
   * @advanced you don't commonly need this
   * @default true
   */
  coordinateTransform?: boolean

  /**
   * To calculate the correct touch and mouse event positions for
   * elements using the zoom property on older Chrome versions(before 96)
   * @default 1
   */
  cssZoom?: number

  /**
   * Sets the offset of the transformation when calculating coordinates.
   *
   * @default { x: 0, y: 0 }
   */
  offset?: { x: number, y: number }

  /**
   * Pan / zoom of the canvas.
   */
  viewport?: ViewportOptions

  /**
   * Identity and permissions for collaborative sessions.
   */
  session?: SessionOptions

  /**
   * Cursors, strokes in progress and the laser pointer of others.
   */
  presence?: PresenceOptions

  /**
   * View only: no drawing, erasing, clearing, undo or redo.
   * Remote operations, pan / zoom, the cursor and the laser pointer still work.
   *
   * @default false
   */
  readonly?: boolean

  /**
   * Cursor of the canvas, shared with others, see `CursorOptions`.
   * Without it the pan tool shows a hand, the eraser a circle of its size,
   * and remote cursors are arrows.
   */
  cursor?: CursorOptions
}

export interface EventsMap {
  start: () => void
  end: () => void
  /** A stroke was finished locally; `node` is its SVG element */
  committed: (node: SVGElement | undefined, stroke: Stroke) => void
  canceled: () => void
  changed: () => void
  mounted: () => void
  unmounted: () => void
  viewportChanged: (viewport: Viewport) => void
  /** A local change (drawing, erasing, clear, undo, redo) to send to others */
  operation: (op: Operation) => void
  /**
   * A local operation was dropped because it conflicts with an earlier one
   * of another client (`session.serverOrder` only). Its effect is undone.
   */
  rejected: (op: Operation) => void
  /** Short-lived state to send to others, see `EphemeralMessage` */
  ephemeral: (message: EphemeralMessage) => void
}

declare global {
  interface Touch {
    /**
     * Non standard property, currently only supported in Safari on iOS/iPadOS and macOS.
     */
    touchType?: 'direct' | 'stylus'
  }
}
