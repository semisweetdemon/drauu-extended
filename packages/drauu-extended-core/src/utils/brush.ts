import type { Brush } from '../types'
import { D } from '.'

/**
 * Decimal places needed to keep sub-pixel accuracy when one screen pixel
 * equals `pixelSize` world units. Gives `D` (2) at 1:1, more when zoomed in,
 * fewer (smaller output) when zoomed out.
 */
export function precisionFor(pixelSize: number) {
  if (!Number.isFinite(pixelSize) || pixelSize <= 0)
    return D
  return Math.min(10, Math.max(0, Math.ceil(-Math.log10(pixelSize)) + D))
}

function scaleDasharray(value: string, scale: number) {
  const parts = value.trim().split(/[\s,]+/)
  const nums = parts.map(Number)
  // lengths with units or percentages are left untouched
  if (nums.some(n => !Number.isFinite(n)))
    return value
  return nums.map(n => +(n * scale).toPrecision(6)).join(' ')
}

/**
 * Brush with all lengths converted to world units for a stroke.
 *
 * With `sizeUnit: 'screen'` lengths are screen pixels at the moment the
 * stroke starts, so they are multiplied by `pixelSize`
 * (world units per screen pixel).
 */
export function resolveBrush(brush: Brush, pixelSize: number): Brush {
  if (brush.sizeUnit !== 'screen' || pixelSize === 1)
    return { ...brush }

  const s = pixelSize
  const resolved: Brush = { ...brush, size: brush.size * s }
  if (brush.cornerRadius)
    resolved.cornerRadius = brush.cornerRadius * s
  if (brush.dasharray)
    resolved.dasharray = scaleDasharray(brush.dasharray, s)
  if (brush.stylusOptions) {
    const o = { ...brush.stylusOptions }
    if (typeof o.size === 'number')
      o.size *= s
    if (o.start && typeof o.start.taper === 'number')
      o.start = { ...o.start, taper: o.start.taper * s }
    if (o.end && typeof o.end.taper === 'number')
      o.end = { ...o.end, taper: o.end.taper * s }
    resolved.stylusOptions = o
  }
  return resolved
}
