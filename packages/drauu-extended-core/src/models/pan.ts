import { BaseModel } from './base'

/**
 * Hand tool. Panning itself is handled by the viewport controller,
 * this model only exists so `pan` can be used as a regular mode.
 */
export class PanModel extends BaseModel {}
