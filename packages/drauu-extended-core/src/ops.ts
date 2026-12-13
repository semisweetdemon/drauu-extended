import type { EphemeralMessage, Operation, OperationBody, Point, Stroke, StrokeStyle } from './types'

const STROKE_TYPES = new Set(['stylus', 'draw', 'line', 'rectangle', 'ellipse', 'polyline'])
const TWO_POINT_TYPES = new Set(['line', 'rectangle', 'ellipse'])

function isObject(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isOptString(v: unknown) {
  return v === undefined || typeof v === 'string'
}

function isPoint(v: unknown): v is Point {
  return isObject(v) && isNum(v.x) && isNum(v.y) && (v.pressure === undefined || isNum(v.pressure))
}

function isPoints(v: unknown, min: number): v is Point[] {
  return Array.isArray(v) && v.length >= min && v.every(isPoint)
}

function isStyle(v: unknown): v is StrokeStyle {
  return isObject(v)
    && typeof v.color === 'string'
    && isNum(v.size) && v.size >= 0
    && isOptString(v.fill)
    && isOptString(v.dasharray)
    && (v.cornerRadius === undefined || isNum(v.cornerRadius))
    && (v.arrowEnd === undefined || typeof v.arrowEnd === 'boolean')
    && (v.stylusOptions === undefined || isObject(v.stylusOptions))
}

/**
 * Whether a value has the shape of a `Stroke`, e.g. one received from
 * the network or read from storage. DOM-free.
 */
export function isValidStroke(v: unknown): v is Stroke {
  return isObject(v)
    && typeof v.id === 'string' && !!v.id
    && typeof v.type === 'string' && STROKE_TYPES.has(v.type)
    && isPoints(v.points, TWO_POINT_TYPES.has(v.type) ? 2 : 1)
    && isStyle(v.style)
    && typeof v.clientId === 'string'
    && isNum(v.createdAt)
    && (v.meta === undefined || isObject(v.meta))
}

function isIds(v: unknown): v is string[] {
  return Array.isArray(v) && v.every(id => typeof id === 'string')
}

function isStrokes(v: unknown): v is Stroke[] {
  return Array.isArray(v) && v.every(isValidStroke)
}

/**
 * Whether a value has the shape of an `Operation`. `applyOperation` drops
 * anything else, a server should check incoming operations the same way.
 * DOM-free.
 */
export function isValidOperation(v: unknown): v is Operation {
  if (!isObject(v) || typeof v.id !== 'string' || !v.id || typeof v.clientId !== 'string' || !isNum(v.time))
    return false
  switch (v.type) {
    case 'add':
      return isStrokes(v.strokes)
    case 'remove':
      return isIds(v.ids)
    case 'replace':
      return isIds(v.remove) && isStrokes(v.add)
    case 'clear':
      return true
    default:
      return false
  }
}

/**
 * Whether a value has the shape of an `EphemeralMessage`.
 * `applyEphemeral` drops anything else. DOM-free.
 */
export function isValidEphemeral(v: unknown): v is EphemeralMessage {
  if (!isObject(v) || typeof v.clientId !== 'string' || !isNum(v.time))
    return false
  switch (v.type) {
    case 'cursor':
      return isNum(v.x) && isNum(v.y) && isOptString(v.label) && isOptString(v.color) && isOptString(v.mode)
    case 'cursor-leave':
      return true
    case 'draft':
      return (v.kind === 'laser' || STROKE_TYPES.has(v.kind))
        && isStyle(v.style)
        && isPoints(v.points, 0)
        && typeof v.replace === 'boolean'
        && typeof v.start === 'boolean'
    case 'draft-end':
      return isOptString(v.strokeId)
    default:
      return false
  }
}

/**
 * Whether an operation can be applied to the current state without a conflict.
 * DOM-free, meant for servers that order operations (see `session.serverOrder`).
 *
 * A `replace` (partial erase, or undo of one) is valid only while every stroke
 * it replaces still exists. Otherwise somebody changed the same stroke first,
 * and applying it would bring back what they erased.
 * `add`, `remove` and `clear` never conflict.
 *
 * Permissions (e.g. `clear` only from the master) are up to the server.
 *
 * @param op the operation to check
 * @param hasStroke whether a stroke with this id exists in the current state
 */
export function validateOperation(op: OperationBody, hasStroke: (id: string) => boolean): boolean {
  if (op.type === 'replace')
    return op.remove.every(hasStroke)
  return true
}

/**
 * Apply an operation to a list of strokes, e.g. to keep the state on a server.
 * DOM-free; returns a new array, the order of strokes is not significant
 * (clients sort them by `createdAt`).
 */
export function applyOperationToStrokes(strokes: readonly Stroke[], op: Operation | OperationBody): Stroke[] {
  switch (op.type) {
    case 'add': {
      const ids = new Set(strokes.map(s => s.id))
      return [...strokes, ...op.strokes.filter(s => !ids.has(s.id))]
    }
    case 'remove': {
      const ids = new Set(op.ids)
      return strokes.filter(s => !ids.has(s.id))
    }
    case 'replace': {
      const ids = new Set(op.remove)
      const kept = strokes.filter(s => !ids.has(s.id))
      const keptIds = new Set(kept.map(s => s.id))
      return [...kept, ...op.add.filter(s => !keptIds.has(s.id))]
    }
    case 'clear':
      return []
  }
}
