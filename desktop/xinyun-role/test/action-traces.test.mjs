import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir, makeStore, makeMachine, runThrough } from './_fixtures.mjs';
import { executeArchiveSelfEdit } from '../lib/self-edit-store.js';
import { createRoleToolDefinitions } from '../lib/role-tools.js';
import { xinyunPaths } from '../lib/archive-store.js';

test('动作进入、内容不进：便签/认知/说法只落动作句，正文留在各自文件', async () => {
  const t = tempRoot('xinyun-action-traces-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const runtimeDir = archive.runtimeDir;
    const at = 1790000100;

    const note = await executeArchiveSelfEdit(store, archive.archiveId, {
      tool: 'edit_cognition',
      args: { type: 'note', action: 'write', text: '便签里的秘密', about: 'user' },
    }, { at });
    assert.equal(note.ok, true, note.reason);
    assert.equal(note.actionTrace?.entry?.text, '写了便签。', JSON.stringify(note));

    const cognition = await executeArchiveSelfEdit(store, archive.archiveId, {
      tool: 'edit_cognition',
      args: { type: 'self', action: 'write', text: '认知里的秘密' },
    }, { at: at + 1 });
    assert.equal(cognition.ok, true, cognition.reason);
    assert.equal(cognition.actionTrace?.entry?.text, '改了自己的认知。');

    const definitions = createRoleToolDefinitions({
      store, archiveId: archive.archiveId, sessionId: 'sess-action', dataDir: realDataDir,
      nowSeconds: () => at + 2,
    });
    const remember = definitions.find((definition) => definition.name === 'lexicon_remember');
    const lexicon = await remember.execute({
      说法: '今晚月色真美', 读法: '想你了', 强弱: 'strong', 类别: '典故/文学',
    }, { signal: new AbortController().signal });
    assert.equal(lexicon.ok, true, JSON.stringify(lexicon));
    assert.equal(lexicon.actionTrace?.entry?.text, '记下了一个说法。');

    const recall = definitions.find((definition) => definition.name === 'memory_recall');
    const noteHits = await recall.execute({ action: 'note' }, { signal: new AbortController().signal });
    assert.equal(noteHits.empty, false, JSON.stringify(noteHits));
    assert.equal(noteHits.hits.length, 1);
    assert.equal(noteHits.hits[0].meta.kind, 'action');
    assert.equal(noteHits.hits[0].meta.action, 'note');
    assert.equal(typeof noteHits.hits[0].meta.atText, 'string');
    assert.match(noteHits.content, /写便签/u);
    const previous = await recall.execute({
      before: `act-lexicon-${at + 2}`, limit: 1,
    }, { signal: new AbortController().signal });
    assert.equal(previous.empty, false, JSON.stringify(previous));
    assert.equal(previous.hits.length, 1);
    assert.equal(previous.hits[0].text, '改了自己的认知。');
    assert.match(previous.content, /在 act-lexicon-/u);

    const memory = JSON.parse(readFileSync(xinyunPaths(runtimeDir).memoryPath, 'utf8'));
    const actions = memory.entries.filter((entry) => entry.kind === 'action').map((entry) => entry.text);
    assert.deepEqual(actions.sort(), ['写了便签。', '记下了一个说法。', '改了自己的认知。'].sort());
    const memoryText = JSON.stringify(memory);
    for (const secret of ['便签里的秘密', '认知里的秘密', '今晚月色真美', '想你了']) {
      assert.equal(memoryText.includes(secret), false, `内容不进记忆：${secret}`);
    }
    const side = JSON.parse(readFileSync(xinyunPaths(runtimeDir).cognitionSidePath, 'utf8'));
    assert.equal(JSON.stringify(side).includes('便签里的秘密'), true, '便签正文只留在便签文件');
  } finally {
    t.cleanup();
  }
});
