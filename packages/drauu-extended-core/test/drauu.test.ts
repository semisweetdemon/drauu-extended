import type { Operation } from '../src'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, down, gesture, ids, key, move, pair, setup, up } from './helpers'

afterEach(cleanup)

/** a horizontal line from 0,0 to 100,0 */
const LINE: [number, number][] = [[0, 0], [100, 0]]
/** an eraser pass across the line at x */
const across = (x: number): [number, number][] => [[x, -20], [x, 0], [x, 20]]

describe('drawing', () => {
  it('commits a stroke and emits an add operation', () => {
    const { drauu, svg } = setup()
    const ops: Operation[] = []
    drauu.on('operation', op => ops.push(op))

    gesture(svg, LINE)

    const [stroke] = drauu.getStrokes()
    expect(stroke.type).toBe('line')
    expect(stroke.points).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }])
    expect(stroke.clientId).toBe(drauu.clientId)
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ type: 'add', clientId: drauu.clientId })
    expect(svg.querySelector(`[data-id="${stroke.id}"]`)).not.toBeNull()
  })

  it('drops lines that are too short', () => {
    const { drauu, svg } = setup()
    gesture(svg, [[0, 0], [2, 0]])
    expect(drauu.getStrokes()).toHaveLength(0)
  })

  it.each([0, 1])('ignores a second pointer while drawing (first pointer id %i)', (id) => {
    const { drauu, svg } = setup()
    down(svg, 0, 0, { pointerId: id })
    move(50, 0, { pointerId: id })
    // a second finger moves and lifts: it must neither move nor end the line
    move(100, 40, { pointerId: 7 })
    up(100, 40, { pointerId: 7 })
    expect(drauu.drawing).toBe(true)
    up(50, 0, { pointerId: id })

    expect(drauu.getStrokes()[0].points.at(-1)).toEqual({ x: 50, y: 0 })
  })

  it('does not draw when readonly', () => {
    const { drauu, svg } = setup({ readonly: true })
    gesture(svg, LINE)
    expect(drauu.getStrokes()).toHaveLength(0)
    expect(drauu.undo()).toBe(false)
  })
})

describe('switching tools mid-stroke', () => {
  it('drops the stroke being drawn', () => {
    const { drauu, svg } = setup()
    down(svg, 0, 0)
    move(100, 0)
    drauu.mode = 'rectangle'
    expect(drauu.drawing).toBe(false)
    move(50, 50)
    up(50, 50)
    expect(drauu.getStrokes()).toHaveLength(0)
  })

  it('sends what the eraser already erased', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)
    expect(b.drauu.getStrokes()).toHaveLength(1)

    a.drauu.mode = 'eraseLine'
    down(a.svg, 50, -20)
    move(50, 20)
    expect(a.drauu.getStrokes()).toHaveLength(0)

    a.drauu.mode = 'line'
    expect(a.drauu.drawing).toBe(false)
    expect(b.drauu.getStrokes()).toHaveLength(0)
    // and it can be undone like any other gesture
    expect(a.drauu.undo()).toBe(true)
    expect(b.drauu.getStrokes()).toHaveLength(1)
  })
})

describe('undo / redo', () => {
  it('undoes and redoes own strokes, for others too', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)

    expect(a.drauu.undo()).toBe(true)
    expect(a.drauu.getStrokes()).toHaveLength(0)
    expect(b.drauu.getStrokes()).toHaveLength(0)

    expect(a.drauu.redo()).toBe(true)
    expect(ids(b.drauu.getStrokes())).toEqual(ids(a.drauu.getStrokes()))
    expect(a.drauu.getStrokes()).toHaveLength(1)
  })

  it('never undoes changes of others', () => {
    const { a, b } = pair()
    gesture(b.svg, LINE)
    expect(a.drauu.canUndo()).toBe(false)
    expect(a.drauu.undo()).toBe(false)
    expect(a.drauu.getStrokes()).toHaveLength(1)
  })

  it('restores a stroke after a partial erase', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)
    const [original] = a.drauu.getStrokes()

    a.drauu.mode = 'eraseLine'
    a.drauu.brush.eraserMode = 'partial'
    gesture(a.svg, across(50))
    expect(a.drauu.getStrokes()).toHaveLength(2)
    expect(ids(b.drauu.getStrokes())).toEqual(ids(a.drauu.getStrokes()))

    expect(a.drauu.undo()).toBe(true)
    expect(ids(a.drauu.getStrokes())).toEqual([original.id])
    expect(ids(b.drauu.getStrokes())).toEqual([original.id])
  })

  it('does not bring back what another client erased', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)

    // A cuts the line in two
    a.drauu.mode = 'eraseLine'
    a.drauu.brush.eraserMode = 'partial'
    gesture(a.svg, across(50))
    const pieces = a.drauu.getStrokes()
    expect(pieces).toHaveLength(2)
    const left = pieces.find(s => s.points[0].x === 0)!
    const right = pieces.find(s => s !== left)!

    // B erases the left piece as a whole
    b.drauu.mode = 'eraseLine'
    gesture(b.svg, across(20))
    expect(ids(a.drauu.getStrokes())).toEqual([right.id])

    // neither the cut nor the line can be undone any more: the steps are dropped
    expect(a.drauu.undo()).toBe(false)
    expect(a.drauu.canUndo()).toBe(false)
    expect(ids(a.drauu.getStrokes())).toEqual([right.id])
    expect(ids(b.drauu.getStrokes())).toEqual([right.id])
  })

  it('skips a stale step and undoes the one before it', () => {
    const { a, b } = pair()
    gesture(a.svg, [[0, 0], [100, 0]])
    gesture(a.svg, [[0, 50], [100, 50]])
    // strokes made within one ms stack in id order: find them by position
    const first = a.drauu.getStrokes().find(s => s.points[0].y === 0)!
    const second = a.drauu.getStrokes().find(s => s.points[0].y === 50)!

    // B removes the second line
    b.drauu.mode = 'eraseLine'
    gesture(b.svg, [[50, 40], [50, 60]])
    expect(ids(a.drauu.getStrokes())).toEqual([first.id])

    // undoing the second line changes nothing, so the first one goes
    expect(a.drauu.getStroke(second.id)).toBeUndefined()
    expect(a.drauu.undo()).toBe(true)
    expect(a.drauu.getStrokes()).toHaveLength(0)
    expect(b.drauu.getStrokes()).toHaveLength(0)
  })

  it('emits changed when it drops stale steps', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)
    b.drauu.mode = 'eraseLine'
    gesture(b.svg, across(50))

    const changed = vi.fn()
    a.drauu.on('changed', changed)
    expect(a.drauu.undo()).toBe(false)
    expect(changed).toHaveBeenCalled()
    expect(a.drauu.canUndo()).toBe(false)
  })
})

describe('mount / unmount', () => {
  it('resets the drawing state when unmounted mid-stroke', () => {
    const { drauu, svg } = setup()
    down(svg, 0, 0)
    move(100, 0)
    drauu.unmount()
    expect(drauu.drawing).toBe(false)

    drauu.mount(svg)
    gesture(svg, LINE)
    expect(drauu.getStrokes()).toHaveLength(1)
    expect(drauu.undo()).toBe(true)
  })

  it('keeps strokes over a remount', () => {
    const { drauu, svg } = setup()
    gesture(svg, LINE)
    const [stroke] = drauu.getStrokes()
    drauu.unmount()
    expect(svg.querySelector('[data-id]')).toBeNull()
    expect(drauu.dump()).toBe('')

    drauu.mount(svg)
    expect(svg.querySelector(`[data-id="${stroke.id}"]`)).not.toBeNull()
    expect(drauu.dump()).toContain(stroke.id)
  })
})

describe('keyboard', () => {
  it('pans with Space + drag', () => {
    const { drauu, svg } = setup()
    key('keydown', 'Space')
    down(svg, 0, 0)
    expect(drauu.panning).toBe(true)
    move(30, 10)
    up(30, 10)
    key('keyup', 'Space')
    expect(drauu.viewport).toMatchObject({ x: 30, y: 10 })
    expect(drauu.getStrokes()).toHaveLength(0)
  })

  it('releases Space when the window loses focus', () => {
    const { drauu, svg } = setup()
    key('keydown', 'Space')
    window.dispatchEvent(new Event('blur'))

    down(svg, 0, 0)
    expect(drauu.panning).toBe(false)
    expect(drauu.drawing).toBe(true)
  })

  it('releases Shift when the window loses focus', () => {
    const { drauu, svg } = setup()
    key('keydown', 'ShiftLeft', { shiftKey: true })
    expect(drauu.shiftPressed).toBe(true)
    window.dispatchEvent(new Event('blur'))
    expect(drauu.shiftPressed).toBe(false)

    // the line is no longer snapped
    gesture(svg, [[0, 0], [100, 30]])
    expect(drauu.getStrokes()[0].points[1]).toEqual({ x: 100, y: 30 })
  })

  it('prevents the default action of Space only over the canvas', () => {
    const { svg } = setup()
    expect(key('keydown', 'Space').defaultPrevented).toBe(false)
    key('keyup', 'Space')

    svg.dispatchEvent(new PointerEvent('pointerenter'))
    expect(key('keydown', 'Space').defaultPrevented).toBe(true)
    expect(key('keydown', 'Space').defaultPrevented).toBe(true) // key repeat
    expect(key('keyup', 'Space').defaultPrevented).toBe(true)
  })

  it('leaves Space alone in text fields', () => {
    const { svg } = setup()
    svg.dispatchEvent(new PointerEvent('pointerenter'))
    const input = document.createElement('input')
    document.body.append(input)
    const event = new KeyboardEvent('keydown', { code: 'Space', cancelable: true, bubbles: true })
    input.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('incoming data', () => {
  it('ignores malformed operations without throwing', () => {
    const { drauu } = setup()
    const bad = {
      id: 'x',
      clientId: 'z',
      time: 1,
      type: 'add',
      strokes: [{ id: 's', type: 'rectangle', points: [], style: { color: 'red', size: 1 }, clientId: 'z', createdAt: 1 }],
    }
    expect(drauu.applyOperation(bad as unknown as Operation)).toBe(false)
    expect(drauu.applyOperation({ type: 'clear' } as unknown as Operation)).toBe(false)
    expect(drauu.getStrokes()).toHaveLength(0)
  })

  it('ignores malformed ephemeral messages without throwing', () => {
    const { drauu, svg } = setup()
    expect(() => {
      drauu.applyEphemeral({ clientId: 'z', time: 1, type: 'draft', kind: 'rectangle', points: 'x' } as any)
      drauu.applyEphemeral({ clientId: 'z', time: 1, type: 'cursor', x: 'a', y: 1 } as any)
      drauu.applyEphemeral(null as any)
    }).not.toThrow()
    expect(svg.querySelector('[data-drauu-cursor]')).toBeNull()
  })

  it('applies an operation once', () => {
    const { a, b } = pair()
    const ops: Operation[] = []
    a.drauu.on('operation', op => ops.push(op))
    gesture(a.svg, LINE)
    expect(b.drauu.applyOperation(ops[0])).toBe(false)
    expect(b.drauu.getStrokes()).toHaveLength(1)
  })

  it('shows the cursor of another client', () => {
    const { drauu, svg } = setup()
    drauu.applyEphemeral({ clientId: 'z', time: 1, type: 'cursor', x: 10, y: 20, label: 'Ann', color: 'blue' })
    const cursor = svg.querySelector('[data-drauu-cursor]')!
    expect(cursor.getAttribute('transform')).toBe('translate(10 20)')
    expect(cursor.textContent).toBe('Ann')

    drauu.removePeer('z')
    expect(svg.querySelector('[data-drauu-cursor]')).toBeNull()
  })
})

describe('serialize / deserialize', () => {
  it('round-trips the drawing into another instance', () => {
    const one = setup()
    gesture(one.svg, LINE)
    gesture(one.svg, [[0, 50], [100, 50]])

    const two = setup()
    two.drauu.deserialize(JSON.stringify(one.drauu.serialize()))
    expect(two.drauu.getStrokes()).toEqual(one.drauu.getStrokes())
    expect(two.drauu.canUndo()).toBe(false)
  })

  it('rejects unsupported and broken snapshots', () => {
    const { drauu } = setup()
    expect(() => drauu.deserialize({ version: 2, strokes: [] } as any)).toThrow('unsupported snapshot')
    expect(() => drauu.deserialize({ version: 1, strokes: [{ id: 's' }] } as any)).toThrow('invalid stroke')
  })
})

describe('clear', () => {
  it('the master clears everything', () => {
    const { a, b } = pair()
    gesture(a.svg, LINE)
    gesture(b.svg, [[0, 50], [100, 50]])
    expect(a.drauu.clear()).toBe(true)
    expect(a.drauu.getStrokes()).toHaveLength(0)
    expect(b.drauu.getStrokes()).toHaveLength(0)
  })

  it('others clear only their own strokes', () => {
    const { a, b } = pair({ session: { master: false } })
    gesture(a.svg, LINE)
    gesture(b.svg, [[0, 50], [100, 50]])
    expect(b.drauu.clear('all')).toBe(false)
    expect(b.drauu.clear()).toBe(true)
    expect(a.drauu.getStrokes().map(s => s.clientId)).toEqual(['a'])
  })
})

describe('serverOrder', () => {
  it('keeps local changes pending until confirmed', () => {
    const { drauu, svg } = setup({ session: { serverOrder: true } })
    const ops: Operation[] = []
    drauu.on('operation', op => ops.push(op))
    gesture(svg, LINE)

    // the echo from the server confirms the operation
    expect(drauu.applyOperation(ops[0])).toBe(true)
    expect(drauu.getStrokes()).toHaveLength(1)
    expect(drauu.rejectOperation(ops[0].id)).toBe(false)
  })

  it('takes back a rejected operation', () => {
    const { drauu, svg } = setup({ session: { serverOrder: true } })
    const ops: Operation[] = []
    const rejected = vi.fn()
    drauu.on('operation', op => ops.push(op))
    drauu.on('rejected', rejected)
    gesture(svg, LINE)

    expect(drauu.rejectOperation(ops[0].id)).toBe(true)
    expect(drauu.getStrokes()).toHaveLength(0)
    expect(drauu.canUndo()).toBe(false)
    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ id: ops[0].id }))
  })

  it('drops a pending cut when another client erased the stroke first', () => {
    const a = setup({ session: { clientId: 'a', serverOrder: true } })
    const b = setup({ session: { clientId: 'b' } })
    const aOps: Operation[] = []
    const bOps: Operation[] = []
    a.drauu.on('operation', op => aOps.push(op))
    b.drauu.on('operation', op => bOps.push(op))

    gesture(a.svg, LINE)
    a.drauu.applyOperation(aOps[0]) // confirmed
    b.drauu.applyOperation(aOps[0])

    // A cuts the line, B removes it; the server orders B first
    a.drauu.mode = 'eraseLine'
    a.drauu.brush.eraserMode = 'partial'
    gesture(a.svg, across(50))
    b.drauu.mode = 'eraseLine'
    gesture(b.svg, across(20))

    const rejected = vi.fn()
    a.drauu.on('rejected', rejected)
    a.drauu.applyOperation(bOps[0])

    expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ type: 'replace' }))
    expect(a.drauu.getStrokes()).toHaveLength(0)
  })
})
