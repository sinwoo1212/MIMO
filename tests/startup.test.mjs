import test from 'node:test';
import assert from 'node:assert/strict';
import { startupPhase } from '../src/onboarding/startup.ts';

const ready = { prepared: true, appReady: true, authReady: true, animationDone: true };
test('startup keeps the splash visible until both preparation and animation finish', () => {
  for (const key of Object.keys(ready)) assert.equal(startupPhase({ ...ready, [key]: false }), 'splash');
  assert.equal(startupPhase(ready), 'app');
});
test('startup errors remain recoverable even before assets or animation are ready', () => {
  assert.equal(startupPhase({ prepared: false, appReady: false, authReady: false, animationDone: false, error: 'read failed' }), 'error');
  assert.equal(startupPhase({ ...ready, error: 'read failed' }), 'error');
});
