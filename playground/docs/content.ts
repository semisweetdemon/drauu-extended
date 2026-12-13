/**
 * API reference of drauu-extended.
 *
 * Text supports `code`, **bold** and [links](url).
 * Examples are cut from the playground sources by `// #region` name,
 * so they are always the code that actually runs in the demos.
 */

export type Source = 'main' | 'session' | 'external' | 'cursors'

export type Example =
  | { source: Source, region: string, note?: string }
  | { code: string, note?: string }

export interface Entry {
  /** title, e.g. `undo()` */
  name: string
  summary: string
  /** TypeScript signature */
  type?: string
  details?: string[]
  examples?: Example[]
}

export interface Section {
  id: string
  title: string
  intro?: string[]
  entries: Entry[]
}

export interface Group {
  title: string
  sections: Section[]
}

export const groups: Group[] = [
  {
    title: 'Guide',
    sections: [
      {
        id: 'getting-started',
        title: 'Getting started',
        intro: [
          'Drauu Extended is a headless SVG drawing library: it draws into an `<svg>` element you provide and leaves the UI to you. The basic API is the same as in the original drauu: create an instance, pick a mode, change the brush.',
          'Everything else (pan & zoom, an external camera, collaboration, live presence) is opt-in. Without extra options it behaves like a single-user drauu.',
        ],
        entries: [
          {
            name: 'Minimal setup',
            summary: 'Create an instance on an SVG element and start drawing.',
            examples: [
              { code: `<svg id="svg" style="touch-action: none"></svg>` },
              {
                code: `import { createDrauu } from 'drauu-extended'

const drauu = createDrauu({
  el: '#svg',
  brush: { color: 'skyblue', size: 5 },
})

drauu.brush.color = 'red'
drauu.mode = 'rectangle'`,
              },
            ],
            details: [
              '`touch-action: none` on the SVG keeps the browser from scrolling the page while drawing with a finger or a pen.',
            ],
          },
          {
            name: 'How the playground uses it',
            summary: 'The main playground page creates one instance with the built-in pan & zoom.',
            examples: [{ source: 'main', region: 'create' }],
          },
          {
            name: 'Coordinates',
            summary: 'Three coordinate spaces appear in the API.',
            details: [
              '**Client** — CSS pixels of the browser window, as in `event.clientX / clientY`. Methods that take a screen position accept a pointer event or `{ clientX, clientY }` (`ClientPoint`).',
              '**World** — the drawing itself. Strokes are stored in world units, so they do not depend on the current view.',
              '**Local** — pixels of the SVG element. The viewport maps world to local: `local = world * zoom + (x, y)`.',
            ],
          },
        ],
      },
    ],
  },
  {
    title: 'Creating',
    sections: [
      {
        id: 'create',
        title: 'createDrauu()',
        entries: [
          {
            name: 'createDrauu()',
            summary: 'Create an instance. When `el` is given it is mounted right away.',
            type: `function createDrauu(options?: Options): Drauu`,
            examples: [{ source: 'main', region: 'create' }],
          },
          {
            name: 'el',
            summary: 'The SVG element (or a selector) to draw into.',
            type: `el?: string | SVGSVGElement`,
            details: [
              'Existing content of the SVG is kept: it stays below the drawing and moves with the viewport.',
            ],
          },
          {
            name: 'brush',
            summary: 'The initial brush, see [Brush](#/brush).',
            type: `brush?: Brush // default { color: 'black', size: 3, mode: 'stylus' }`,
          },
          {
            name: 'readonly',
            summary: 'View only.',
            type: `readonly?: boolean // default false`,
            details: [
              'No drawing, erasing, clearing, undo or redo. Remote operations, pan & zoom, the cursor and the laser pointer keep working, e.g. for viewers. Can be switched at runtime with [`drauu.readonly`](#/collaboration).',
            ],
          },
          {
            name: 'viewport',
            summary: 'Pan & zoom, see [Viewport](#/viewport).',
            type: `viewport?: {
  enabled?: boolean              // built-in gestures, default true
  wheel?: 'zoom' | 'pan' | false // default 'zoom'
  touch?: boolean                // two-finger pinch, default true
  minZoom?: number               // default 0.1
  maxZoom?: number               // default 20
  initial?: Partial<Viewport>
}`,
            details: [
              '`wheel: \'zoom\'` is map-like: the wheel zooms, Shift + wheel pans. `\'pan\'` is whiteboard-like: the wheel pans, Ctrl + wheel zooms. A trackpad pinch always zooms.',
              '`minZoom` / `maxZoom` limit only the gestures and the helpers (`zoomTo`, `zoomBy`, `centerOn`, `zoomToFit`). `setViewport()` is applied as is, so an external camera can use any range.',
            ],
          },
          {
            name: 'session',
            summary: 'Identity and permissions, see [Collaboration](#/collaboration).',
            type: `session?: {
  clientId?: string        // default: random
  master?: boolean         // may clear the whole canvas, default true
  eraseOthers?: boolean    // eraser may touch others' strokes, default true
  meta?: Record<string, unknown> // copied to every new stroke
  serverOrder?: boolean    // a server orders operations, default false
}`,
            details: [
              '`serverOrder`: see [Collaboration](#/collaboration). Turn it on when a server applies operations one by one and confirms or rejects them.',
            ],
            examples: [{ source: 'session', region: 'session-create' }],
          },
          {
            name: 'presence',
            summary: 'Cursors, strokes in progress and the laser pointer of others, see [Live presence](#/presence).',
            type: `presence?: {
  shareCursor?: boolean // default true
  showCursors?: boolean // default true
  laserTrail?: number   // ms, default 1000
}`,
          },
          {
            name: 'cursor',
            summary: 'One cursor for everybody: the pointer of this client, and how others see it.',
            type: `cursor?: {
  default?: CursorStyle                             // all tools
  modes?: Partial<Record<DrawingMode, CursorStyle>> // per tool
}

type CursorStyle = string // any CSS cursor, e.g. 'crosshair'
  | { svg: string, x?: number, y?: number } // image + hotspot`,
            details: [
              'An image is SVG markup with `width` and `height` on its root (at most 128px). `currentColor` in it becomes the brush color of the client, so one image serves everybody.',
              'The same image is the pointer of this client and the cursor other clients see for it (with its name). Give every client the same options; the current tool travels with the cursor, so others see the matching image.',
              'Without a cursor for the tool, the pan tool shows a hand and the eraser a circle of its size. Remote cursors without an image are arrows.',
            ],
            examples: [{ source: 'cursors', region: 'cursors', note: 'Shared by the playground and the session demo.' }],
          },
          {
            name: 'Input filters',
            summary: 'Decide which pointer input may draw.',
            type: `acceptsInputTypes?: ('mouse' | 'touch' | 'pen')[] // default all
acceptsButtons?: number[]                          // default [0]
shouldAcceptInput?: (event: PointerEvent) => boolean`,
            details: [
              '`acceptsButtons` uses `PointerEvent.button`: 0 primary / pen tip, 1 middle, 2 right, 5 pen eraser.',
              '`shouldAcceptInput` is called on every `pointerdown`. Rejected events are not stopped and keep bubbling, so your own tools (e.g. a camera pan) still receive them.',
            ],
            examples: [{ source: 'external', region: 'external-create', note: 'Middle / right buttons and the pan tool are left to the camera.' }],
          },
          {
            name: 'Event targets',
            summary: 'Listen on other elements or windows.',
            type: `eventTarget?: string | Element // default: el
window?: Window                // default: window`,
            details: ['Useful when the SVG is covered by another element, or lives in an iframe or a popup.'],
          },
          {
            name: 'Coordinate corrections (advanced)',
            summary: 'Options inherited from drauu for unusual layouts.',
            type: `coordinateScale?: number          // default 1
coordinateTransform?: boolean     // default true
cssZoom?: number                  // default 1
offset?: { x: number, y: number } // default { x: 0, y: 0 }`,
            details: ['You rarely need them: CSS transforms and `viewBox` are already taken into account.'],
          },
        ],
      },
      {
        id: 'brush',
        title: 'Brush',
        intro: ['`drauu.brush` is a plain object; change its fields at any time. A stroke takes the brush as it was when the stroke started.'],
        entries: [
          {
            name: 'mode',
            summary: 'The current tool.',
            type: `mode?: 'stylus' | 'draw' | 'line' | 'rectangle' | 'ellipse'
     | 'eraseLine' | 'pan' | 'laser'`,
            details: [
              '`stylus` — pressure-sensitive freehand (perfect-freehand). `draw` — smooth freehand line. `line`, `rectangle`, `ellipse` — shapes: Shift snaps / keeps proportions, Alt draws from the center.',
              '`eraseLine` — the eraser, see `eraserMode`. `pan` — hand tool. `laser` — a fading trail shown to others, never stored.',
              '`drauu.mode = ...` is the same as `drauu.brush.mode = ...`.',
            ],
            examples: [{ source: 'main', region: 'modes' }],
          },
          {
            name: 'color / size',
            summary: 'Stroke color and width.',
            type: `color: string
size: number`,
            examples: [{ source: 'main', region: 'brush-size' }],
          },
          {
            name: 'sizeUnit',
            summary: 'Unit of `size`, `cornerRadius`, `dasharray` and stylus lengths.',
            type: `sizeUnit?: 'world' | 'screen' // default 'world'`,
            details: [
              '`world`: drawing units, a stroke looks thicker when you zoom in.',
              '`screen`: screen pixels at the moment the stroke starts. The stroke is stored in world units and scales with the map afterwards. Use it when the zoom range is wide, e.g. annotations on a map.',
            ],
            examples: [{ source: 'external', region: 'external-create' }],
          },
          {
            name: 'fill / cornerRadius',
            summary: 'Fill of rectangles and ellipses, corner radius of rectangles.',
            type: `fill?: string          // default 'transparent'
cornerRadius?: number  // default 0`,
          },
          {
            name: 'dasharray',
            summary: 'Dashed or dotted lines, as in SVG `stroke-dasharray`.',
            type: `dasharray?: string // undefined = solid`,
            examples: [{ source: 'main', region: 'dasharray' }],
          },
          {
            name: 'arrowEnd',
            summary: 'An arrow head at the end of `line` and `draw` strokes.',
            type: `arrowEnd?: boolean // default false`,
          },
          {
            name: 'eraserMode / eraserSize',
            summary: 'How the eraser works.',
            type: `eraserMode?: 'stroke' | 'partial' // default 'stroke'
eraserSize?: number               // diameter in screen px, default 16`,
            details: [
              '`stroke` removes every stroke the eraser touches. `partial` cuts away only the touched parts, a stroke may become several. Filled shapes are always removed as a whole.',
              'One eraser gesture is one undo step and one operation for other clients.',
            ],
            examples: [{ source: 'main', region: 'modes' }],
          },
          {
            name: 'stylusOptions',
            summary: 'Options passed to perfect-freehand for the `stylus` mode.',
            type: `stylusOptions?: StrokeOptions`,
          },
        ],
      },
    ],
  },
  {
    title: 'Instance',
    sections: [
      {
        id: 'drawing',
        title: 'Drawing & lifecycle',
        entries: [
          {
            name: 'mode / brush',
            summary: 'The current tool and brush, see [Brush](#/brush).',
            type: `mode: DrawingMode
brush: Brush`,
          },
          {
            name: 'drawing',
            summary: '`true` while a stroke is being drawn.',
            type: `readonly drawing: boolean`,
          },
          {
            name: 'cancel()',
            summary: 'Drop the stroke being drawn.',
            type: `cancel(): void`,
            details: ['For the eraser, what was erased so far is kept and committed.'],
          },
          {
            name: 'mount() / unmount()',
            summary: 'Attach to an SVG element, or detach from it.',
            type: `mount(el: string | SVGSVGElement, eventTarget?: string | Element, window?: Window): void
unmount(): void
readonly mounted: boolean
el: SVGSVGElement | null`,
            details: [
              'Strokes stay in memory after `unmount()` and are rendered again by the next `mount()`, so a drawing survives re-attaching, e.g. when a component is re-created.',
            ],
          },
          {
            name: 'options',
            summary: 'The options the instance was created with. Nested groups can be changed at runtime.',
            type: `options: Options`,
            examples: [{ code: `drauu.options.session!.eraseOthers = false
drauu.options.presence!.laserTrail = 2000` }],
          },
        ],
      },
      {
        id: 'history',
        title: 'History',
        entries: [
          {
            name: 'undo() / redo()',
            summary: 'Undo or redo the last own change.',
            type: `undo(): boolean
redo(): boolean
canUndo(): boolean
canRedo(): boolean`,
            details: [
              'Changes of other clients are never undone. An undo is itself sent to others as a new operation, so everybody stays in sync.',
              'Return `false` when there is nothing to do, while drawing, or in read-only mode.',
              'A step that no longer fits is skipped and dropped from the history, e.g. undoing a partial erase after another client erased one of the pieces: it would bring back what they erased.',
            ],
            examples: [{ source: 'main', region: 'history-buttons' }],
          },
          {
            name: 'clear()',
            summary: 'Clear the canvas.',
            type: `clear(scope?: 'all' | 'own'): boolean`,
            details: [
              '`\'all\'` removes every stroke and is allowed only for the master. `\'own\'` removes this client\'s strokes. The default is `\'all\'` for the master and `\'own\'` for others.',
              'The master can undo a clear. Other clients drop their undo history when they receive a `clear`.',
            ],
            examples: [{ source: 'session', region: 'session-buttons' }],
          },
        ],
      },
      {
        id: 'data',
        title: 'Data & export',
        intro: ['The drawing is a list of immutable [strokes](#/types). The SVG is only their rendering.'],
        entries: [
          {
            name: 'getStrokes() / getStroke()',
            summary: 'Copies of the strokes in stacking order.',
            type: `getStrokes(): Stroke[]
getStroke(id: string): Stroke | undefined`,
          },
          {
            name: 'serialize() / deserialize()',
            summary: 'Save and restore the whole drawing.',
            type: `serialize(): Snapshot
deserialize(snapshot: Snapshot | string): void`,
            details: [
              '`deserialize` replaces all strokes, resets the undo history and emits no operation. Use it to restore a saved session or to give a joining client the current state.',
              'Throws on an unsupported version or a malformed stroke.',
            ],
            examples: [
              { source: 'session', region: 'persist' },
              { source: 'session', region: 'restore' },
            ],
          },
          {
            name: 'dump() / getBounds()',
            summary: 'SVG markup of the drawing and its bounding box, in world coordinates.',
            type: `dump(): string
getBounds(): Bounds | null`,
            details: ['The current view is not included, so an export always contains the whole drawing.'],
            examples: [{ source: 'main', region: 'export' }],
          },
        ],
      },
      {
        id: 'collaboration',
        title: 'Collaboration',
        intro: [
          'Every local change is an **operation** (`add`, `remove`, `replace`, `clear`): plain JSON to send to other clients. Strokes never change in place, so drawing never conflicts, and any number of clients can share one canvas.',
          'The one real conflict is two clients changing the **same stroke** at the same time, e.g. both erase parts of it. A plain relay would bring back what the first one erased. To avoid it, let a server put operations in one order: it rejects an operation that replaces a stroke which is already gone, and sends accepted ones to everybody, the sender included. Clients run with `session.serverOrder: true`.',
          'Permissions are checked on the client only: the server should also reject `clear` operations from non-masters.',
        ],
        entries: [
          {
            name: 'applyOperation()',
            summary: 'Apply an operation received from another client.',
            type: `applyOperation(op: Operation): boolean`,
            details: [
              'Not added to the local undo history and not emitted again. Duplicates (same `id`, e.g. an echo from the server) are ignored.',
              'Malformed operations are dropped (returns `false`), so a broken or hostile client cannot break the canvas of others. The same holds for `applyEphemeral`.',
              'Send local changes from the [`operation`](#/events) event.',
            ],
            examples: [{ source: 'session', region: 'relay', note: 'Four clients on one page; a real app sends the messages over a socket.' }],
          },
          {
            name: 'Server',
            summary: 'Order operations, reject conflicts, keep the state.',
            type: `function validateOperation(op: OperationBody, hasStroke: (id: string) => boolean): boolean
function applyOperationToStrokes(strokes: Stroke[], op: OperationBody): Stroke[]
function isValidOperation(value: unknown): value is Operation
function isValidStroke(value: unknown): value is Stroke
function isValidEphemeral(value: unknown): value is EphemeralMessage`,
            details: [
              'Both functions are DOM-free and can run in Node, a worker or an edge function.',
              '`validateOperation` returns `false` for a `replace` whose strokes are already gone. `applyOperationToStrokes` keeps the server state, e.g. to give joining clients a snapshot.',
              '`isValidOperation`, `isValidStroke` and `isValidEphemeral` check the shape of data from the network; run them on the server before anything else.',
            ],
            examples: [{ source: 'session', region: 'server', note: 'The in-page server of the session demo; the same logic works on a real backend.' }],
          },
          {
            name: 'rejectOperation()',
            summary: 'The server rejected a local operation: take back its effect.',
            type: `rejectOperation(id: string): boolean`,
            details: [
              'Only with `session.serverOrder`. The operation is also dropped from the undo history and `rejected` is emitted.',
              'Usually the client notices the conflict itself, when the operation of the other client arrives, and the call then returns `false`.',
            ],
          },
          {
            name: 'clientId / isMaster',
            summary: 'Who this client is and whether it may clear everything.',
            type: `readonly clientId: string
isMaster: boolean`,
            details: ['`isMaster` can be changed at runtime, e.g. when the master role is handed over.'],
          },
          {
            name: 'canErase()',
            summary: 'Whether the eraser may touch a stroke (see `session.eraseOthers`).',
            type: `canErase(stroke: Stroke): boolean`,
          },
          {
            name: 'readonly',
            summary: 'View only, see the [`readonly`](#/create) option.',
            type: `readonly: boolean`,
            details: ['Switching it on drops a stroke being drawn.'],
            examples: [{ source: 'session', region: 'readonly-toggle' }],
          },
        ],
      },
      {
        id: 'presence',
        title: 'Live presence',
        intro: [
          'A second, **ephemeral** channel carries short-lived state: cursors, strokes while they are being drawn, the laser pointer. It is never stored, may go through a lossy transport and is batched to at most one message per ~16 ms. Nothing is sent while nobody listens to the `ephemeral` event.',
        ],
        entries: [
          {
            name: 'applyEphemeral()',
            summary: 'Show what another client is doing right now.',
            type: `applyEphemeral(message: EphemeralMessage): void`,
            details: ['Send local state from the [`ephemeral`](#/events) event.'],
            examples: [{ source: 'session', region: 'relay' }],
          },
          {
            name: 'removePeer()',
            summary: 'Remove the cursor, stroke preview and laser of a client, e.g. when it disconnects. Its strokes stay.',
            type: `removePeer(clientId: string): void`,
          },
          {
            name: 'Laser pointer',
            summary: '`drauu.mode = \'laser\'` draws a trail that fades and is shown to others.',
            details: ['The trail length is `presence.laserTrail`. The laser also works in read-only mode.'],
          },
        ],
      },
      {
        id: 'viewport',
        title: 'Viewport',
        intro: [
          'Built-in gestures: the wheel, a trackpad pinch, the middle mouse button, Space + drag, the `pan` mode and a two-finger pinch. Turn them off with `viewport.enabled: false` when your own camera drives the view.',
        ],
        entries: [
          {
            name: 'viewport',
            summary: 'The current pan & zoom.',
            type: `readonly viewport: Viewport // { x, y, zoom }
readonly panning: boolean`,
            details: ['`local = world * zoom + (x, y)`. Listen to [`viewportChanged`](#/events) to keep another layer in sync.'],
            examples: [{ source: 'main', region: 'viewport-sync', note: 'The dotted background follows the viewport like a map layer.' }],
          },
          {
            name: 'setViewport() / resetViewport()',
            summary: 'Set the view directly, without zoom limits.',
            type: `setViewport(viewport: Partial<Viewport>): void
resetViewport(): void`,
            details: ['This is how an external camera drives drauu: call it on every frame after the camera has moved.'],
            examples: [{ source: 'external', region: 'external-frame' }],
          },
          {
            name: 'zoomTo() / zoomBy()',
            summary: 'Zoom keeping a screen point in place.',
            type: `zoomTo(zoom: number, origin?: ClientPoint): void
zoomBy(factor: number, origin?: ClientPoint): void`,
            details: ['`origin` is a pointer event or `{ clientX, clientY }`; the center of the SVG by default.'],
            examples: [{ source: 'main', region: 'zoom-buttons' }],
          },
          {
            name: 'panBy() / centerOn() / zoomToFit()',
            summary: 'Move the view.',
            type: `panBy(dx: number, dy: number): void            // screen pixels
centerOn(point: Point, zoom?: number): void     // world point
zoomToFit(padding?: number): void               // default 20 px`,
          },
          {
            name: 'clientToWorld() / worldToClient()',
            summary: 'Convert between screen and drawing coordinates.',
            type: `clientToWorld(point: ClientPoint): Point
worldToClient(point: Point): ClientPoint
worldUnitsPerPixel(): number`,
            examples: [{ code: `svg.addEventListener('click', (e) => {
  const { x, y } = drauu.clientToWorld(e)
})` }],
          },
          {
            name: 'External camera',
            summary: 'Let your own camera (a map, a game engine) own the view.',
            details: [
              'Turn off the built-in gestures, leave the other buttons to the camera and mirror the camera on every frame. Listen to camera input on a common parent in the capture phase: drauu stops only the events of the strokes it starts.',
            ],
            examples: [
              { source: 'external', region: 'external-create' },
              { source: 'external', region: 'capture' },
              { source: 'external', region: 'external-frame' },
            ],
          },
        ],
      },
      {
        id: 'events',
        title: 'Events',
        entries: [
          {
            name: 'on()',
            summary: 'Subscribe to an event. Returns a function that unsubscribes.',
            type: `on<K extends keyof EventsMap>(event: K, fn: EventsMap[K]): () => void`,
          },
          {
            name: 'Drawing events',
            summary: 'The lifecycle of a local stroke.',
            type: `start: () => void
end: () => void
committed: (node: SVGElement | undefined, stroke: Stroke) => void
canceled: () => void
changed: () => void`,
            details: ['`changed` fires on every visible change, including remote ones: use it to refresh undo / redo buttons.'],
          },
          {
            name: 'Sync events',
            summary: 'Messages to send to other clients.',
            type: `operation: (op: Operation) => void
ephemeral: (message: EphemeralMessage) => void
rejected: (op: Operation) => void // serverOrder: a local change was taken back`,
            examples: [{ source: 'session', region: 'relay' }],
          },
          {
            name: 'Other events',
            summary: 'Mounting and the view.',
            type: `mounted: () => void
unmounted: () => void
viewportChanged: (viewport: Viewport) => void`,
          },
        ],
      },
      {
        id: 'types',
        title: 'Types',
        entries: [
          {
            name: 'Stroke',
            summary: 'A stored stroke. Immutable: every change replaces whole strokes.',
            type: `interface Stroke {
  id: string
  type: 'stylus' | 'draw' | 'line' | 'rectangle' | 'ellipse' | 'polyline'
  points: Point[]       // world coordinates
  style: StrokeStyle    // color, size, ... in world units
  clientId: string      // author
  createdAt: number     // ms, also the stacking order
  meta?: Record<string, unknown>
}`,
            details: ['`line`: start and end. `rectangle` / `ellipse`: two opposite corners. Others: the points of the line.'],
          },
          {
            name: 'Operation',
            summary: 'A change of the drawing, see [Collaboration](#/collaboration).',
            type: `type Operation = { id: string, clientId: string, time: number } & (
  | { type: 'add', strokes: Stroke[] }
  | { type: 'remove', ids: string[] }
  | { type: 'replace', remove: string[], add: Stroke[] } // partial erase
  | { type: 'clear' }
)`,
          },
          {
            name: 'EphemeralMessage',
            summary: 'Short-lived state, see [Live presence](#/presence).',
            type: `type EphemeralMessage = { clientId: string, time: number } & (
  | { type: 'cursor', x: number, y: number, label?: string,
      color?: string, mode?: DrawingMode }
  | { type: 'cursor-leave' }
  | { type: 'draft', kind: StrokeType | 'laser', style: StrokeStyle,
      points: Point[], replace: boolean, start: boolean }
  | { type: 'draft-end', strokeId?: string }
)`,
          },
          {
            name: 'Snapshot / Viewport / Point / ClientPoint / Bounds',
            summary: 'Small helper types.',
            type: `interface Snapshot { version: 1, strokes: Stroke[] }
interface Viewport { x: number, y: number, zoom: number }
interface Point { x: number, y: number, pressure?: number }
interface ClientPoint { clientX: number, clientY: number }
interface Bounds { x: number, y: number, width: number, height: number }`,
          },
          {
            name: 'renderStroke()',
            summary: 'Render a stroke to an SVG element outside of an instance, e.g. for thumbnails.',
            type: `function renderStroke(stroke: StrokeDraft, options?: { id?: string }): SVGElement`,
          },
        ],
      },
    ],
  },
]
