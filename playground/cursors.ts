import type { CursorOptions } from 'drauu-extended'

/**
 * One cursor set for every client of the app: each user sees it as the
 * pointer, and sees the others with the same images in their colors.
 * `currentColor` becomes the brush color of that user.
 */
// #region cursors
export const cursors: CursorOptions = {
  // a pen whose tip is the hotspot
  default: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <path d="M3 21l1.6-5.2L16.4 4a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.2 19.4z" fill="currentColor" stroke="white" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M3 21l1.6-5.2 3.6 3.6z" fill="white"/>
    </svg>`,
    x: 3,
    y: 21,
  },
  modes: {
    // a dot for the laser pointer
    laser: {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16">
        <circle cx="8" cy="8" r="5" fill="currentColor" stroke="white" stroke-width="2"/>
      </svg>`,
      x: 8,
      y: 8,
    },
    // shapes are easier to place with a crosshair
    line: 'crosshair',
    rectangle: 'crosshair',
    ellipse: 'crosshair',
  },
}
// #endregion cursors
