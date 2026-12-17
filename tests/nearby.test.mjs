import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedWishPhotos, distanceLabel, nearbyTarget, wishTag } from '../src/data/nearby.ts';

test('nearby distance format', () => {
  assert.equal(distanceLabel(350), '350m');
  assert.equal(distanceLabel(1200), '1.2km');
});

test('nearby details preserve original memory identities', () => {
  assert.deepEqual(nearbyTarget({ kind: 'shared', memory_id: 's' }, []), { sharedMemoryId: 's' });
  assert.deepEqual(nearbyTarget({ kind: 'saved', memory_id: 's' }, []), { savedMemoryId: 's' });
  assert.deepEqual(nearbyTarget({ kind: 'saved', memory_id: 's' }, [{ id: 's' }]), { localMemoryId: 's' });
  assert.deepEqual(nearbyTarget({ kind: 'local', memory_id: 'p' }, []), { localMemoryId: 'p' });
});

test('only current-account confirmed wish photos with a name and address are eligible', () => {
  const photo = { id: 'p', savedBy: 'a', tags: [wishTag], createdAt: '2026-12-17', screenshot: { place: { verification: 'user_confirmed', name: 'Cafe', address: 'Address' } } };
  assert.equal(confirmedWishPhotos([photo], 'a').length, 1);
  assert.equal(confirmedWishPhotos([photo], 'b').length, 0);
  assert.equal(confirmedWishPhotos([{ ...photo, tags: [] }], 'a').length, 0);
  assert.equal(confirmedWishPhotos([{ ...photo, screenshot: { place: { ...photo.screenshot.place, address: '' } } }], 'a').length, 0);
});
