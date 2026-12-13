import type { Brush, CursorImage, CursorOptions, CursorStyle, DrawingMode } from './types'

/**
 * The cursor configured for a mode: `cursor.modes[mode]`, else `cursor.default`.
 * Only what the app configured, no built-in fallbacks.
 */
export function configuredCursor(options: CursorOptions | undefined, mode: DrawingMode | undefined): CursorStyle | undefined {
  if (!options)
    return undefined
  // `mode` may come from the network: only look up own keys
  if (mode && options.modes && Object.prototype.hasOwnProperty.call(options.modes, mode))
    return options.modes[mode]
  return options.default
}

/**
 * The cursor of this client: `modes[mode]`, else a built-in one for the pan
 * tool (hand) and the eraser (circle of its size), else `default`.
 */
export function localCursor(options: CursorOptions | undefined, brush: Brush): CursorStyle | undefined {
  const mode = brush.mode ?? 'stylus'
  if (options?.modes && Object.prototype.hasOwnProperty.call(options.modes, mode) && options.modes[mode])
    return options.modes[mode]
  if (mode === 'pan')
    return 'grab'
  if (mode === 'eraseLine')
    return eraserCursor(brush.eraserSize ?? 16)
  return options?.default
}

/** A circle as big as the eraser, in screen pixels. */
function eraserCursor(size: number): CursorImage {
  // browsers ignore cursor images above 128px
  const d = Math.max(4, Math.min(126, Math.round(size)))
  const c = d / 2 + 1
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${d + 2}" height="${d + 2}"><circle cx="${c}" cy="${c}" r="${d / 2}" fill="none" stroke="white" stroke-width="2"/><circle cx="${c}" cy="${c}" r="${d / 2}" fill="none" stroke="black" stroke-width="1"/></svg>`,
    x: c,
    y: c,
  }
}

/** The SVG markup with `currentColor` replaced by a color. */
export function colorize(svg: string, color: string) {
  return svg.replace(/currentColor/g, color)
}

/** CSS `cursor` value for a cursor style. */
export function cssCursor(style: CursorStyle, color: string) {
  if (typeof style === 'string')
    return style
  const url = `data:image/svg+xml,${encodeURIComponent(colorize(style.svg, color))}`
  return `url("${url}") ${style.x ?? 0} ${style.y ?? 0}, auto`
}

/** Width and height of the cursor image, from the `width` / `height` of its root element. */
export function cursorSize(svg: string) {
  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? ''
  const read = (name: string) => Number.parseFloat(root.match(new RegExp(`\\b${name}\\s*=\\s*["']?([\\d.]+)`))?.[1] ?? '') || 24
  return { width: read('width'), height: read('height') }
}
