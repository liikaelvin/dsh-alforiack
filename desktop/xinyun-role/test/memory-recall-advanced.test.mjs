import test from 'node:test';
import assert from 'node:assert/strict';

import { recallMemories } from '../lib/memory-recall.js';
import { dataDir as realDataDir } from './_fixtures.mjs';

const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000 - 8 * 3600;
const AT = (h) => SEC(2026, 12, 20, h);

function fixtureEntries() {
  return [
    { id: 'm-1', text: '早上吃了面', at: AT(8), source: 'xinyun:turn' },
    { id: `act-note-${AT(10)}`, kind: 'action', text: '写了便签。', when: AT(10), origin: 'idle' },
    { id: `act-sleep-${AT(11)}`, kind: 'action', text: '去睡觉了。', when: AT(11), origin: 'world' },
    { id: `act-cognition-${AT(12)}`, kind: 'action', text: '改了自己的认知。', when: AT(12), origin: 'idle' },
  ];
}

test('记忆检索：按时间范围/行为/类型，以及“某件事之前/之后最近一件事”', () => {
  const now = AT(14);
  const entries = fixtureEntries();

  const day = recallMemories({ entries, dataDir: realDataDir, now, from: '2026-12-20', to: '2026-12-20' });
  assert.equal(day.hits.length, 4);
  assert.equal(day.trail.order, 'time_desc');
  assert.equal(day.hits[0].text, '改了自己的认知。');
  assert.equal(day.hits[0].atText, '2026-12-20 12:00:00');
  assert.equal(day.hits[0].kind, 'action');
  assert.equal(day.hits[0].action, 'cognition');
  assert.equal(day.hits[0].agoSeconds, 7200);
  assert.equal(day.hits[0].atIso, new Date(AT(12) * 1000).toISOString());

  const byAction = recallMemories({ entries, dataDir: realDataDir, now, action: 'note' });
  assert.equal(byAction.hits.length, 1);
  assert.equal(byAction.hits[0].text, '写了便签。');
  assert.equal(byAction.hits[0].action, 'note');
  assert.equal(byAction.trail.action, 'note');

  const byKind = recallMemories({ entries, dataDir: realDataDir, now, kind: 'conversation' });
  assert.equal(byKind.hits.length, 1);
  assert.equal(byKind.hits[0].memoryId, 'm-1');

  const prev = recallMemories({
    entries, dataDir: realDataDir, now, before: `act-cognition-${AT(12)}`, limit: 1,
  });
  assert.equal(prev.hits.length, 1);
  assert.equal(prev.hits[0].text, '去睡觉了。');
  assert.equal(prev.hits[0].action, 'sleep');
  assert.equal(prev.trail.order, 'time_desc');

  const next = recallMemories({ entries, dataDir: realDataDir, now, after: 'm-1', limit: 1 });
  assert.equal(next.hits.length, 1);
  assert.equal(next.hits[0].text, '写了便签。');
  assert.equal(next.trail.order, 'time_asc');

  const page = recallMemories({
    entries, dataDir: realDataDir, now, order: 'time_asc', limit: 2, offset: 1,
  });
  assert.deepEqual(page.hits.map((hit) => hit.text), ['写了便签。', '去睡觉了。']);
  assert.deepEqual(page.hits.map((hit) => hit.rank), [2, 3]);

  const blank = recallMemories({ entries, dataDir: realDataDir, now });
  assert.equal(blank.hits.length, 0);
  assert.match(blank.trail.emptyReason, /检索词为空/u);

  assert.throws(
    () => recallMemories({ entries, dataDir: realDataDir, now, before: '不存在的 id' }),
    /找不到锚点/u,
  );
});
