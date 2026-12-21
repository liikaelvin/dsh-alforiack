import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';

import { hashCanonical, xinyunPaths } from '../lib/archive-store.js';
import {
  tempRoot,
  makeIo,
  makeStore,
  makeMachine,
  sampleArchiveInput,
  runThrough,
  readJson,
  PROFILE_AXES,
} from './_fixtures.mjs';

function alteredArchiveInput() {
  const base = sampleArchiveInput();
  const deadArchive = {
    ...base.deadArchive,
    persona: '名字：小雪\n自称：我\n她的生日：2007-05-06',
    fields: { ...base.deadArchive.fields, name: '小雪', birthday: '2007-05-06' },
  };
  return {
    ...base,
    archive: { blocks: { ...base.archive.blocks, trait: '温柔而活泼' } },
    deadArchive,
    draft: { ...base.draft, deadArchive, prose: '她喜欢晴天' },
  };
}

test('空档案六步初始化到 SEALED：文件齐全、封存点最后落盘', async () => {
  const t = tempRoot();
  try {
    const ioWrap = makeIo();
    const store = makeStore(t.archivesRoot, { io: ioWrap.io });
    const { machine, counter } = makeMachine(store);
    store.create({ id: 'a-init', name: '小云' });
    const paths = xinyunPaths(store.runtimeDirOf('a-init'));

    const profile = await machine.step('a-init', 'profile', { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } });
    assert.equal(profile.state, 'PROFILED');

    const rendered = await machine.step('a-init', 'render', { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' });
    assert.equal(rendered.state, 'RENDERED');
    assert.equal(rendered.cached, false);
    assert.equal(rendered.items.length, 2);
    assert.equal(counter.calls, 1);

    const confirmedRender = await machine.step('a-init', 'render/confirm', {});
    assert.equal(confirmedRender.state, 'RENDER_CONFIRMED');
    assert.equal(confirmedRender.writtenIds.length, 2);
    assert.equal(confirmedRender.skippedIds.length, 0);
    assert.equal(readJson(paths.memoryPath).entries.length, 1);
    assert.equal(readJson(paths.cognitionPath).slots.self.length, 1);

    const input = sampleArchiveInput();
    const archived = await machine.step('a-init', 'archive', input);
    assert.equal(archived.state, 'ARCHIVED');
    assert.ok(existsSync(paths.identityPath));
    assert.ok(existsSync(paths.personaBlocksPath));
    assert.ok(existsSync(paths.draftPath));
    assert.ok(existsSync(paths.archiveDraftPath));
    assert.equal(readJson(paths.identityPath).fields.sex, '女');
    assert.equal(readJson(paths.personaBlocksPath).blocks.trait, '温柔而坚定');
    assert.equal(store.readManifest('a-init').state.sealed, false);
    assert.equal(existsSync(paths.deadArchivePath), false, 'confirm 前不应有死档案');

    const compiled = await machine.step('a-init', 'compile', {});
    assert.equal(compiled.state, 'COMPILED');
    assert.match(compiled.fingerprint, /^sha256:[0-9a-f]{64}$/);

    const sealed = await machine.step('a-init', 'confirm', { atEpochSeconds: 1790000100 });
    assert.equal(sealed.state, 'SEALED');
    assert.equal(sealed.alreadyConfirmed, false);
    assert.equal(sealed.sealHash, hashCanonical(input.deadArchive));

    const dead = readJson(paths.deadArchivePath);
    assert.equal(dead.schema, 'dead-archive/v1');
    assert.deepEqual(dead.fields, input.deadArchive.fields);
    assert.equal(hashCanonical(dead), sealed.sealHash);

    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.schema, 'snapshot/1');
    assert.equal(snapshot.at, 1790000100);
    assert.equal(snapshot.turn, 0);
    assert.equal(snapshot.classId, 'RLRLRLRL');
    assert.deepEqual(snapshot.character.archive, input.deadArchive.fields);

    const birth = readJson(paths.birthTurnPath);
    assert.equal(birth.turn, 0);
    assert.equal(birth.at, 1790000100);

    const manifest = store.readManifest('a-init');
    assert.equal(manifest.state.sealed, true);
    assert.equal(manifest.state.sealedAtEpochSeconds, 1790000100);
    assert.equal(manifest.state.sealHash, sealed.sealHash);
    assert.equal(manifest.state.snapshotTurn, 0);
    assert.equal(manifest.state.revision, 1);

    const index = readJson(store.indexPath);
    assert.equal(index.list.find((item) => item.id === 'a-init').revision, manifest.state.revision);

    const initState = readJson(paths.initStatePath);
    assert.equal(initState.schema, 'xinyun-init-state/v1');
    assert.equal(initState.state, 'SEALED');
    assert.equal(initState.steps.confirm.phase, 'sealed');
    assert.equal(initState.steps.confirm.deadArchiveWritten, true);

    for (const file of [paths.manifestPath, paths.snapshotPath, paths.deadArchivePath, paths.initStatePath]) {
      assert.equal(existsSync(`${file}.tmp`), false, `不应残留 .tmp：${file}.tmp`);
    }

    const inspected = await machine.inspect('a-init');
    assert.equal(inspected.state, 'SEALED');
    assert.equal(inspected.ready, true);
  } finally {
    t.cleanup();
  }
});

test('每步重复执行幂等：缓存/跳过/同回执/封存后文件字节不变', async () => {
  const t = tempRoot();
  try {
    const ioWrap = makeIo();
    const store = makeStore(t.archivesRoot, { io: ioWrap.io });
    const { machine, counter } = makeMachine(store);
    store.create({ id: 'a-idem', name: '幂等' });
    const paths = xinyunPaths(store.runtimeDirOf('a-idem'));

    const pInput = { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } };
    const p1 = await machine.step('a-idem', 'profile', pInput);
    const p2 = await machine.step('a-idem', 'profile', pInput);
    assert.equal(p2.idempotent, true);
    assert.equal(p2.receipt.inputHash, p1.receipt.inputHash);

    const rInput = { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' };
    const r1 = await machine.step('a-idem', 'render', rInput);
    const r2 = await machine.step('a-idem', 'render', rInput);
    assert.equal(counter.calls, 1);
    assert.equal(r1.cached, false);
    assert.equal(r2.cached, true);
    assert.deepEqual(r2.items, r1.items);

    const rc1 = await machine.step('a-idem', 'renderConfirm', {});
    const memBefore = readFileSync(paths.memoryPath, 'utf8');
    const cogBefore = readFileSync(paths.cognitionPath, 'utf8');
    const rc2 = await machine.step('a-idem', 'renderConfirm', {});
    assert.equal(rc1.writtenIds.length, 2);
    assert.deepEqual(rc2.writtenIds, []);
    assert.equal(rc2.skippedIds.length, 2);
    assert.equal(readFileSync(paths.memoryPath, 'utf8'), memBefore);
    assert.equal(readFileSync(paths.cognitionPath, 'utf8'), cogBefore);

    const input = sampleArchiveInput();
    const a1 = await machine.step('a-idem', 'archive', input);
    const a2 = await machine.step('a-idem', 'archive', input);
    assert.equal(a1.state, 'ARCHIVED');
    assert.equal(a2.idempotent, true);
    assert.equal(a2.state, 'ARCHIVED');
    assert.equal(a2.receipt.archiveHash, a1.receipt.archiveHash);

    const c1 = await machine.step('a-idem', 'compile', {});
    const c2 = await machine.step('a-idem', 'compile', {});
    assert.equal(c1.fingerprint, c2.fingerprint);
    assert.equal(c2.idempotent, true);

    const f1 = await machine.step('a-idem', 'confirm', { atEpochSeconds: 1790000111 });
    assert.equal(f1.state, 'SEALED');
    assert.equal(f1.alreadyConfirmed, false);
    const bytesBefore = {
      dead: readFileSync(paths.deadArchivePath, 'utf8'),
      snapshot: readFileSync(paths.snapshotPath, 'utf8'),
      manifest: readFileSync(paths.manifestPath, 'utf8'),
      state: readFileSync(paths.initStatePath, 'utf8'),
    };
    const f2 = await machine.step('a-idem', 'confirm', { atEpochSeconds: 1790000111 });
    assert.equal(f2.alreadyConfirmed, true);
    assert.equal(f2.state, 'SEALED');
    assert.equal(f2.sealHash, f1.sealHash);
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), bytesBefore.dead);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytesBefore.snapshot);
    assert.equal(readFileSync(paths.manifestPath, 'utf8'), bytesBefore.manifest);
    assert.equal(readFileSync(paths.initStatePath, 'utf8'), bytesBefore.state);

    await assert.rejects(
      machine.restart('a-idem'),
      (error) => error.code === 'frozen-cannot-restart',
    );
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), bytesBefore.dead);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytesBefore.snapshot);
  } finally {
    t.cleanup();
  }
});

test('半途崩溃续跑：confirm 写到一半失败 / 死档案已写 manifest 未封存 / init-state 丢失', async () => {
  // A) snapshot 写失败 ⇒ 死档案不得存在，状态 SEALING；resume 补齐
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine } = makeMachine(store);
      store.create({ id: 'a-crash1', name: '崩溃1' });
      const paths = xinyunPaths(store.runtimeDirOf('a-crash1'));
      await runThrough(machine, 'a-crash1', 'compile');

      ioWrap.failOnceEnding('snapshot.json.tmp');
      await assert.rejects(
        machine.step('a-crash1', 'confirm', { atEpochSeconds: 1790000200 }),
        (error) => error.code === 'INIT_WRITE_FAILED',
      );
      assert.equal(existsSync(paths.deadArchivePath), false, '派生件写失败时绝不能先封存死档案');
      assert.equal(store.readManifest('a-crash1').state.sealed, false);
      const stateMid = readJson(paths.initStatePath);
      assert.equal(stateMid.state, 'SEALING');
      assert.equal(stateMid.lastError.phase, 'snapshot');

      const resumed = await machine.resume('a-crash1');
      assert.equal(resumed.state, 'SEALED');
      assert.equal(resumed.ready, true);
      assert.equal(store.readManifest('a-crash1').state.sealed, true);
      assert.ok(existsSync(paths.deadArchivePath));
      assert.ok(existsSync(paths.snapshotPath));
      assert.ok(existsSync(paths.birthTurnPath));
      assert.equal(ioWrap.writesEnding('dead-archive.json.tmp'), 1);
    } finally {
      t.cleanup();
    }
  }

  // B) 死档案已写、manifest 更新失败 ⇒ SEALING；resume 不重写死档案，只补 manifest 并封存
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine } = makeMachine(store);
      store.create({ id: 'a-crash2', name: '崩溃2' });
      const paths = xinyunPaths(store.runtimeDirOf('a-crash2'));
      await runThrough(machine, 'a-crash2', 'compile');

      ioWrap.failOnceEnding('archive-manifest.json.tmp');
      await assert.rejects(
        machine.step('a-crash2', 'confirm', { atEpochSeconds: 1790000201 }),
        (error) => error.code === 'INIT_WRITE_FAILED',
      );
      assert.ok(existsSync(paths.deadArchivePath), '死档案应已作为封存点落盘');
      assert.equal(store.readManifest('a-crash2').state.sealed, false);
      assert.equal(readJson(paths.initStatePath).state, 'SEALING');
      assert.equal(ioWrap.writesEnding('dead-archive.json.tmp'), 1);
      const deadBytes = readFileSync(paths.deadArchivePath, 'utf8');

      ioWrap.clearFail();
      const resumed = await machine.resume('a-crash2');
      assert.equal(resumed.state, 'SEALED');
      assert.equal(store.readManifest('a-crash2').state.sealed, true);
      assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBytes, '续跑不得改写死档案');
      assert.equal(ioWrap.writesEnding('dead-archive.json.tmp'), 1, '续跑不得重写死档案');
    } finally {
      t.cleanup();
    }
  }

  // C) init-state.json 半途丢失 ⇒ resume 从盘上事实重建并补齐（render 命中缓存）
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine, counter } = makeMachine(store);
      store.create({ id: 'a-crash3', name: '崩溃3' });
      const paths = xinyunPaths(store.runtimeDirOf('a-crash3'));
      await runThrough(machine, 'a-crash3', 'archive');
      assert.equal(counter.calls, 1);

      rmSync(paths.initStatePath, { force: true });
      const resumed = await machine.resume('a-crash3');
      assert.equal(resumed.state, 'COMPILED');
      assert.equal(resumed.nextStep, 'confirm');
      assert.equal(counter.calls, 1, '续跑不得重复调 render');
      assert.ok(existsSync(paths.initStatePath));

      // init-state 丢失连带 profile.result.axes 丢失 ⇒ confirm 缺 15 轴源 fail-visible 不写半截（不拿 classId 反推）
      await assert.rejects(
        () => machine.step('a-crash3', 'confirm', { atEpochSeconds: 1790000202 }),
        (error) => error.code === 'INIT_SNAPSHOT_FAILED' && /axes|15 轴/u.test(error.message),
      );
      assert.equal(existsSync(paths.snapshotPath), false, '缺轴源不得落半截 snapshot');
      assert.equal(existsSync(paths.deadArchivePath), false, '缺轴源不得封存死档案');
      assert.equal(store.readManifest('a-crash3').state.sealed, false);
      assert.equal(counter.calls, 1);
    } finally {
      t.cleanup();
    }
  }
});

test('输入变化冲突：封存前 archive 改动使 compile 失效，封存后改动被拒且不改盘', async () => {
  // 封存前改 archive ⇒ 回退 ARCHIVED，compile 重新算
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine } = makeMachine(store);
      store.create({ id: 'a-conflict1', name: '冲突1' });
      await runThrough(machine, 'a-conflict1', 'compile');
      const compiled1 = readJson(xinyunPaths(store.runtimeDirOf('a-conflict1')).initStatePath).steps.compile.fingerprint;

      const altered = alteredArchiveInput();
      const archived = await machine.step('a-conflict1', 'archive', altered);
      assert.equal(archived.state, 'ARCHIVED');
      const stateAfterArchive = readJson(xinyunPaths(store.runtimeDirOf('a-conflict1')).initStatePath);
      assert.equal(stateAfterArchive.state, 'ARCHIVED');
      assert.equal(stateAfterArchive.steps.compile.status, 'pending');

      const compiled = await machine.step('a-conflict1', 'compile', {});
      assert.notEqual(compiled.fingerprint, compiled1);

      const sealed = await machine.step('a-conflict1', 'confirm', { atEpochSeconds: 1790000300 });
      assert.equal(sealed.state, 'SEALED');
      assert.equal(sealed.sealHash, hashCanonical(altered.deadArchive));
    } finally {
      t.cleanup();
    }
  }

  // 封存后不同输入 ⇒ ARCHIVE_SEALED / ARCHIVE_SEALED_CONFLICT，文件字节不变
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine } = makeMachine(store);
      store.create({ id: 'a-conflict2', name: '冲突2' });
      const paths = xinyunPaths(store.runtimeDirOf('a-conflict2'));
      await runThrough(machine, 'a-conflict2', 'confirm');
      assert.equal(readJson(paths.initStatePath).state, 'SEALED');

      const bytes = () => ({
        dead: readFileSync(paths.deadArchivePath, 'utf8'),
        snapshot: readFileSync(paths.snapshotPath, 'utf8'),
        manifest: readFileSync(paths.manifestPath, 'utf8'),
        state: readFileSync(paths.initStatePath, 'utf8'),
      });
      const before = bytes();

      await assert.rejects(
        machine.step('a-conflict2', 'archive', alteredArchiveInput()),
        (error) => error.code === 'ARCHIVE_SEALED',
      );
      await assert.rejects(
        machine.step('a-conflict2', 'confirm', { deadArchive: alteredArchiveInput().deadArchive }),
        (error) => error.code === 'ARCHIVE_SEALED_CONFLICT',
      );
      await assert.rejects(
        machine.step('a-conflict2', 'confirm', { sealHash: 'sha256:deadbeef' }),
        (error) => error.code === 'ARCHIVE_SEALED_CONFLICT',
      );
      await assert.rejects(
        machine.step('a-conflict2', 'profile', { axes: { S1: 99 }, result: { classId: 'LLLLLLLL' } }),
        (error) => error.code === 'ARCHIVE_SEALED_CONFLICT',
      );
      assert.deepEqual(bytes(), before, '冲突不得改盘');
    } finally {
      t.cleanup();
    }
  }

  // 封存前已完成 render 后改 profile ⇒ INIT_STATE_CONFLICT
  {
    const t = tempRoot();
    try {
      const ioWrap = makeIo();
      const store = makeStore(t.archivesRoot, { io: ioWrap.io });
      const { machine } = makeMachine(store);
      store.create({ id: 'a-conflict3', name: '冲突3' });
      await runThrough(machine, 'a-conflict3', 'render');
      await assert.rejects(
        machine.step('a-conflict3', 'profile', { axes: { S1: 99 }, result: { classId: 'LLLLLLLL' } }),
        (error) => error.code === 'INIT_STATE_CONFLICT',
      );
    } finally {
      t.cleanup();
    }
  }
});

test('缺口修复：archive 先全量校验再写、写失败不吞；并发写锁拒绝 ARCHIVE_BUSY', async () => {
  const t = tempRoot();
  try {
    const ioWrap = makeIo();
    const store = makeStore(t.archivesRoot, { io: ioWrap.io });
    const { machine } = makeMachine(store);
    store.create({ id: 'a-gap', name: '缺口' });
    const paths = xinyunPaths(store.runtimeDirOf('a-gap'));
    await runThrough(machine, 'a-gap', 'renderConfirm');

    // 坏 archive + 带 identity：必须先校验，identity 不能先落盘
    const invalid = sampleArchiveInput();
    invalid.archive = { blocks: { trait: '只有一项' } };
    await assert.rejects(
      machine.step('a-gap', 'archive', invalid),
      (error) => error.code === 'ARCHIVE_INVALID',
    );
    assert.equal(existsSync(paths.identityPath), false, '校验失败不得先写 identity.json');
    assert.equal(existsSync(paths.draftPath), false, '校验失败不得先写 draft.json');
    assert.equal(existsSync(paths.archiveDraftPath), false);
    assert.equal(readJson(paths.initStatePath).state, 'RENDER_CONFIRMED');

    // identity 写失败 ⇒ 必须抛出 INIT_WRITE_FAILED（不吞），状态不前进
    ioWrap.failOnceEnding('identity.json.tmp');
    await assert.rejects(
      machine.step('a-gap', 'archive', sampleArchiveInput()),
      (error) => error.code === 'INIT_WRITE_FAILED',
    );
    assert.equal(existsSync(paths.identityPath), false);
    assert.equal(readJson(paths.initStatePath).state, 'RENDER_CONFIRMED');

    ioWrap.clearFail();
    const archived = await machine.step('a-gap', 'archive', sampleArchiveInput());
    assert.equal(archived.state, 'ARCHIVED');

    // InitMachine 写操作持锁：被别的写者占锁时拒绝 ARCHIVE_BUSY
    store.create({ id: 'a-busy', name: '锁忙' });
    const held = store.acquireArchiveLock('a-busy', { ownerSessionId: 'other-writer' });
    await assert.rejects(
      machine.step('a-busy', 'profile', { axes: { S1: 1 } }),
      (error) => error.code === 'ARCHIVE_BUSY' && error.retryable === true,
    );
    held.release();
    const ok = await machine.step('a-busy', 'profile', { axes: { S1: 1 } });
    assert.equal(ok.state, 'PROFILED');
  } finally {
    t.cleanup();
  }
});
