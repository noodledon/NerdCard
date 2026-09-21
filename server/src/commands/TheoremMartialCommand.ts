import { AttackHpCommand, type AttackHpPayload } from './AttackHpCommand.js';

/**
 * Pythagoras Strike (act-martial-theorem-001). No precondition: no
 * domain produces a "right triangle" board in v1. The card resolves
 * as a plain catalog-damage attack.
 */
export class TheoremMartialCommand extends AttackHpCommand {
  execute(payload: AttackHpPayload) {
    return super.execute(payload);
  }
}
