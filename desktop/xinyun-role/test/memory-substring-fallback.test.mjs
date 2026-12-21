import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { dataDir } from './_fixtures.mjs';
import { recallMemories } from '../lib/memory-recall.js';

test('分词表抽不出词时，memory_recall 仍按原词子串命中记忆', () => {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-recall-fallback-'));
  const runtimeDir = join(root, 'runtime');
  try {
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(join(runtimeDir, 'memory.json'), JSON.stringify({
      schema: 'memory-library/v1',
      entries: [{ id: 'm1', text: '我小时候住在山里，这件事你要记牢。', source: 'xinyun:turn' }],
    }), 'utf8');
    const hit = recallMemories({ runtimeDir, dataDir, query: '小时候', now: 1790000000 });
    assert.ok(hit.hits.length >= 1, JSON.stringify(hit.trail));
    assert.match(hit.hits[0].text, /山里/u);
    assert.equal(hit.hits[0].level, 'exact');
    assert.deepEqual(hit.hits[0].whyRetrieved.degraded, ['substring-fallback']);

    const miss = recallMemories({ runtimeDir, dataDir, query: '完全不存在', now: 1790000000 });
    assert.equal(miss.hits.length, 0);
    assert.match(miss.trail.emptyReason, /没有直接子串命中/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
