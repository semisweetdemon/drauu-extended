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
- Eraser
- Custom stroke colors and widths
- Shape fill and rounded corners
- Dashed and dotted lines
- Undo / Redo
- SVG serialization

## Installation

The package is currently under development and has not yet
been published to npm.

## Usage

```html
<svg id="svg"></svg>
```

```ts
import { createDrauu } from "drauu-extended"

const drauu = createDrauu({
	el: "#svg",
	brush: {
		mode: "draw",
		color: "skyblue",
		size: 5,
	},
})

drauu.brush.color = "red"
drauu.mode = "rectangle"
```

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
