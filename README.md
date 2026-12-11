# Drauu Extended

A lightweight, headless SVG drawing library for the browser.

An extended fork of [Drauu](https://github.com/antfu/drauu),
originally created by Anthony Fu.

The goal of this project is to provide a flexible and extensible
drawing engine with additional tools and object manipulation capabilities.

## Features

- Framework-independent
- SVG-based, scalable and serializable
- Headless — build your own interface
- Freehand drawing
- Stylus and pressure support
- Lines and arrows
- Rectangles and ellipses
- Eraser with a radius: whole strokes or cutting parts
- Custom stroke colors and widths
- Shape fill and rounded corners
- Dashed and dotted lines
- Undo / Redo
- Pan & zoom (wheel, trackpad, Space + drag, middle button, hand tool, pinch)
- Works with an external camera (maps, game engines), brush size in screen pixels
- Data model with operations for real-time collaboration, master role
- Serialization of the session (JSON snapshot)
- Live cursors, strokes in progress and a laser pointer for others
- Read-only mode
- SVG serialization

## Installation

The package is currently under development and has not yet
been published to npm.

## Usage

```html
<svg id="svg" style="touch-action: none"></svg>
```

```ts
import { createDrauu } from "drauu-extended"

const drauu = createDrauu({
	el: "#svg",
	brush: { mode: "draw", color: "skyblue", size: 5 },
})

drauu.brush.color = "red"
drauu.mode = "rectangle"
drauu.undo()
```

Everything else is opt-in:

```ts
createDrauu({
	el: "#svg",
	viewport: { wheel: "zoom", minZoom: 0.1, maxZoom: 20 }, // pan & zoom
	session: { clientId: user.id, master: isOwner, meta: { name: user.name } },
	presence: { laserTrail: 1000 }, // cursors, live strokes, laser
	cursor: { default: { svg: penSvg, x: 3, y: 21 } }, // one cursor for everybody
	readonly: false,
})

// collaboration: two channels, both plain JSON, any number of clients
drauu.on("operation", (op) => socket.send(op)) // reliable: the drawing
drauu.on("ephemeral", (msg) => socket.send(msg)) // lossy: cursors, live strokes
// on the other side: drauu.applyOperation(op) / drauu.applyEphemeral(msg)
// a server may order operations and reject conflicts: session.serverOrder,
// validateOperation() and applyOperationToStrokes() (DOM-free)

// persistence
const snapshot = drauu.serialize()
drauu.deserialize(snapshot)
```

## Documentation

**Live: [playground and API reference](https://semisweetdemon.github.io/drauu-extended/)**

The API reference lives in the playground, with examples taken from the code
of the demos. To run it locally:

```bash
pnpm dev # then open http://localhost:3333/docs.html
```

| Page             | What it shows                                        |
| ---------------- | ---------------------------------------------------- |
| `/`              | All tools, pan & zoom, export                        |
| `/session.html`  | Two clients: operations, presence, master, read only |
| `/external.html` | drauu driven by an external camera with inertia      |
| `/docs.html`     | API reference                                        |

## Development

```bash
git clone https://github.com/semisweetdemon/drauu-extended.git
cd drauu-extended

pnpm install
pnpm dev
```

Build the library:

```bash
pnpm build
```

Run ESLint:

```bash
pnpm lint
```

## Packages

| Package             | Description         |
| ------------------- | ------------------- |
| drauu-extended      | Public library API  |
| drauu-extended-core | Core drawing engine |

## Credits

Based on [Drauu](https://github.com/antfu/drauu)
by [Anthony Fu](https://github.com/antfu).

The original project was inspired by:

- [scribby](https://github.com/naknomum/scribby)
- [excalidraw](https://github.com/excalidraw/excalidraw)
- [draw](https://github.com/amoshydra/draw)
- [live-draw](https://github.com/antfu/live-draw)

Extended and maintained by
[semisweetdemon](https://github.com/semisweetdemon).

## License

[MIT](./LICENSE)
