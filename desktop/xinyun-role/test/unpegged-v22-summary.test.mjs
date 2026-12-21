import test from 'node:test';
import assert from 'node:assert/strict';

import { expireUnpegged } from '../../../app/dist/core/memory/unpegged-expiry.js';

test('v22 空摘要不再卡死 unpegged 过期：空串摘要可读，仍按 TTL 决定留/删', () => {
  const store = {
    unpegged: {
      items: [
        { segmentId: '2026-12-24#上午', summary: '', sentences: [1], at: 1000 },
        { segmentId: '2026-12-20#下午', summary: '', sentences: [2], at: 0 },
      ],
      expireAt: 0,
    },
  };
  const reading = expireUnpegged(store, 1500, 1000);
  assert.equal(reading.kept, 1);
  assert.equal(reading.dropped, 1);
  assert.equal(reading.keptIds[0], '2026-12-24#上午@1000');
  assert.equal(reading.store.unpegged.items[0].summary, '');
});
