import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildArchiveStateView, ARCHIVE_STATE_VIEW_SCHEMA } from '../lib/archive-state-view.js';
import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp, dispatchArchiveAdminRequest, ARCHIVE_ADMIN_ROUTES } from '../lib/archive-admin-http.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { ensureVaultFromSnapshot, vaultDirOf, VAULT_INIT_FILE } from '../lib/diary-vault.js';
import { tempRoot, makeStore, makeMachine, dataDir } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const clientSource = readFileSync(join(packageDir, 'client.js'), 'utf8');

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

const EMOTION = {
  emo_joy: 0.4,
  emo_sadness: 0.14,
  emo_acceptance: 0.3,
  emo_disgust: 0.02,
  emo_fear: 0.15,
  emo_anger: 0.02,
  emo_surprise: 0,
  emo_relief: 0.1,
  emo_approach: 0.57,
  emo_distance: 0.03,
};
const REST = {
  emo_joy: 0.32,
  emo_sadness: 0.2,
  emo_acceptance: 0.3,
  emo_disgust: 0.02,
  emo_fear: 0.15,
  emo_anger: 0.02,
  emo_surprise: 0.2,
  emo_relief: 0.5,
  emo_approach: 0.34,
  emo_distance: 0.02,
};

function setupArchive(prefix = 'xinyun-state-view-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const now = 1790009999;
  const admin = createArchiveAdmin({
    store,
    machine,
    dataDir,
    clock: () => now,
    nowIso: () => new Date(now * 1000).toISOString(),
  });
  const archive = store.create({ id: 'a-state', name: '小云' });
  const paths = xinyunPaths(archive.runtimeDir);
  return { t, store, machine, admin, archive, paths, runtimeDir: archive.runtimeDir, now };
}

function writeRoleSources(paths, runtimeDir) {
  writeJson(paths.deadArchivePath, {
    fields: {
      name: '小云',
      self_claim: '我',
      birthday: '2006-03-04',
      user_name: '阿明',
      user_gender: '男',
      user_birth_month: '2000-01',
    },
  });
  writeJson(paths.draftPath, {
    archive: { name: '小云', user_name: '阿明', user_gender: '男', user_birth_month: '2000-01' },
  });
  writeJson(paths.archiveDraftPath, {
    archive: {
      blocks: { identity: '名字：小云', user: '名字：阿明', address_terms: ['', '', ''], trait: '' },
    },
  });
  writeJson(paths.identityPath, {
    fields: { sex: '女', race: '人类', ageAtBirth: '20', appearance: '银发' },
  });
  writeJson(paths.personaBlocksPath, {
    blocks: { trait: '', address_terms: ['', '', ''], relation_anchor: ['挚友'] },
  });
  writeJson(paths.cognitionPath, {
    schema: 'cognition-store/v1',
    slots: {
      self: [{ id: 'name:小雪', text: '我叫小雪', mutability: 'stance', basis: [] }],
      user: [{ id: 'cog-user-name', text: '他的名字：小刚', mutability: 'stance', basis: [] }],
      appearance: [{ id: 'appearance-1', text: '穿蓝裙', mutability: 'stance', basis: [] }],
      relation: [{ id: 'relation-1', text: '是恋人', mutability: 'stance', basis: [] }],
      self_habit: [],
    },
  });
  writeJson(paths.initStatePath, {
    steps: { profile: { result: { iAmWho: '重要的人', taIsWho: '重要的人' } } },
  });
}

function writeMemoryV2Sources(runtimeDir, paths) {
  writeJson(join(runtimeDir, 'topic-store.json'), {
    kind: 'topic-store',
    version: 'topic-store/v8',
    pegs: [],
    blocks: [
      { id: 'blk-secret-1', hash: 'h1', seg: '2026-12-17#上午', entries: [] },
      { id: 'blk-secret-2', hash: 'h2', seg: '2026-12-17#下午', entries: [] },
      { id: 'blk-secret-3', hash: 'h3', seg: '2026-12-18#上午', entries: [] },
    ],
  });
  writeJson(join(runtimeDir, 'memory-index.json'), {
    kind: 'memory-index',
    version: 'memory-index/v1',
    entries: [
      { ref: 'raw#secret#1', pegs: [], emotion: 0, marks: [], recallCount: 0, chainRefs: [{ blockId: 'blk-secret-1', seg: '2026-12-17#上午', at: 1790000000 }, { blockId: 'blk-secret-2', seg: '2026-12-17#下午', at: 1790000001 }] },
      { ref: 'raw#secret#2', pegs: [], emotion: 0, marks: [], recallCount: 0, chainRefs: [{ blockId: 'blk-secret-3', seg: '2026-12-18#上午', at: 1790000002 }] },
    ],
  });
  writeJson(join(runtimeDir, 'beliefs.json'), {
    kind: 'belief-store',
    version: 'belief-store/v1',
    beliefs: [
      { id: 'belief-secret-1', peg: 'F01-P1', text: '会记住名字', at: 1790000000, replacedBy: null, supports: [] },
      { id: 'belief-secret-2', peg: 'F01-P2', text: '旧结论', at: 1790000000, replacedBy: 'belief-secret-1', supports: [] },
      { id: 'belief-secret-3', peg: 'F01-P3', text: '会守约', at: 1790000000, replacedBy: null, supports: [] },
    ],
    memos: [],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store',
    version: 'expectation-chain/v1',
    chains: [
      { id: 'chain-secret-1', topic: '看海约定', status: 'open', closedAt: null, settledAt: null, abandonedAt: null },
      { id: 'chain-secret-2', topic: '早点睡', status: 'closed', closedAt: 1790000000, settledAt: null, abandonedAt: null },
      { id: 'chain-secret-3', topic: '很久以前', status: 'abandoned', closedAt: null, settledAt: null, abandonedAt: 1790000000 },
    ],
  });
  mkdirSync(join(runtimeDir, 'state'), { recursive: true });
  writeJson(join(runtimeDir, 'state', 'creed-pending.json'), {
    schema: 'creed-pending/1',
    at: 1790005000000,
    pegs: ['F01-P1', 'F01-P2'],
    done: ['F01-P1'],
    pending: [{ peg: 'F01-P2', at: 1790005000000, budgetSeconds: 30, pushes: null, initParams: null, baseBefore: null }],
    gap: null,
  });
}

test('只读心云状态投影：fixture 档案各块与真实文件一致，无密钥/路径/密文', async () => {
  const { t, admin, runtimeDir, paths, now } = setupArchive();
  try {
    const snapshot = {
      schema: 'snapshot/1',
      at: 1790005000,
      turn: 7,
      world: { seed: 'state-view-seed-secret', seedSource: 'given', nature: '内陆平原', civ: '乡镇' },
      character: {
        emotion: { ...EMOTION },
        restingDrift: { rest: { ...REST } },
        lastTidyAt: { at: 1790004000000, atEpochSeconds: 1790004000, daypartKey: '2026-12-17#上午' },
        lastTidyGap: { at: 1790004100000, gap: '整理失败 C:\\secret\\tidy.json 不可读' },
        affection: {
          aff_intimacy: 0.78,
          aff_trust: 0.46,
          aff_commitment: 0.6,
          aff_attach_anx: 0.33,
          aff_attach_avo: 0.18,
        },
        derived: { valence: 0.27, ambivalence: 0.077, arousal: 0.148 },
        expression: {
          actionDensity: 0.4,
          metaphorTemperature: 0.75,
          selfDisclosure: 0.6,
          initiative: 0.73,
          addressForm: '默认',
          sentenceLength: { min: 10, max: 30 },
        },
      },
      stateAdvance: {
        appraisal: {
          status: 'applied',
          applied: true,
          delta: { d_joy: 0.12, d_anger: -0.05 },
          error: null,
          gaps: [],
        },
        expectation: {
          status: 'ok',
          readings: { fulfilled: 2, missed: 1, pending: 1, records: 4, promiseCreated: 1, recordCreated: 1, longing: { status: 'ok', value: 0.42, phase: 'protest' } },
          driverValues: { aff_longing: 0.03 },
          trustDelta: { aff_trust: 0.02 },
          gaps: [],
          errors: [],
        },
      },
    };
    writeJson(paths.snapshotPath, snapshot);
    writeRoleSources(paths, runtimeDir);
    writeMemoryV2Sources(runtimeDir, paths);

    const longWhat = `陪${'我'.repeat(99)}`;
    writeJson(join(runtimeDir, 'expectations.json'), {
      kind: 'expectation-window',
      version: 'expectation-window/v1',
      updatedAt: 1790005000,
      records: [
        { id: 'e1', what: longWhat, at: 1790000000, dueAt: 1790011000, state: 'pending', kind: 'explicit', source: '原话', weight: 0.5, family: '陪我', hits: 1 },
        { id: 'e2', what: '早点回家', at: 1790000000, dueAt: 1790001000, state: 'pending', kind: 'implicit', source: '摘要', weight: 0.3, family: '早点回家', hits: 2 },
        { id: 'e3', what: '已兑现的期待', at: 1790000000, dueAt: 1790005000, state: 'fulfilled', kind: 'explicit', source: '原话', weight: 0.5, family: '兑现', hits: 1 },
        { id: 'e4', what: '失约的期待', at: 1790000000, dueAt: 1790005000, state: 'missed', kind: 'explicit', source: '原话', weight: 0.5, family: '失约', hits: 1 },
      ],
    });

    mkdirSync(paths.diaryDir, { recursive: true });
    writeFileSync(join(paths.diaryDir, '2026-12-16.md'), '# 2026-12-16\n## 10:00\n今天看了海。\n', 'utf8');
    writeFileSync(join(paths.diaryDir, '2026-12-17.md'), '# 2026-12-17\n## 08:00\n海风很大，想他。\n', 'utf8');

    ensureVaultFromSnapshot({ runtimeDir, snapshotPath: paths.snapshotPath, nowSeconds: 1790005000 });
    const vaultDir = vaultDirOf(runtimeDir);
    const cipherText = [
      JSON.stringify({ schema: 'diary-vault/1', n: 'aa', t: 'bb', c: 'CIPHER-SECRET-MARKER' }),
      JSON.stringify({ schema: 'diary-vault/1', n: 'cc', t: 'dd', c: 'ciphertext-only-marker' }),
    ].join('\n');
    writeFileSync(join(vaultDir, 'vault.log'), `${cipherText}\n`, 'utf8');
    const initRaw = readFileSync(join(vaultDir, VAULT_INIT_FILE), 'utf8');
    const keyMatch = /"keyHex"\s*:\s*"([0-9a-fA-F]+)"/u.exec(initRaw);

    writeJson(paths.schedulerStatePath, {
      schema: 'xinyun-scheduler-state/v1',
      lastTimerAt: 1790009000,
      lastBeatAt: null,
      lastTickAt: 1790009500,
      heartbeat: null,
      lastHeartbeatStatus: null,
      fired: { 'diary:2026-12-17': 1790009000 },
      outbox: [
        { id: 'job:1', kind: 'diary', idempotencyKey: 'diary:1', dueAt: 1, cause: 'tick', status: 'pending', attempts: 0, createdAt: 1, updatedAt: 1, lastError: null },
        { id: 'job:2', kind: 'diary', idempotencyKey: 'diary:2', dueAt: 1, cause: 'tick', status: 'pending', attempts: 0, createdAt: 1, updatedAt: 1, lastError: null },
        { id: 'job:3', kind: 'diary', idempotencyKey: 'diary:3', dueAt: 1, cause: 'tick', status: 'done', attempts: 1, createdAt: 1, updatedAt: 1, lastError: null },
        { id: 'job:4', kind: 'compress', idempotencyKey: 'compress:1', dueAt: 1, cause: 'tick', status: 'blocked', attempts: 3, createdAt: 1, updatedAt: 1, lastError: '未迁移' },
      ],
      updatedAt: 1790009500,
      lastError: { code: 'SCHEDULER_FAILED', message: '写盘失败 C:\\secret\\profile\\scheduler.json 请检查', stage: 'background' },
    });

    writeJson(paths.memoryPath, {
      schema: 'memory-library/v1',
      entries: [{ id: 'm1', text: '一条记忆' }, { id: 'm2', text: '两条记忆' }],
      atoms: [],
    });

    mkdirSync(paths.turnsDir, { recursive: true });
    writeFileSync(join(paths.turnsDir, '0000.json'), '{}\n', 'utf8');
    writeFileSync(join(paths.turnsDir, '0001.json'), '{}\n', 'utf8');
    writeFileSync(join(paths.turnsDir, '0002.json'), '{}\n', 'utf8');
    writeFileSync(join(paths.turnsDir, 'notes.txt'), 'ignore\n', 'utf8');

    const stateView = await admin.getArchiveState('a-state');
    assert.equal(stateView.schema, ARCHIVE_STATE_VIEW_SCHEMA);
    assert.equal(stateView.readOnly, true);
    assert.equal(stateView.checkedAt, now);

    // 角色当前有效身份/称呼（复用 archive-view 取名/称呼口径）
    assert.equal(stateView.identity.status, 'ok');
    assert.equal(stateView.identity.name.effective, '小雪');
    assert.equal(stateView.identity.name.initial, '小云');
    assert.equal(stateView.identity.name.changed, true);
    assert.equal(stateView.identity.userName.effective, '小刚');
    assert.equal(stateView.identity.userName.initial, '阿明');
    assert.equal(stateView.identity.userName.changed, true);
    assert.deepEqual(stateView.identity.addressTerms, { callYou: '小雪', youCall: '小刚', self: '小雪' });
    assert.equal(stateView.identity.appearance.current, '穿蓝裙');
    assert.equal(stateView.identity.appearance.initial, '银发');
    assert.equal(stateView.identity.appearance.changed, true);
    assert.deepEqual(stateView.identity.relation.sheTreatsYouAs, ['是恋人']);
    assert.deepEqual(stateView.identity.relation.youTreatHerAs, ['重要的人']);

    // memory-v2 读数：话题库块数 / 索引链引用 / 整理边界缺口 / 信念 / 期待链 / creed 待处理
    assert.equal(stateView.memoryV2.status, 'ok');
    assert.equal(stateView.memoryV2.topicStore.status, 'ok');
    assert.equal(stateView.memoryV2.topicStore.blocksCount, 3);
    assert.equal(stateView.memoryV2.memoryIndex.status, 'ok');
    assert.equal(stateView.memoryV2.memoryIndex.entriesCount, 2);
    assert.equal(stateView.memoryV2.memoryIndex.chainRefsCount, 3);
    assert.equal(stateView.memoryV2.lastTidyAt, 1790004000);
    assert.equal(stateView.memoryV2.lastTidyAtIso, new Date(1790004000000).toISOString());
    assert.equal(stateView.memoryV2.lastTidyGap.includes('内部路径'), true);
    assert.equal(stateView.memoryV2.lastTidyGap.includes('secret'), false);
    assert.equal(stateView.memoryV2.lastTidyGapAt, 1790004100);
    assert.equal(stateView.memoryV2.tidyStatus, 'ok');
    assert.equal(stateView.memoryV2.beliefs.status, 'ok');
    assert.equal(stateView.memoryV2.beliefs.activeCount, 2);
    assert.equal(stateView.memoryV2.beliefs.totalCount, 3);
    assert.equal(stateView.memoryV2.expectationChains.status, 'ok');
    assert.equal(stateView.memoryV2.expectationChains.openCount, 1);
    assert.equal(stateView.memoryV2.expectationChains.closedCount, 1);
    assert.equal(stateView.memoryV2.expectationChains.abandonedCount, 1);
    assert.equal(stateView.memoryV2.expectationChains.totalCount, 3);
    assert.equal(stateView.memoryV2.creed.status, 'ok');
    assert.equal(stateView.memoryV2.creed.pendingCount, 1);
    assert.equal(stateView.memoryV2.creed.doneCount, 1);

    // snapshot 块
    assert.equal(stateView.snapshot.status, 'ok');
    assert.equal(stateView.snapshot.turn, 7);
    assert.equal(stateView.snapshot.at, 1790005000);
    assert.equal(stateView.snapshot.emotion.current.dims.length, 10);
    assert.equal(stateView.snapshot.emotion.current.dims.find((row) => row.label === '喜悦').value, 0.4);
    assert.equal(stateView.snapshot.emotion.current.dims.find((row) => row.label === '舒缓').value, 0.1);
    assert.equal(stateView.snapshot.emotion.resting.dims.length, 10);
    assert.equal(stateView.snapshot.emotion.resting.dims.find((row) => row.label === '喜悦').value, 0.32);
    assert.equal(stateView.snapshot.affection.dims.find((row) => row.label === '亲密').value, 0.78);
    assert.deepEqual(stateView.snapshot.affection.missingLabels, ['渴望']);
    assert.equal(stateView.snapshot.derived.dims.find((row) => row.label === '正负').value, 0.27);
    assert.equal(stateView.snapshot.expression.rows.find((row) => row.label === '动作密度').value, 0.4);
    assert.equal(stateView.snapshot.expression.rows.find((row) => row.label === '称呼形式').value, '默认');
    assert.equal(stateView.snapshot.appraisal.present, true);
    assert.equal(stateView.snapshot.appraisal.status, 'applied');
    assert.equal(stateView.snapshot.appraisal.applied, true);
    assert.equal(stateView.snapshot.appraisal.delta.find((row) => row.label === '喜悦推动').value, 0.12);
    assert.equal(stateView.snapshot.expectation.present, true);
    assert.equal(stateView.snapshot.expectation.readings.fulfilled, 2);
    assert.equal(stateView.snapshot.expectation.longing.value, 0.42);
    assert.equal(stateView.snapshot.expectation.driverRows.find((row) => row.label === '渴望').value, 0.03);
    assert.equal(stateView.snapshot.expectation.trustDeltaRows.find((row) => row.label === '信任').value, 0.02);
    assert.equal('absence' in stateView.snapshot, false, '旧 absence 读数不再进状态视图');
    assert.equal(stateView.snapshot.world.status, 'ok');
    assert.equal(stateView.snapshot.world.section, null);
    assert.equal(stateView.snapshot.world.nature, '内陆平原');
    assert.equal(stateView.snapshot.world.civ, '乡镇');

    // 期待台账块：原文按原字段截断，不伪造
    assert.equal(stateView.expectations.status, 'ok');
    assert.deepEqual(stateView.expectations.counts, { total: 4, pending: 2, fulfilled: 1, missed: 1 });
    assert.equal(stateView.expectations.openCount, 2);
    assert.equal(stateView.expectations.closedCount, 2);
    assert.equal(stateView.expectations.recordsCount, 4);
    assert.equal(stateView.expectations.pending.length, 2);
    assert.equal(stateView.expectations.pendingTruncated, false);
    const [firstPending, secondPending] = stateView.expectations.pending;
    assert.equal(Array.from(firstPending.what).length, 80);
    assert.equal(firstPending.what.endsWith('…'), true);
    assert.equal(firstPending.kindLabel, '明示');
    assert.equal(firstPending.sourceLabel, '原话');
    assert.equal(firstPending.overdue, false);
    assert.equal(secondPending.kindLabel, '隐形');
    assert.equal(secondPending.sourceLabel, '摘要');
    assert.equal(secondPending.overdue, true);
    assert.equal('id' in firstPending, false);

    // 日记块：复用 compiled readDiarySource，日期列表+最近一篇预览/字数
    assert.equal(stateView.diary.status, 'ok');
    assert.equal(stateView.diary.totalDates, 2);
    assert.deepEqual(stateView.diary.dates, ['2026-12-17', '2026-12-16']);
    assert.equal(stateView.diary.latest.date, '2026-12-17');
    assert.equal(stateView.diary.latest.preview.includes('海风很大，想他。'), true);
    assert.ok(stateView.diary.latest.charCount > 0);

    // 保险库块：仅存在/对账 at/字节/密文行数
    assert.equal(stateView.vault.status, 'ok');
    assert.equal(stateView.vault.initialized, true);
    assert.equal(stateView.vault.initExists, true);
    assert.equal(stateView.vault.reconciledAt, 1790005000);
    assert.equal(stateView.vault.vaultLog.exists, true);
    assert.equal(stateView.vault.vaultLog.bytes, Buffer.byteLength(`${cipherText}\n`, 'utf8'));
    assert.equal(stateView.vault.vaultLog.lines, 2);

    // 后台调度摘要：计数与脱敏错误
    assert.equal(stateView.background.status, 'ok');
    assert.equal(stateView.background.lastTimerAt, 1790009000);
    assert.equal(stateView.background.lastTickAt, 1790009500);
    assert.deepEqual(stateView.background.outbox, { pending: 2, done: 1, blocked: 1, total: 4 });
    assert.equal(stateView.background.lastError.code, 'SCHEDULER_FAILED');
    assert.equal(stateView.background.lastError.message.includes('内部路径'), true);
    assert.equal(stateView.background.lastError.message.includes('secret'), false);

    // 记忆/轮档
    assert.equal(stateView.memory.status, 'ok');
    assert.equal(stateView.memory.entriesCount, 2);
    assert.equal(stateView.turns.status, 'ok');
    assert.equal(stateView.turns.filesCount, 3);
    assert.equal(stateView.turns.turnFiles, 2);

    // 不泄漏密钥/种子/密文/内部路径/内部 id
    const serialized = JSON.stringify(stateView);
    assert.equal(serialized.includes('keyHex'), false);
    assert.equal(serialized.includes('state-view-seed-secret'), false);
    assert.equal(serialized.includes('CIPHER-SECRET-MARKER'), false);
    assert.equal(serialized.includes('ciphertext-only-marker'), false);
    assert.equal(serialized.includes(runtimeDir), false);
    assert.equal(serialized.includes(t.dir), false);
    if (keyMatch !== null) assert.equal(serialized.includes(keyMatch[1]), false, '不得泄漏 keyHex 值');
    for (const internal of ['blk-secret', 'raw#secret', 'belief-secret', 'chain-secret', 'F01-P1', 'F01-P2', 'appearance-1', 'relation-1', 'name:小雪', 'cog-user-name']) {
      assert.equal(serialized.includes(internal), false, `不得泄漏内部 id/ref：${internal}`);
    }
    assert.equal(/"id"\s*:/u.test(serialized), false);
  } finally {
    t.cleanup();
  }
});

test('只读心云状态投影：缺文件各块如实 missing；坏块 fail-visible 且不影响其他块', () => {
  const t = tempRoot('xinyun-state-view-bad-');
  try {
    const runtimeDir = join(t.dir, 'runtime-empty');
    mkdirSync(runtimeDir, { recursive: true });
    const missing = buildArchiveStateView({ runtimeDir, dataDir, nowSeconds: 1790009999 });
    assert.equal(missing.identity.status, 'missing');
    assert.equal(missing.identity.name.effective, null);
    assert.deepEqual(missing.identity.relation.sheTreatsYouAs, []);
    assert.equal(missing.memoryV2.status, 'missing');
    assert.equal(missing.memoryV2.topicStore.status, 'missing');
    assert.equal(missing.memoryV2.memoryIndex.status, 'missing');
    assert.equal(missing.memoryV2.beliefs.status, 'missing');
    assert.equal(missing.memoryV2.expectationChains.status, 'missing');
    assert.equal(missing.memoryV2.creed.status, 'missing');
    assert.equal(missing.memoryV2.tidyStatus, 'missing');
    assert.equal(missing.memoryV2.lastTidyAt, null);
    assert.equal(missing.memoryV2.lastTidyGap, null);
    assert.equal(missing.expectations.openCount, null);
    assert.equal(missing.expectations.closedCount, null);
    assert.equal(missing.expectations.recordsCount, null);
    assert.equal(missing.snapshot.status, 'missing');
    assert.equal(missing.snapshot.world.status, 'missing');
    assert.equal(missing.expectations.status, 'missing');
    assert.equal(missing.diary.status, 'missing');
    assert.equal(missing.vault.status, 'missing');
    assert.equal(missing.background.status, 'missing');
    assert.equal(missing.memory.status, 'missing');
    assert.equal(missing.turns.status, 'missing');
    assert.equal(missing.checkedAt, 1790009999);

    // 坏状态：snapshot/expectations/memory/scheduler 坏 JSON；diary 位置是文件（读目录抛）
    const badRuntime = join(t.dir, 'runtime-bad');
    const paths = xinyunPaths(badRuntime);
    mkdirSync(badRuntime, { recursive: true });
    writeFileSync(paths.snapshotPath, '{bad-json', 'utf8');
    writeFileSync(paths.deadArchivePath, '{bad-json', 'utf8');
    writeFileSync(join(badRuntime, 'topic-store.json'), '{bad-json', 'utf8');
    writeFileSync(join(badRuntime, 'memory-index.json'), '{bad-json', 'utf8');
    writeFileSync(join(badRuntime, 'beliefs.json'), '{bad-json', 'utf8');
    writeFileSync(join(badRuntime, 'expectation-chains.json'), '{bad-json', 'utf8');
    mkdirSync(join(badRuntime, 'state'), { recursive: true });
    writeFileSync(join(badRuntime, 'state', 'creed-pending.json'), '{bad-json', 'utf8');
    writeFileSync(join(badRuntime, 'expectations.json'), '{bad-json', 'utf8');
    writeFileSync(paths.memoryPath, '{"schema":"memory-library/v1","entries":"nope"}', 'utf8');
    mkdirSync(paths.metaDir, { recursive: true });
    writeFileSync(paths.schedulerStatePath, '{"schema":"unknown"}', 'utf8');
    writeFileSync(paths.diaryDir, 'not-a-directory', 'utf8');
    mkdirSync(vaultDirOf(badRuntime), { recursive: true });
    writeFileSync(join(vaultDirOf(badRuntime), VAULT_INIT_FILE), 'not-json', 'utf8');
    // 仍有一个好块（轮档）证明坏块不影响其他块
    mkdirSync(paths.turnsDir, { recursive: true });
    writeFileSync(join(paths.turnsDir, '0001.json'), '{}\n', 'utf8');

    const bad = buildArchiveStateView({ runtimeDir: badRuntime, dataDir, nowSeconds: 1790009999 });
    assert.equal(bad.identity.status, 'corrupt');
    assert.equal(bad.identity.error.code, 'FILE_CORRUPT');
    assert.equal(bad.memoryV2.status, 'corrupt');
    assert.equal(bad.memoryV2.topicStore.status, 'corrupt');
    assert.equal(bad.memoryV2.memoryIndex.status, 'corrupt');
    assert.equal(bad.memoryV2.beliefs.status, 'corrupt');
    assert.equal(bad.memoryV2.expectationChains.status, 'corrupt');
    assert.equal(bad.memoryV2.creed.status, 'corrupt');
    assert.equal(bad.memoryV2.tidyStatus, 'corrupt');
    assert.equal(bad.snapshot.status, 'corrupt');
    assert.equal(bad.snapshot.error.code, 'FILE_CORRUPT');
    assert.equal(bad.expectations.status, 'corrupt');
    assert.equal(bad.memory.status, 'corrupt');
    assert.equal(bad.background.status, 'error');
    assert.equal(bad.background.error.code === 'UNSUPPORTED_SCHEMA_VERSION' || bad.background.error.code === 'FILE_CORRUPT', true);
    assert.equal(bad.diary.status, 'error');
    assert.equal(bad.diary.error.code, 'DIARY_READ_FAILED');
    assert.equal(bad.vault.status, 'error');
    assert.equal(bad.vault.initialized, false);
    assert.equal(bad.turns.status, 'ok');
    assert.equal(bad.turns.filesCount, 1);
    const badSerialized = JSON.stringify(bad);
    assert.equal(badSerialized.includes(badRuntime), false);
    assert.equal(badSerialized.includes(t.dir), false);
  } finally {
    t.cleanup();
  }
});

test('只读心云状态投影：新块单块坏/缺不影响其他块（identity/memory-v2 互相隔离）', () => {
  const t = tempRoot('xinyun-state-view-isolated-');
  try {
    const runtimeDir = join(t.dir, 'runtime');
    const paths = xinyunPaths(runtimeDir);
    mkdirSync(paths.metaDir, { recursive: true });
    mkdirSync(join(runtimeDir, 'state'), { recursive: true });
    writeRoleSources(paths, runtimeDir);
    writeJson(join(runtimeDir, 'topic-store.json'), {
      kind: 'topic-store', version: 'topic-store/v8', pegs: [], blocks: [{ id: 'blk-1' }],
    });
    writeFileSync(join(runtimeDir, 'memory-index.json'), '{bad-json', 'utf8');
    writeJson(join(runtimeDir, 'beliefs.json'), {
      kind: 'belief-store', version: 'belief-store/v1', beliefs: [], memos: [],
    });
    writeJson(join(runtimeDir, 'expectation-chains.json'), {
      kind: 'expectation-chain-store', version: 'expectation-chain/v1', chains: [],
    });
    writeJson(join(runtimeDir, 'state', 'creed-pending.json'), {
      schema: 'creed-pending/1', at: 1790005000000, pegs: [], done: [], pending: [], gap: null,
    });
    mkdirSync(paths.turnsDir, { recursive: true });
    writeFileSync(join(paths.turnsDir, '0001.json'), '{}\n', 'utf8');

    const view = buildArchiveStateView({ runtimeDir, dataDir, nowSeconds: 1790009999 });
    assert.equal(view.identity.status, 'ok', JSON.stringify(view.identity));
    assert.equal(view.identity.name.effective, '小雪');
    assert.equal(view.memoryV2.status, 'corrupt');
    assert.equal(view.memoryV2.memoryIndex.status, 'corrupt');
    assert.equal(view.memoryV2.topicStore.status, 'ok');
    assert.equal(view.memoryV2.topicStore.blocksCount, 1);
    assert.equal(view.memoryV2.beliefs.status, 'ok');
    assert.equal(view.memoryV2.beliefs.activeCount, 0);
    assert.equal(view.memoryV2.expectationChains.status, 'ok');
    assert.equal(view.memoryV2.expectationChains.openCount, 0);
    assert.equal(view.memoryV2.creed.status, 'ok');
    assert.equal(view.memoryV2.creed.pendingCount, 0);
    assert.equal(view.memoryV2.tidyStatus, 'missing');
    assert.equal(view.snapshot.status, 'missing');
    assert.equal(view.turns.status, 'ok');
    const serialized = JSON.stringify(view);
    assert.equal(serialized.includes(runtimeDir), false);
    assert.equal(serialized.includes(t.dir), false);
    assert.equal(serialized.includes('blk-1'), false);
    assert.equal(/"id"\s*:/u.test(serialized), false);
  } finally {
    t.cleanup();
  }
});

test('只读心云状态投影：显式 runtimeDir/dataDir 缺一抛 ARCHIVE_PATH_INVALID', () => {
  assert.throws(
    () => buildArchiveStateView({ runtimeDir: '', dataDir }),
    (error) => error?.code === 'ARCHIVE_PATH_INVALID',
  );
  assert.throws(
    () => buildArchiveStateView({ runtimeDir: join(process.cwd(), 'x'), dataDir: '' }),
    (error) => error?.code === 'ARCHIVE_PATH_INVALID',
  );
});

test('HTTP：GET /xinyun/archives/:id/state 返回 200/404；/view 兼容并带 stateView', async () => {
  const { t, admin, store } = setupArchive('xinyun-state-view-http-');
  try {
    assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === 'GET' && route.path === '/xinyun/archives/:id/state'), true);
    const http = createArchiveAdminHttp(admin);
    const dispatch = (method, path) => dispatchArchiveAdminRequest(http.handlers, { method, path });

    const ok = await dispatch('GET', '/xinyun/archives/a-state/state');
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.ok, true);
    assert.equal(ok.body.stateView.schema, ARCHIVE_STATE_VIEW_SCHEMA);
    assert.equal(ok.body.stateView.readOnly, true);
    assert.equal(ok.body.stateView.identity.status, 'missing');
    assert.equal(ok.body.stateView.memoryV2.status, 'missing');
    assert.equal(ok.body.stateView.memoryV2.topicStore.status, 'missing');
    assert.equal(ok.body.stateView.memoryV2.topicStore.blocksCount, null);
    assert.equal(ok.body.stateView.snapshot.status, 'missing');
    const stateSerialized = JSON.stringify(ok.body.stateView);
    assert.equal(stateSerialized.includes(store.runtimeDirOf('a-state')), false);
    assert.equal(stateSerialized.includes('a-state'), false);
    assert.equal(/"id"\s*:/u.test(stateSerialized), false);

    const missing = await dispatch('GET', '/xinyun/archives/nope/state');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'ARCHIVE_NOT_FOUND');

    const view = await dispatch('GET', '/xinyun/archives/a-state/view');
    assert.equal(view.status, 200, JSON.stringify(view.body));
    assert.equal(view.body.view.stateView.schema, ARCHIVE_STATE_VIEW_SCHEMA);
    assert.equal(JSON.stringify(view.body.view).includes(store.runtimeDirOf('a-state')), false);
    assert.equal(/"id"\s*:/u.test(JSON.stringify(view.body.view)), false);
  } finally {
    t.cleanup();
  }
});

test('客户端只读状态区块字段引用与只读静态约束', () => {
  for (const keyword of [
    'const stateView = v.stateView || null;',
    'renderStateView',
    '心云状态（只读）',
    '只读投影',
    '当前情绪十维',
    '静息基线',
    '最近评价读数',
    '期待读数',
    '期待台账',
    '未结期待摘要',
    '角色身份与称呼',
    '外貌与关系',
    '记忆-v2 话题库',
    '记忆-v2 记忆索引',
    '记忆-v2 整理边界',
    '信念（memory-v2）',
    '期待链（memory-v2）',
    '信念链待处理（creed）',
    '日记保险库',
    '后台调度摘要',
    '睡眠相位',
    '记忆库',
    '轮档',
    'sv-identity',
    'sv-role-relation',
    'sv-topic-store',
    'sv-memory-index',
    'sv-tidy',
    'sv-beliefs',
    'sv-expectation-chains',
    'sv-creed',
    'sv-emotion',
    'sv-vault',
    'sv-background',
    'sv-sleep',
  ]) {
    assert.ok(clientSource.includes(keyword), `client.js 应包含状态面板关键字：${keyword}`);
  }
  const start = clientSource.indexOf('const renderStateView = () => {');
  const end = clientSource.indexOf('const generalEntries', start);
  assert.ok(start > 0 && end > start);
  const block = clientSource.slice(start, end);
  for (const forbidden of ['onClick', 'requestJson', 'method: \'POST\'', 'method: "POST"', 'keyHex', 'seed']) {
    assert.equal(block.includes(forbidden), false, `只读状态区块不应包含写操作/敏感字段：${forbidden}`);
  }
  assert.equal(clientSource.includes('keyHex'), false, 'client.js 不应出现密钥字段名');
});

test('状态投影 sleep 块：缺 sleep-wake.json → missing；旧文件缺 phase 兼容；四相位可见；坏文件 corrupt 不抛', async () => {
  const { t, admin, runtimeDir, paths } = setupArchive('xinyun-state-sleep-');
  try {
    const missing = await admin.getArchiveState('a-state');
    assert.equal(missing.sleep.status, 'missing');
    assert.equal(missing.sleep.phase, null);
    assert.equal(missing.sleep.sleeping, false);

    writeJson(join(paths.metaDir, 'sleep-wake.json'), {
      schema: 'xinyun-sleep-wake/v1', version: 1, sleeping: true,
      since: 100, lastSleepAt: 100, lastWakeAt: null,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    });
    const oldAsleep = await admin.getArchiveState('a-state');
    assert.equal(oldAsleep.sleep.status, 'ok');
    assert.equal(oldAsleep.sleep.phase, 'asleep');
    assert.equal(oldAsleep.sleep.sleeping, true);
    assert.match(oldAsleep.sleep.text, /睡着/u);
    assert.equal(JSON.stringify(oldAsleep.sleep).includes(runtimeDir), false);

    writeJson(join(paths.metaDir, 'sleep-wake.json'), {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'waking', sleeping: false,
      since: 200, lastSleepAt: 100, lastWakeAt: 200,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }, { type: 'wake', at: 200, recordedAt: 201 }],
    });
    const waking = await admin.getArchiveState('a-state');
    assert.equal(waking.sleep.phase, 'waking');
    assert.equal(waking.sleep.sleeping, false);
    assert.match(waking.sleep.text, /刚醒/u);

    writeJson(join(paths.metaDir, 'sleep-wake.json'), {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'drowsy', sleeping: false,
      since: 300, lastSleepAt: 100, lastWakeAt: 200, events: [],
    });
    const drowsy = await admin.getArchiveState('a-state');
    assert.equal(drowsy.sleep.phase, 'drowsy');
    assert.match(drowsy.sleep.text, /困了/u);

    const badRaw = JSON.stringify({
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'dreaming', sleeping: false,
      since: 1, lastSleepAt: null, lastWakeAt: null, events: [],
    });
    writeFileSync(join(paths.metaDir, 'sleep-wake.json'), badRaw, 'utf8');
    const corrupt = await admin.getArchiveState('a-state');
    assert.equal(corrupt.sleep.status, 'corrupt');
    assert.equal(corrupt.sleep.phase, null);
    assert.equal(corrupt.sleep.error.message.includes(runtimeDir), false);
    assert.equal(readFileSync(join(paths.metaDir, 'sleep-wake.json'), 'utf8'), badRaw, '坏睡眠文件不被覆盖');
  } finally {
    t.cleanup();
  }
});
