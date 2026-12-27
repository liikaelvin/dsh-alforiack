/** test/expectation.test.mjs —— 期待窗口的路径/轴/只读工具（写入与结算在 expectation-mirror.test.mjs） */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  expectationAxesOfSnapshot, expectationPathsOf, longingOfStore, cloneExpectationResult,
} from '../lib/expectation.js';
import { runExpectationMirror } from '../lib/expectation-mirror.js';
import { tempRoot, dataDir, makeStore, makeMachine, runThrough } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

test('expectation 只读工具：路径显式、轴取断面、结果拷贝不丢字段、missing 给 gap 不抛出', async () => {
  const t = tempRoot('xinyun-expectation-readonly-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const snapshot = readJson(xinyunPaths(archive.runtimeDir).snapshotPath);
    const paths = expectationPathsOf({ dataDir, runtimeDir: archive.runtimeDir });
    assert.equal(paths.configFile, join(dataDir, 'expectation.json'));
    assert.equal(paths.storeFile, join(archive.runtimeDir, 'expectations.json'));
    assert.throws(() => expectationPathsOf({ dataDir }), /runtimeDir/);
    const axes = expectationAxesOfSnapshot(snapshot);
    assert.equal(typeof axes.volatility, 'number');
    assert.equal(typeof axes.conscientiousness, 'number');

    const result = runExpectationMirror({ snapshot, atMs: snapshot.at * 1000 + 1000, dataDir, runtimeDir: archive.runtimeDir });
    assert.equal(result.status, 'ok');
    assert.equal(result.driverValues, null);
    assert.deepEqual(readJson(paths.storeFile).records, []);
    const copied = cloneExpectationResult({ ...result, gaps: [' a ', '', 'b'] });
    assert.equal(copied.schema, 'xinyun-expectation-turn/v1');
    assert.deepEqual(copied.gaps, ['a', 'b']);
    assert.notEqual(copied, result);
  } finally { t.cleanup(); }
});
