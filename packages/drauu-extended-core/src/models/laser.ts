import { BaseModel } from './base'

/**
 * Laser pointer. It only tracks the pointer: the trail is rendered by the
 * presence layer and shared through the ephemeral channel, never stored.
 */
export class LaserModel extends BaseModel {
  override onMove() {
    return true
  }
}
