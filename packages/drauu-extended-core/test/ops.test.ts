import type { Operation, OperationBody, Stroke } from '../src'
import { describe, expect, it } from 'vitest'
import { applyOperationToStrokes, isValidEphemeral, isValidOperation, isValidStroke, validateOperation } from '../src'

function stroke(id: string, extra: Partial<Stroke> = {}): Stroke {
  return {
    id,
    type: 'line',
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    style: { color: 'red', size: 2 },
    clientId: 'a',
    createdAt: 1,
    ...extra,
  }
}

function op(body: Record<string, unknown>): Operation {
  return { id: 'op', clientId: 'a', time: 1, ...body } as Operation
}

describe('isValidStroke', () => {
  it('accepts every stroke type', () => {
    for (const type of ['stylus', 'draw', 'line', 'rectangle', 'ellipse', 'polyline'] as const)
      expect(isValidStroke(stroke('s', { type }))).toBe(true)
  })

  it('accepts optional style fields and meta', () => {
    expect(isValidStroke(stroke('s', {
      style: { color: 'red', size: 2, fill: 'blue', dasharray: '4 2', cornerRadius: 3, arrowEnd: true, stylusOptions: {} },
      meta: { name: 'Ann' },
    }))).toBe(true)
  })

  it('needs two points for lines and shapes, one for freehand', () => {
    expect(isValidStroke(stroke('s', { type: 'rectangle', points: [{ x: 0, y: 0 }] }))).toBe(false)
    expect(isValidStroke(stroke('s', { type: 'draw', points: [{ x: 0, y: 0 }] }))).toBe(true)
    expect(isValidStroke(stroke('s', { type: 'draw', points: [] }))).toBe(false)
  })

  it.each([
    ['no id', { id: '' }],
    ['unknown type', { type: 'circle' }],
    ['NaN coordinate', { points: [{ x: Number.NaN, y: 0 }, { x: 1, y: 1 }] }],
    ['point is not an object', { points: [1, 2] }],
    ['no color', { style: { size: 2 } }],
    ['negative size', { style: { color: 'red', size: -1 } }],
    ['fill is not a string', { style: { color: 'red', size: 1, fill: 1 } }],
    ['no clientId', { clientId: undefined }],
    ['createdAt is a string', { createdAt: '1' }],
    ['meta is an array', { meta: [] }],
  ])('rejects %s', (_, extra) => {
    expect(isValidStroke(stroke('s', extra as Partial<Stroke>))).toBe(false)
  })

  it('rejects non-objects', () => {
    expect(isValidStroke(null)).toBe(false)
    expect(isValidStroke('stroke')).toBe(false)
    expect(isValidStroke([])).toBe(false)
  })
})

describe('isValidOperation', () => {
  it('accepts every operation type', () => {
    expect(isValidOperation(op({ type: 'add', strokes: [stroke('s')] }))).toBe(true)
    expect(isValidOperation(op({ type: 'remove', ids: ['s'] }))).toBe(true)
    expect(isValidOperation(op({ type: 'replace', remove: ['s'], add: [stroke('t')] }))).toBe(true)
    expect(isValidOperation(op({ type: 'clear' }))).toBe(true)
  })

  it('rejects a malformed stroke inside', () => {
    expect(isValidOperation(op({ type: 'add', strokes: [stroke('s', { points: [] })] }))).toBe(false)
    expect(isValidOperation(op({ type: 'replace', remove: ['s'], add: [{}] }))).toBe(false)
  })

  it('rejects wrong envelopes and bodies', () => {
    expect(isValidOperation({ type: 'clear' })).toBe(false)
    expect(isValidOperation(op({ type: 'clear', id: '' }))).toBe(false)
    expect(isValidOperation(op({ type: 'clear', time: 'now' }))).toBe(false)
    expect(isValidOperation(op({ type: 'move' }))).toBe(false)
    expect(isValidOperation(op({ type: 'remove', ids: [1] }))).toBe(false)
    expect(isValidOperation(op({ type: 'add', strokes: 'x' }))).toBe(false)
  })
})

describe('isValidEphemeral', () => {
  const base = { clientId: 'b', time: 1 }
  const style = { color: 'red', size: 2 }

  it('accepts every message type', () => {
    expect(isValidEphemeral({ ...base, type: 'cursor', x: 1, y: 2, label: 'Ann', color: 'red', mode: 'draw' })).toBe(true)
    expect(isValidEphemeral({ ...base, type: 'cursor-leave' })).toBe(true)
    expect(isValidEphemeral({ ...base, type: 'draft', kind: 'laser', style, points: [], replace: false, start: true })).toBe(true)
    expect(isValidEphemeral({ ...base, type: 'draft', kind: 'stylus', style, points: [{ x: 1, y: 1, pressure: 0.5 }], replace: false, start: false })).toBe(true)
    expect(isValidEphemeral({ ...base, type: 'draft-end' })).toBe(true)
    expect(isValidEphemeral({ ...base, type: 'draft-end', strokeId: 's' })).toBe(true)
  })

  it('rejects malformed messages', () => {
    expect(isValidEphemeral({ ...base, type: 'cursor', x: 'a', y: 2 })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'cursor', x: 1, y: 2, label: {} })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'draft', kind: 'blob', style, points: [], replace: false, start: true })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'draft', kind: 'draw', style, points: 'x', replace: false, start: true })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'draft', kind: 'draw', style: {}, points: [], replace: false, start: true })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'draft-end', strokeId: 5 })).toBe(false)
    expect(isValidEphemeral({ type: 'cursor-leave' })).toBe(false)
    expect(isValidEphemeral({ ...base, type: 'ping' })).toBe(false)
  })
})

describe('validateOperation', () => {
  const has = (...existing: string[]) => (id: string) => existing.includes(id)

  it('accepts a replace only while all its strokes exist', () => {
    const body: OperationBody = { type: 'replace', remove: ['s', 't'], add: [] }
    expect(validateOperation(body, has('s', 't'))).toBe(true)
    expect(validateOperation(body, has('s'))).toBe(false)
  })

  it('never rejects add, remove and clear', () => {
    expect(validateOperation({ type: 'add', strokes: [stroke('s')] }, has())).toBe(true)
    expect(validateOperation({ type: 'remove', ids: ['x'] }, has())).toBe(true)
    expect(validateOperation({ type: 'clear' }, has())).toBe(true)
  })
})

describe('applyOperationToStrokes', () => {
  it('adds without duplicates', () => {
    const result = applyOperationToStrokes([stroke('s')], op({ type: 'add', strokes: [stroke('s'), stroke('t')] }))
    expect(result.map(s => s.id)).toEqual(['s', 't'])
  })

  it('removes, replaces and clears', () => {
    const initial = [stroke('s'), stroke('t')]
    expect(applyOperationToStrokes(initial, op({ type: 'remove', ids: ['s'] })).map(s => s.id)).toEqual(['t'])
    expect(applyOperationToStrokes(initial, op({ type: 'replace', remove: ['s'], add: [stroke('u')] })).map(s => s.id)).toEqual(['t', 'u'])
    expect(applyOperationToStrokes(initial, op({ type: 'clear' }))).toEqual([])
  })

  it('does not mutate the input', () => {
    const initial = [stroke('s')]
    applyOperationToStrokes(initial, op({ type: 'clear' }))
    expect(initial).toHaveLength(1)
  })

  it('applies a sequence of operations', () => {
    const ops = [
      op({ id: '1', type: 'add', strokes: [stroke('s'), stroke('t')] }),
      op({ id: '2', type: 'replace', remove: ['s'], add: [stroke('s1'), stroke('s2')] }),
      op({ id: '3', type: 'remove', ids: ['t', 'missing'] }),
    ]
    const state = ops.reduce(applyOperationToStrokes, [] as Stroke[])
    expect(state.map(s => s.id).sort()).toEqual(['s1', 's2'])
  })
})
