import type { AuthenticatedSession } from './service.ts';
import { LoginError } from './primitives.ts';
// A short login code does not replace step-up for voucher ownership/spending.
export function requireSensitiveSession(actor:AuthenticatedSession){
 if(actor.primaryMethod&&actor.primaryMethod!=='PASSWORD'&&!actor.freshMfa)throw new LoginError('MFA_REQUIRED');
}
