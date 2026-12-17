import test from 'node:test';
import assert from 'node:assert/strict';
import { tasteSeeds, selectTastePlaces } from '../supabase/functions/recommend-places/model.ts';

const memory = (id, category, kind = 'saved', sender_id = 'me', tags = []) => ({ kind, sender_id, tags, place: { provider: 'kakao', provider_place_id: id, category, name: `장소 ${id}`, address: `주소 ${id}` } });

test('taste seeds prioritize personal memories, collapse duplicates, exclude received-only and sensitive places', () => {
  const rows = [memory('1','음식점 > 카페','saved','me',['가고 싶어']), memory('1','음식점 > 카페'), memory('2','음식점 > 카페','shared','me'), memory('3','음식점 > 한식','shared','friend'), memory('4','병원')];
  assert.deepEqual(tasteSeeds(rows,'me'), [{ keyword: '카페', weight: 4 }]);
});

test('recommendations are new verified-category places within radius, deduped and ranked', () => {
  const seed = { keyword: '카페', weight: 3 };
  const place = (id, distance, category = '음식점 > 카페', name = `장소 ${id}`, address = `주소 ${id}`) => ({ id, place_name: name, category_name: category, address_name: address, distance: String(distance), place_url: 'https://untrusted.example' });
  const rows = [memory('1','음식점 > 카페')];
  const groups = [{ seed, documents: [place('1',10),place('2',250),place('2',250),place('3',100),place('4',6000),place('5',40,'음식점 > 한식'),place('6',30,'음식점 > 카페','장소 1','주소 1')] }];
  const result = selectTastePlaces(rows, groups, 5000);
  assert.deepEqual(result.map(item => [item.id,item.url]), [['3','https://place.map.kakao.com/3'],['2','https://place.map.kakao.com/2']]);
});
