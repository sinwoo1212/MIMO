import test from 'node:test';
import assert from 'node:assert/strict';
import { nearbyIssue, nearbyIssueMessage } from '../src/data/nearbyDiagnostics.ts';
import { inMapProviderArea } from '../src/data/nearby.ts';

test('nearby diagnostics distinguish missing migrations, permissions, provider and GPS errors without raw details', () => {
  assert.equal(nearbyIssue({code:'PGRST202',message:'secret-value'},'query'),'schema');
  assert.equal(nearbyIssue({code:'42703'},'sync'),'schema');
  assert.equal(nearbyIssue({context:{status:404}},'taste'),'schema');
  assert.equal(nearbyIssue({context:{status:503}},'taste'),'provider');
  assert.equal(nearbyIssue({context:{status:429}},'taste'),'quota');
  assert.equal(nearbyIssue({code:'42501'},'query'),'authorization');
  assert.equal(nearbyIssue(new Error('Location timeout'),'location'),'location_timeout');
  assert.equal(nearbyIssue(new Error('Network request failed'),'query'),'network');
  assert(!nearbyIssueMessage('schema').includes('secret-value'));
});

test('a Korean test position is supported but an overseas emulator default position is not', () => {
  assert(inMapProviderArea({latitude:35.18,longitude:129.08}));
  assert(!inMapProviderArea({latitude:37.42,longitude:-122.08}));
});
