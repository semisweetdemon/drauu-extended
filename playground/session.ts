/**
 * Example: a shared session.
 *
 * Four drauu instances stand for four users, and a tiny in-page server
 * stands for your backend. Every local change is emitted as an `operation`
 * and sent to the server. The server applies operations one by one, rejects
 * conflicting ones (`validateOperation`) and sends accepted ones to everybody,
 * the sender included. Clients run with `session.serverOrder`, so their own
 * changes show at once and are taken back if the server rejects them.
 * The master may clear everything, guests only their own strokes.
 * The server keeps the snapshot in localStorage.
 */
import type { Drauu, DrawingMode, Operation, Snapshot, Stroke } from 'drauu-extended'
import { applyOperationToStrokes, createDrauu, isValidOperation, validateOperation } from 'drauu-extended'
import { cursors } from './cursors'
import 'virtual:windi.css'
import './style.css'

const STORAGE_KEY = 'drauu-session-demo'
const logEl = document.getElementById('log')!
const latencyEl = document.getElementById('latency') as HTMLInputElement

function log(text: string) {
  logEl.textContent = `${new Date().toLocaleTimeString()}  ${text}\n${logEl.textContent}`.slice(0, 5000)
}

function describe(op: Operation) {
  switch (op.type) {
    case 'add': return `add ${op.strokes.map(s => s.type).join(', ')}`
    case 'remove': return `remove ${op.ids.length}`
    case 'replace': return `replace ${op.remove.length} → ${op.add.length} pieces`
    case 'clear': return 'clear all'
  }
}

interface Client {
  name: string
  master: boolean
  drauu: Drauu
}

function createClient(root: HTMLElement, name: string, master: boolean, color: string): Client {
  root.innerHTML = `
    <div class="toolbar"><div class="toolbar-row">
      <span class="label"><b>${name}</b> · ${master ? 'master' : 'guest'}</span>
      <div class="group">
        <button data-mode="stylus" class="active" title="Stylus">✍️</button>
        <button data-mode="rectangle" title="Rectangle">▭</button>
      </div>
      <div class="group">
        <button data-mode="eraseLine" data-eraser="stroke" title="Eraser: whole strokes">🧹</button>
        <button data-mode="eraseLine" data-eraser="partial" title="Eraser: cut parts">✂️</button>
        <button data-mode="laser" title="Laser pointer (not stored)">🔦</button>
      </div>
      <div class="group">
        <button data-action="undo" title="Undo own change">↩️</button>
        <button data-action="redo" title="Redo">↪️</button>
      </div>
      <div class="group">
        ${master ? '<button data-action="clear-all" class="text" title="Master only">clear all</button>' : ''}
        <button data-action="clear-own" class="text">clear mine</button>
      </div>
      ${master
        ? ''
        : `<label class="toggle"><input data-action="erase-others" type="checkbox" checked> may erase others</label>
           <label class="toggle"><input data-action="readonly" type="checkbox"> read only</label>`}
    </div></div>
    <svg></svg>`

  // #region session-create
  const drauu = createDrauu({
    el: root.querySelector('svg')!,
    brush: { mode: 'stylus', color, size: 4, eraserSize: 24 },
    session: { clientId: name.toLowerCase(), master, meta: { name }, serverOrder: true },
    presence: { laserTrail: 1000 },
    cursor: cursors, // the same for every client
  })
  // #endregion session-create

  const modeButtons = Array.from(root.querySelectorAll<HTMLElement>('[data-mode]'))
  modeButtons.forEach((el) => {
    el.addEventListener('mousedown', e => e.preventDefault())
    el.addEventListener('click', () => {
      modeButtons.forEach(b => b.classList.toggle('active', b === el))
      drauu.mode = el.dataset.mode as DrawingMode
      if (el.dataset.eraser)
        drauu.brush.eraserMode = el.dataset.eraser as 'stroke' | 'partial'
    })
  })
  // #region session-buttons
  root.querySelector('[data-action="undo"]')!.addEventListener('click', () => drauu.undo())
  root.querySelector('[data-action="redo"]')!.addEventListener('click', () => drauu.redo())
  root.querySelector('[data-action="clear-all"]')?.addEventListener('click', () => drauu.clear('all'))
  root.querySelector('[data-action="clear-own"]')!.addEventListener('click', () => drauu.clear('own'))
  // #endregion session-buttons
  root.querySelector<HTMLInputElement>('[data-action="erase-others"]')?.addEventListener('change', (e) => {
    drauu.options.session!.eraseOthers = (e.target as HTMLInputElement).checked
  })
  // #region readonly-toggle
  root.querySelector<HTMLInputElement>('[data-action="readonly"]')?.addEventListener('change', (e) => {
    drauu.readonly = (e.target as HTMLInputElement).checked
  })
  // #endregion readonly-toggle

  return { name, master, drauu }
}

const clients = [
  createClient(document.getElementById('client-a')!, 'Anna', true, '#2656bf'),
  createClient(document.getElementById('client-b')!, 'Boris', false, '#ed153d'),
  createClient(document.getElementById('client-c')!, 'Clara', false, '#30bd20'),
  createClient(document.getElementById('client-d')!, 'Daniel', false, '#c24aed'),
]

/** one network hop: half of the round trip */
function send(fn: () => void) {
  if (latencyEl.checked)
    setTimeout(fn, 150)
  else
    fn()
}

let ephemeralCount = 0
let ephemeralBytes = 0

// ---------- the server: one place that orders operations ----------

// #region server
let serverStrokes: Stroke[] = []

function receive(op: Operation, from: Client) {
  // data from the network: check its shape first
  if (!isValidOperation(op)) {
    log(`server ✗ ${from.name}: malformed operation`)
    return
  }
  const ids = new Set(serverStrokes.map(s => s.id))
  const forbidden = op.type === 'clear' && !from.master
  if (forbidden || !validateOperation(op, id => ids.has(id))) {
    log(`server ✗ ${from.name}: ${describe(op)} (${forbidden ? 'not allowed' : 'conflict'})`)
    send(() => from.drauu.rejectOperation(op.id))
    return
  }
  serverStrokes = applyOperationToStrokes(serverStrokes, op)
  save()
  // everybody, the sender included: for the sender it is the confirmation
  for (const client of clients)
    send(() => client.drauu.applyOperation(op))
}
// #endregion server

// #region persist
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, strokes: serverStrokes }))
}
// #endregion persist

// #region restore
const saved = localStorage.getItem(STORAGE_KEY)
if (saved) {
  const snapshot = JSON.parse(saved) as Snapshot
  serverStrokes = snapshot.strokes
  for (const client of clients)
    client.drauu.deserialize(snapshot)
  log(`restored ${snapshot.strokes.length} strokes from the saved session`)
}
// #endregion restore

// #region relay
for (const from of clients) {
  from.drauu.on('operation', (op) => {
    log(`${from.name} → ${describe(op)}  (${JSON.stringify(op).length} bytes)`)
    send(() => receive(op, from))
  })

  from.drauu.on('rejected', (op) => {
    log(`${from.name}: ${describe(op)} taken back, someone changed the same stroke first`)
  })

  // cursors, strokes in progress and the laser: not stored, may be lossy
  from.drauu.on('ephemeral', (message) => {
    ephemeralCount++
    ephemeralBytes += JSON.stringify(message).length
    for (const to of clients) {
      if (to !== from)
        send(() => send(() => to.drauu.applyEphemeral(message)))
    }
  })
}
// #endregion relay

const rateEl = document.getElementById('rate')!
setInterval(() => {
  rateEl.textContent = `ephemeral: ${ephemeralCount} msg/s, ${(ephemeralBytes / 1024).toFixed(1)} KB/s`
  ephemeralCount = 0
  ephemeralBytes = 0
}, 1000)

document.getElementById('reset')!.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY)
  log('saved session removed, reload to start empty')
})

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey))
    e.shiftKey ? clients[0].drauu.redo() : clients[0].drauu.undo()
})
