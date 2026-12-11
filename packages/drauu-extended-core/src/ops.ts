import type { Operation, OperationBody, Stroke } from './types'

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
