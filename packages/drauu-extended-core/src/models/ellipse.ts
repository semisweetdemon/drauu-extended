import type { StrokeType } from '../types'
import { RectModel } from './rect'

export class EllipseModel extends RectModel {
  protected override type: StrokeType = 'ellipse'

  override style(overrides?: Parameters<RectModel['style']>[0]) {
    const style = super.style(overrides)
    delete style.cornerRadius
    return style
  }
}
