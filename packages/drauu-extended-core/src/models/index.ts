import type { Drauu } from '../drauu'
import type { DrawingMode } from '../types'
import type { BaseModel } from './base'

import { DrawModel } from './draw'
import { EllipseModel } from './ellipse'
import { EraserModel } from './eraser'
import { LaserModel } from './laser'
import { LineModel } from './line'
import { PanModel } from './pan'
import { RectModel } from './rect'
import { StylusModel } from './stylus'

export function createModels(drauu: Drauu): Record<DrawingMode, BaseModel> {
  return {
    draw: new DrawModel(drauu),
    stylus: new StylusModel(drauu),
    line: new LineModel(drauu),
    rectangle: new RectModel(drauu),
    ellipse: new EllipseModel(drauu),
    eraseLine: new EraserModel(drauu),
    pan: new PanModel(drauu),
    laser: new LaserModel(drauu),
  }
}

export { BaseModel } from './base'
export { DrawModel, EllipseModel, EraserModel, LaserModel, LineModel, PanModel, RectModel, StylusModel }
