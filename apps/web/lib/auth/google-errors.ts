import {LoginError} from './primitives.ts';

export class GoogleAccountNotLinkedError extends LoginError {
  constructor(){super('UNAUTHORIZED');}
}

export function googleCallbackFailure(error:unknown){
  return error instanceof GoogleAccountNotLinkedError?'link-required':'failed';
}
