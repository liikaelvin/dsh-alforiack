import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir } from './_fixtures.mjs';
import { runBeliefReflection } from '../lib/belief-reflection.js';
import { buildChainOf } from '../../../app/dist/core/memory/blockchain.js';
import { writeTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';

/**
 * 模拟外部条件：新面桩已有一条被回忆的索引（recallCount=1）。
 * 走真实信念反思 agent 的门/两次阅读/落库；LLM 文本用假模型，不冒充真实模型。
 */
test('模拟回忆跨档：F13/F14/F15 新面通过真实 belief 门并落 beliefs', async () => {
  const t = tempRoot('xinyun-motif-belief-sim-');
  try {
    const at = Date.UTC(2026, 11, 18, 2, 0, 0) / 1000;
    const seg = daypartKeyOf(at).key;
    for (const [face, peg] of [['F13', 'F13-P2'], ['F14', 'F14-P2'], ['F15', 'F15-P2']]) {
      const runtimeDir = join(t.dir, face, 'app', 'runtime');
      mkdirSync(runtimeDir, { recursive: true });
      const dataDir = join(t.dir, face, 'data');
      mkdirSync(dataDir, { recursive: true });
      copyFileSync(join(realDataDir, 'belief-params.json'), join(dataDir, 'belief-params.json'));
      copyFileSync(join(realDataDir, 'motifs.json'), join(dataDir, 'motifs.json'));

      const ref = `raw#${seg}#1`;
      const chain = buildChainOf([{
        seg,
        entries: [{ ref, at, text: '用户：我在意这件事。', tokens: ['我'] }],
      }]);
      writeTopicStore(join(runtimeDir, 'topic-store.json'), {
        pegs: [],
        unpegged: { items: [], expireAt: at },
        tooGenericPool: { items: [] },
        rawRecords: [],
        blocks: chain,
      });
      writeFileSync(join(runtimeDir, 'memory-index.json'), JSON.stringify({
        kind: 'memory-index',
        version: 'memory-index/v1',
        entries: [{ ref, pegs: [peg], emotion: 0, marks: [], recallCount: 1, chainRefs: [] }],
      }, null, 2));

      const surveyReply = JSON.stringify({
        enough: true, notes: '回忆跨档；看见一个关于自己的稳定结论', patterns: ['会在意这件事'],
        candidates: [{ text: '我会在意这件事', refs: [ref], why: '模拟外部条件：回忆跨档' }],
      });
      const finalReply = JSON.stringify({
        abstain: false, why: '两次阅读都指向同一结论',
        add: [{ text: '我会在意这件事', refs: [ref], counters: [], why: '模拟外部条件：回忆跨档' }],
        revise: [], ascend: [], tension: [], resolve: [],
      });
      const reading = await runBeliefReflection({
        runtimeDir,
        dataDir,
        at,
        llm: {
          async complete(request) {
            return request.system.includes('第一次阅读') ? surveyReply : finalReply;
          },
        },
      });
      assert.equal(reading.ok, true, `${face}: ${JSON.stringify(reading)}`);
      assert.equal(reading.possible.length, 1, `${face} 应过门`);
      assert.equal(reading.possible[0].peg, peg);
      assert.equal(reading.possible[0].reasons.includes('recall-tier-crossed'), true);
      assert.equal(reading.calls, 2, `${face} 两次阅读`);
      assert.deepEqual(reading.created, [peg], `${face} 应产生信念`);
      assert.equal(reading.written, true);
    }
  } finally {
    t.cleanup();
  }
});
