import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import {
  createOnboardingProvisioner,
  OnboardingProvisioner,
  ONBOARDING_STATE_SCHEMA,
  resetSession as resetSessionStandalone,
} from '../lib/onboarding.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { OPENING_PROMPT_TEXT } from '../lib/opening-placeholder.js';
import { bindSession, releaseSession } from '../lib/session-binding.js';
import { apply } from '../index.js';
import { tempRoot, makeIo, makeStore, makeMachine, runThrough, readJson } from './_fixtures.mjs';

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

/** 假 DSH provisioning 宿主：实现已核对的 workspaceRegistry / sessionController 接口并支持失败注入。 */
function makeFakeProvisioningHost() {
  let workspaceSeq = 0;
  let sessionSeq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const calls = { workspaceCreate: [], sessionCreate: [], sessionPrompt: [] };
  const fail = { workspaceCreate: false, sessionCreateBefore: false, sessionCreateAfter: false };

  const workspaceRegistry = {
    create(path, title) {
      calls.workspaceCreate.push({ path, title });
      if (fail.workspaceCreate) {
        fail.workspaceCreate = false;
        throw new Error('injected workspace create failure');
      }
      const id = `ws-${++workspaceSeq}`;
      const record = { id, path, title };
      workspaces.set(id, record);
      return record;
    },
    get(id) {
      return workspaces.get(id) ?? null;
    },
    list() {
      return [...workspaces.values()];
    },
    findByPath(path) {
      const target = resolve(path).toLowerCase();
      for (const item of workspaces.values()) {
        if (resolve(item.path).toLowerCase() === target) return item;
      }
      return null;
    },
  };

  const sessionController = {
    create(options = {}) {
      // 严格模拟真实 DSH：session.create 接受 workspaceId 或 cwd 二者之一，不能同时传。
      if (options.workspaceId && options.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      calls.sessionCreate.push({ ...options });
      if (fail.sessionCreateBefore) {
        fail.sessionCreateBefore = false;
        throw new Error('injected session create failure');
      }
      const id = options.sessionId ?? `sess-${++sessionSeq}`;
      if (sessions.has(id)) throw new Error(`session already exists: ${id}`);
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        workspaceId: options.workspaceId ?? null,
        cwd: options.cwd ?? workspace?.path ?? null,
        agentPreset: options.agentPreset ?? null,
        // 真实 DSH 新会话文件仅 header，list 行 blank===true；首次 prompt 后脱离 blank。
        blank: true,
      };
      sessions.set(id, record);
      if (fail.sessionCreateAfter) {
        fail.sessionCreateAfter = false;
        throw new Error('injected failure after session created (response lost)');
      }
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) {
      return sessions.get(id) ?? null;
    },
    list() {
      return [...sessions.values()];
    },
    prompt(request, signal) {
      // 真实 DSH：signal 必传（先 throwIfAborted 再准入）。占位轮由 onboarding 在建会话后调用一次。
      if (signal?.aborted) throw new Error('aborted');
      calls.sessionPrompt.push({ ...request });
      const target = sessions.get(request.sessionId);
      if (target) target.blank = false;
      return { accepted: true };
    },
  };

  return {
    workspaceRegistry,
    sessionController,
    calls,
    fail,
    workspaces,
    sessions,
    deleteSession(id) {
      sessions.delete(id);
    },
  };
}

function makeProvisioner(store, machine, host, extra = {}) {
  return createOnboardingProvisioner({
    store,
    machine,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    nowIso: () => '2026-12-15T00:00:00.000Z',
    clock: () => 1790000000,
    ...extra,
  });
}

function setupArchive({ io = null, stopAfter = 'compile' } = {}) {
  const t = tempRoot('xinyun-onboarding-');
  const store = makeStore(t.archivesRoot, io === null ? {} : { io });
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'a-onb', name: '小云' });
  return { t, store, machine, archive, stopAfter };
}

test('假 sessionController 严格模拟 DSH：同时传 workspaceId 与 cwd 抛同样错误', () => {
  const host = makeFakeProvisioningHost();
  const ws = host.workspaceRegistry.create('/tmp/ws-like', '测试');
  assert.throws(
    () => host.sessionController.create({ workspaceId: ws.id, cwd: ws.path, sessionId: 's-strict', agentPreset: 'xinyun-role' }),
    /session\.create accepts workspaceId or cwd, not both/,
  );
  assert.equal(host.sessions.size, 0);
});

test('M3-A confirmAndProvision：确认封存后自动建 workspace + 首个会话 + 绑定，UI 可直接跳转；重复调用幂等', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    assert.ok(onboarding instanceof OnboardingProvisioner);
    const paths = xinyunPaths(archive.runtimeDir);

    await runThrough(machine, archive.archiveId, 'compile');

    // 未封存：拒绝 provision，且不创建任何 workspace/会话。
    const before = await onboarding.provision(archive.archiveId);
    assert.equal(before.ok, false);
    assert.equal(before.code, 'ARCHIVE_NOT_SEALED');
    assert.equal(before.retryable, false);
    assert.equal(host.calls.workspaceCreate.length, 0);
    assert.equal(host.calls.sessionCreate.length, 0);
    assert.equal(existsSync(paths.sessionBindingPath), false);

    const result = await onboarding.confirmAndProvision(archive.archiveId);
    assert.equal(result.ok, true);
    assert.equal(result.status, 'ready');
    assert.equal(result.ready, true);
    assert.equal(result.frozen, false);
    assert.equal(result.uiReady, true);
    assert.equal(result.workspaceCreated, true);
    assert.equal(result.sessionCreated, true);
    assert.equal(result.bindingCreated, true);
    assert.equal(result.confirm.state, 'SEALED');
    assert.equal(result.navigation.archiveId, archive.archiveId);
    assert.equal(result.navigation.workspaceId, result.workspaceId);
    assert.equal(result.navigation.sessionId, result.sessionId);
    assert.equal(result.navigation.cwd, archive.workspacePath);
    assert.equal(result.navigation.preset, 'xinyun-role');

    // 开场占位轮：新建会话后自动发一次占位 prompt（让 DSH 会话脱离 blank，持久/可打开）。
    assert.equal(host.calls.sessionPrompt.length, 1, '新建会话后发一次占位 prompt');
    assert.equal(host.calls.sessionPrompt[0].sessionId, result.sessionId);
    assert.deepEqual(host.calls.sessionPrompt[0].content, [{ type: 'text', text: OPENING_PROMPT_TEXT }]);
    assert.equal(result.openingTurn.sent, true);

    // DSH 宿主调用：workspace path = 档案目录；首个会话创建 payload 只传 workspaceId，不传 cwd。
    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.workspaceCreate[0].path, archive.workspacePath);
    assert.equal(host.calls.workspaceCreate[0].title, '小云');
    assert.equal(host.calls.sessionCreate.length, 1);
    const createArgs = host.calls.sessionCreate[0];
    assert.equal(createArgs.workspaceId, result.workspaceId);
    assert.equal('cwd' in createArgs, false, '已有 workspaceId 时不得同时传 cwd');
    assert.equal(createArgs.cwd, undefined);
    assert.equal(createArgs.agentPreset, 'xinyun-role');
    assert.equal(createArgs.sessionId, result.sessionId);
    assert.deepEqual(Object.keys(createArgs).sort(), ['agentPreset', 'sessionId', 'workspaceId']);
    assert.equal(host.sessions.get(result.sessionId).cwd, archive.workspacePath, '宿主按 workspaceId 解析会话 cwd');

    // 绑定落档案内；manifest 与 index 同步持久化 workspaceId / primary / pending。
    const binding = readJson(paths.sessionBindingPath);
    assert.equal(binding.schema, 'xinyun-session-binding/v1');
    assert.equal(binding.archiveId, archive.archiveId);
    assert.equal(binding.activeSessionId, result.sessionId);
    assert.deepEqual(binding.boundSessionIds, [result.sessionId]);

    const manifest = store.readManifest(archive.archiveId);
    assert.equal(manifest.state.sealed, true);
    assert.equal(manifest.workspace.workspaceId, result.workspaceId);
    assert.equal(manifest.workspace.primarySessionId, result.sessionId);
    assert.equal(manifest.workspace.pendingSessionId, null);
    const index = readJson(join(t.archivesRoot, 'index.json'));
    const entry = index.list.find((item) => item.id === archive.archiveId);
    assert.equal(entry.workspaceId, result.workspaceId);
    assert.equal(entry.primarySessionId, result.sessionId);
    assert.equal(entry.pendingSessionId, null);
    assert.equal(index.current, null, '无全局 current 档案');

    // 失败可重试读数：成功状态。
    const inspected = await onboarding.inspect(archive.archiveId);
    assert.equal(inspected.status, 'ready');
    assert.equal(inspected.frozen, false);
    assert.equal(inspected.lastError, null);
    assert.equal(inspected.navigation.sessionId, result.sessionId);
    const stateFile = readJson(paths.onboardingStatePath);
    assert.equal(stateFile.schema, ONBOARDING_STATE_SCHEMA);
    assert.equal(stateFile.status, 'ready');
    assert.equal(stateFile.attempts, 2, '未封存失败 1 次 + confirmAndProvision 成功 1 次');

    // 重复一站式调用：不重复建 workspace/会话，绑定文件字节不变。
    const bindingBytes = readFileSync(paths.sessionBindingPath, 'utf8');
    const again = await onboarding.confirmAndProvision(archive.archiveId);
    assert.equal(again.ok, true);
    assert.equal(again.status, 'ready');
    assert.equal(again.sessionId, result.sessionId);
    assert.equal(again.workspaceId, result.workspaceId);
    assert.equal(again.reusedExistingBinding, true);
    assert.equal(again.workspaceCreated, false);
    assert.equal(again.sessionCreated, false);
    assert.equal(host.calls.workspaceCreate.length, 1, 'workspace 已存在复用，不再 create');
    assert.equal(host.calls.sessionCreate.length, 1, '绑定已存在，不再建第二个会话');
    assert.equal(host.calls.sessionPrompt.length, 1, '复用已有绑定时不再发占位 prompt');
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBytes, '幂等绑定不改文件字节');
    assert.equal(again.confirm.alreadyConfirmed, true);
    assert.equal((await onboarding.inspect(archive.archiveId)).status, 'ready');
  } finally {
    t.cleanup();
  }
});

test('M3-A 失败重试：workspace 创建失败 / 创建后 manifest 持久化失败，重试都不重复建 workspace', async () => {
  // 情况 1：workspaceRegistry.create 抛错，重试后才创建成功。
  {
    const { t, store, machine, archive } = setupArchive();
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host);
      await runThrough(machine, archive.archiveId, 'confirm');
      host.fail.workspaceCreate = true;

      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.status, 'failed');
      assert.equal(failed.code, 'WORKSPACE_CREATE_FAILED');
      assert.equal(failed.retryable, true);
      assert.equal(failed.phase, 'workspace');
      assert.equal(failed.attempts, 1);
      assert.match(failed.lastError.code, /WORKSPACE_CREATE_FAILED/);
      assert.equal(host.calls.workspaceCreate.length, 1);
      assert.equal(host.calls.sessionCreate.length, 0);
      assert.equal(host.workspaces.size, 0);

      const failedInspect = await onboarding.inspect(archive.archiveId);
      assert.equal(failedInspect.status, 'failed');
      assert.equal(failedInspect.lastError.code, 'WORKSPACE_CREATE_FAILED');

      const retried = await onboarding.provision(archive.archiveId);
      assert.equal(retried.ok, true);
      assert.equal(retried.status, 'ready');
      assert.equal(retried.attempts, 2);
      assert.equal(host.calls.workspaceCreate.length, 2, '第一次失败未建出 workspace，第二次成功');
      assert.equal(host.workspaces.size, 1);
      assert.equal(host.calls.sessionCreate.length, 1);
    } finally {
      t.cleanup();
    }
  }

  // 情况 2：workspace 已创建成功，但写 manifest/index 失败（崩溃窗口）⇒ 重试按 path 认领复用。
  {
    const ioWrap = makeIo();
    const { t, store, machine, archive } = setupArchive({ io: ioWrap.io });
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host, { io: ioWrap.io });
      await runThrough(machine, archive.archiveId, 'confirm');
      ioWrap.failOnceEnding('archive-manifest.json.tmp');

      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.status, 'failed');
      assert.equal(failed.phase, 'workspace');
      assert.equal(failed.code, 'ARCHIVE_WRITE_FAILED');
      assert.equal(failed.retryable, true);
      assert.equal(host.calls.workspaceCreate.length, 1);
      assert.equal(host.workspaces.size, 1);
      assert.equal(host.calls.sessionCreate.length, 0, 'workspaceId 未持久化前不建会话');

      const retried = await onboarding.provision(archive.archiveId);
      assert.equal(retried.ok, true);
      assert.equal(retried.workspaceClaimed, true);
      assert.equal(retried.workspaceId, [...host.workspaces.keys()][0]);
      assert.equal(host.calls.workspaceCreate.length, 1, '按 path 认领原 workspace，不重复 create');
      assert.equal(host.workspaces.size, 1);
      assert.equal(host.calls.sessionCreate.length, 1);
      assert.equal(store.readManifest(archive.archiveId).workspace.workspaceId, retried.workspaceId);
    } finally {
      t.cleanup();
    }
  }
});

test('M3-A 失败重试：会话创建失败 / 创建后响应丢失，重试复用 pending sessionId 认领，不产生第二个会话', async () => {
  // 情况 1：create 直接失败，pending 已预占；重试同 sessionId 创建成功。
  {
    const { t, store, machine, archive } = setupArchive();
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host);
      await runThrough(machine, archive.archiveId, 'confirm');
      host.fail.sessionCreateBefore = true;

      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.code, 'SESSION_CREATE_FAILED');
      assert.equal(failed.retryable, true);
      assert.equal(failed.phase, 'session');
      assert.equal(host.calls.sessionCreate.length, 1);
      assert.equal(host.sessions.size, 0);
      const manifestMid = store.readManifest(archive.archiveId);
      const pendingId = manifestMid.workspace.pendingSessionId;
      assert.match(pendingId, /^session-xinyun-/);
      assert.equal(manifestMid.workspace.primarySessionId, null);
      assert.equal(host.calls.sessionCreate[0].sessionId, pendingId);

      const retried = await onboarding.provision(archive.archiveId);
      assert.equal(retried.ok, true);
      assert.equal(retried.sessionId, pendingId, '重试复用同一预占 sessionId');
      assert.equal(retried.sessionCreated, true);
      assert.equal(host.calls.sessionCreate.length, 2);
      assert.equal(host.calls.sessionCreate[1].sessionId, pendingId);
      assert.equal('cwd' in host.calls.sessionCreate[1], false, '重试 payload 同样不传 cwd');
      assert.equal(host.sessions.size, 1);
      assert.equal(store.readManifest(archive.archiveId).workspace.primarySessionId, pendingId);
      assert.equal(store.readManifest(archive.archiveId).workspace.pendingSessionId, null);
    } finally {
      t.cleanup();
    }
  }

  // 情况 2：会话已在宿主创建成功但响应丢失（崩溃窗口）；重试必须认领复用，不再调 create。
  {
    const { t, store, machine, archive } = setupArchive();
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host);
      await runThrough(machine, archive.archiveId, 'confirm');
      host.fail.sessionCreateAfter = true;

      const result = await onboarding.provision(archive.archiveId);
      assert.equal(result.ok, true);
      assert.equal(result.status, 'ready');
      assert.equal(host.calls.sessionCreate.length, 1);
      assert.equal(host.sessions.size, 1, '假宿主实际已建出会话（模拟响应丢失）');
      const pendingId = [...host.sessions.keys()][0];
      assert.equal(result.sessionId, pendingId);
      assert.equal(result.sessionClaimed, true, '崩溃窗口会话被认领复用');
      assert.equal(result.sessionCreated, false);
      assert.equal(store.readManifest(archive.archiveId).workspace.primarySessionId, pendingId);
      assert.equal(store.readManifest(archive.archiveId).workspace.pendingSessionId, null);
      assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, pendingId);

      const again = await onboarding.provision(archive.archiveId);
      assert.equal(again.ok, true);
      assert.equal(again.sessionId, pendingId);
      assert.equal(host.calls.sessionCreate.length, 1, '再次调用不得 create 第二个会话');
      assert.equal(host.sessions.size, 1);
    } finally {
      t.cleanup();
    }
  }
});

test('M3-A 失败重试：绑定写入失败 / 绑定已写但 manifest 未更新，重试不新建会话且绑定幂等', async () => {
  // 情况 1：写 session-binding.json 失败；重试复用已建会话并补写绑定。
  {
    const ioWrap = makeIo();
    const { t, store, machine, archive } = setupArchive({ io: ioWrap.io });
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host, { io: ioWrap.io });
      await runThrough(machine, archive.archiveId, 'confirm');
      ioWrap.failOnceEnding('session-binding.json.tmp');

      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.status, 'failed');
      assert.equal(failed.code, 'ARCHIVE_WRITE_FAILED');
      assert.equal(failed.retryable, true);
      assert.equal(failed.phase, 'binding');
      assert.equal(host.calls.workspaceCreate.length, 1);
      assert.equal(host.calls.sessionCreate.length, 1);
      assert.equal(host.sessions.size, 1);
      assert.equal(existsSync(xinyunPaths(archive.runtimeDir).sessionBindingPath), false);

      const retried = await onboarding.provision(archive.archiveId);
      assert.equal(retried.ok, true);
      assert.equal(retried.sessionId, [...host.sessions.keys()][0]);
      assert.equal(retried.sessionCreated, false);
      assert.equal(retried.sessionClaimed, true);
      assert.equal(retried.bindingCreated, true);
      assert.equal(host.calls.sessionCreate.length, 1, '绑定失败重试不重复建会话');
      assert.equal(host.calls.workspaceCreate.length, 1);
      assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, retried.sessionId);
    } finally {
      t.cleanup();
    }
  }

  // 情况 2：绑定文件已成功写入，但随后持久化 manifest primary/pending 失败（崩溃窗口）。
  {
    const ioWrap = makeIo();
    const { t, store, machine, archive } = setupArchive({ io: ioWrap.io });
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host, { io: ioWrap.io });
      await runThrough(machine, archive.archiveId, 'confirm');
      let manifestTmpAttempts = 0;
      ioWrap.state.fail = (path) => {
        if (!path.endsWith('archive-manifest.json.tmp')) return false;
        manifestTmpAttempts += 1;
        return manifestTmpAttempts === 3; // 1=workspaceId，2=pendingSessionId，3=绑定后写 primary 失败
      };

      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.code, 'ARCHIVE_WRITE_FAILED');
      assert.equal(failed.retryable, true);
      assert.equal(host.calls.sessionCreate.length, 1);
      const bindingPath = xinyunPaths(archive.runtimeDir).sessionBindingPath;
      const binding = readJson(bindingPath);
      assert.equal(binding.activeSessionId, [...host.sessions.keys()][0]);
      const bindingBytes = readFileSync(bindingPath, 'utf8');
      const manifestMid = store.readManifest(archive.archiveId);
      assert.equal(manifestMid.workspace.primarySessionId, null, 'manifest 尚未升级 primary');
      assert.equal(manifestMid.workspace.pendingSessionId, binding.activeSessionId);
      ioWrap.clearFail();

      const retried = await onboarding.provision(archive.archiveId);
      assert.equal(retried.ok, true);
      assert.equal(retried.sessionId, binding.activeSessionId);
      assert.equal(retried.reusedExistingBinding, true);
      assert.equal(retried.sessionCreated, false);
      assert.equal(host.calls.sessionCreate.length, 1, '已有绑定恢复不新建会话');
      assert.equal(host.calls.workspaceCreate.length, 1);
      assert.equal(readFileSync(bindingPath, 'utf8'), bindingBytes, '恢复时不重写绑定文件');
      const manifestFinal = store.readManifest(archive.archiveId);
      assert.equal(manifestFinal.workspace.primarySessionId, binding.activeSessionId);
      assert.equal(manifestFinal.workspace.pendingSessionId, null);
    } finally {
      t.cleanup();
    }
  }
});

test('M3-A 已有绑定后禁止改绑/新建会话；释放 active 后也只允许原会话', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    const ready = await onboarding.provision(archive.archiveId);
    assert.equal(ready.ok, true);
    const sessionId = ready.sessionId;
    const paths = xinyunPaths(archive.runtimeDir);
    const bindingBytes = readFileSync(paths.sessionBindingPath, 'utf8');

    assert.throws(
      () => bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-other' }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT',
    );
    await assert.rejects(
      () => onboarding.ensureBinding(archive.archiveId, 'sess-other'),
      (error) => error.code === 'SESSION_BINDING_CONFLICT',
    );
    await assert.rejects(
      () => onboarding.ensureFirstSession(ready.workspaceId, archive.workspacePath, 'xinyun-role', { sessionId: 'sess-other' }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT',
    );
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBytes);
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(host.workspaces.size, 1);

    const conflictResult = await onboarding.provision(archive.archiveId, { sessionId: 'sess-other' });
    assert.equal(conflictResult.ok, false);
    assert.equal(conflictResult.code, 'SESSION_BINDING_CONFLICT');
    assert.equal(conflictResult.retryable, false);
    assert.equal(host.calls.sessionCreate.length, 1, '改绑请求不得新建会话');
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBytes);

    // 释放 active（agent/disposed 语义）后：原会话可恢复，额外新会话仍被拒绝。
    releaseSession({ store, archiveId: archive.archiveId, sessionId });
    const released = readJson(paths.sessionBindingPath);
    assert.equal(released.activeSessionId, null);
    const releasedBytes = readFileSync(paths.sessionBindingPath, 'utf8');
    assert.throws(
      () => bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-other-2' }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT',
    );
    await assert.rejects(
      () => onboarding.ensureFirstSession(ready.workspaceId, archive.workspacePath, 'xinyun-role', { sessionId: 'sess-other-2' }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT',
    );
    const afterRelease = await onboarding.provision(archive.archiveId);
    assert.equal(afterRelease.ok, true);
    assert.equal(afterRelease.sessionId, sessionId);
    assert.equal(afterRelease.reusedExistingBinding, true);
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), releasedBytes, '释放态恢复不重写绑定');
  } finally {
    t.cleanup();
  }
});

test('M3-A 多档案各自独立：各自 workspace/会话/绑定/ids；缺会话只冻结该档案', async () => {
  const t = tempRoot('xinyun-onboarding-multi-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);

    const a = store.create({ id: 'a-one', name: '小云' });
    const b = store.create({ id: 'b-two', name: '小雪' });
    await runThrough(machine, a.archiveId, 'confirm');
    await runThrough(machine, b.archiveId, 'confirm');

    const ra = await onboarding.provision(a.archiveId);
    const rb = await onboarding.provision(b.archiveId);
    assert.equal(ra.ok, true);
    assert.equal(rb.ok, true);
    assert.notEqual(ra.workspaceId, rb.workspaceId);
    assert.notEqual(ra.sessionId, rb.sessionId);
    assert.equal(ra.workspacePath, a.workspacePath);
    assert.equal(rb.workspacePath, b.workspacePath);
    assert.equal(host.calls.workspaceCreate.length, 2);
    assert.equal(host.calls.sessionCreate.length, 2);
    assert.equal(host.sessions.get(ra.sessionId).cwd, a.workspacePath);
    assert.equal(host.sessions.get(rb.sessionId).cwd, b.workspacePath);
    assert.equal(host.sessions.get(ra.sessionId).workspaceId, ra.workspaceId);
    assert.equal(host.sessions.get(rb.sessionId).workspaceId, rb.workspaceId);

    const bindingA = readJson(xinyunPaths(a.runtimeDir).sessionBindingPath);
    const bindingB = readJson(xinyunPaths(b.runtimeDir).sessionBindingPath);
    assert.equal(bindingA.archiveId, 'a-one');
    assert.equal(bindingA.activeSessionId, ra.sessionId);
    assert.equal(bindingB.archiveId, 'b-two');
    assert.equal(bindingB.activeSessionId, rb.sessionId);

    const manifestA = store.readManifest(a.archiveId);
    const manifestB = store.readManifest(b.archiveId);
    assert.equal(manifestA.workspace.workspaceId, ra.workspaceId);
    assert.equal(manifestA.workspace.primarySessionId, ra.sessionId);
    assert.equal(manifestB.workspace.workspaceId, rb.workspaceId);
    assert.equal(manifestB.workspace.primarySessionId, rb.sessionId);
    const index = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(index.current, null);
    const entryA = index.list.find((item) => item.id === 'a-one');
    const entryB = index.list.find((item) => item.id === 'b-two');
    assert.equal(entryA.workspaceId, ra.workspaceId);
    assert.equal(entryB.workspaceId, rb.workspaceId);
    assert.equal(entryA.primarySessionId, ra.sessionId);
    assert.equal(entryB.primarySessionId, rb.sessionId);

    // 删除 A 的绑定会话：A 冻结且不新建；B 仍 ready 且不受影响。
    host.deleteSession(ra.sessionId);
    const frozenA = await onboarding.provision(a.archiveId);
    assert.equal(frozenA.ok, false);
    assert.equal(frozenA.status, 'frozen');
    assert.equal(frozenA.frozen, true);
    assert.equal(frozenA.code, 'ARCHIVE_FROZEN');
    assert.equal(frozenA.retryable, false);
    assert.equal(host.calls.sessionCreate.length, 2, 'A 冻结不得新建会话');
    assert.equal(host.sessions.has(ra.sessionId), false);

    const readyB = await onboarding.provision(b.archiveId);
    assert.equal(readyB.ok, true);
    assert.equal(readyB.sessionId, rb.sessionId);
    assert.equal(readyB.workspaceId, rb.workspaceId);
    assert.equal(host.calls.workspaceCreate.length, 2);
    assert.equal(host.calls.sessionCreate.length, 2);
    assert.equal(readJson(xinyunPaths(a.runtimeDir).sessionBindingPath).activeSessionId, ra.sessionId);
    assert.equal(readJson(xinyunPaths(b.runtimeDir).sessionBindingPath).activeSessionId, rb.sessionId);

    // 两档案写盘只落在 archivesRoot 内。
    const files = listFiles(t.dir);
    for (const rel of files) {
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
      assert.ok(rel === 'archives/index.json' || rel.startsWith('archives/a-one/') || rel.startsWith('archives/b-two/'), `意外文件：${rel}`);
      assert.equal(rel.endsWith('.tmp'), false, `残留 .tmp：${rel}`);
    }
  } finally {
    t.cleanup();
  }
});

test('M3-A 缺失绑定会话 ⇒ 档案冻结（不自动新建），保留原 primarySessionId 等待恢复/删除档案', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    const ready = await onboarding.provision(archive.archiveId);
    assert.equal(ready.ok, true);

    host.deleteSession(ready.sessionId);
    const frozen = await onboarding.provision(archive.archiveId);
    assert.equal(frozen.ok, false);
    assert.equal(frozen.status, 'frozen');
    assert.equal(frozen.frozen, true);
    assert.equal(frozen.code, 'ARCHIVE_FROZEN');
    assert.equal(frozen.retryable, false);
    assert.equal(frozen.navigation, null);
    assert.match(frozen.message, /缺失/);
    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.sessionCreate.length, 1, '冻结不得自动新建第二个会话');
    assert.equal(host.sessions.size, 0);

    const inspected = await onboarding.inspect(archive.archiveId);
    assert.equal(inspected.status, 'frozen');
    assert.equal(inspected.frozen, true);
    assert.equal(inspected.sessionExists, false);
    assert.equal(inspected.primarySessionId, ready.sessionId, '原绑定会话 id 保留不变');
    assert.equal(inspected.pendingSessionId, null);
    assert.equal(inspected.navigation, null);
    assert.equal(inspected.retryable, false);

    await assert.rejects(
      () => onboarding.ensureFirstSession(ready.workspaceId, archive.workspacePath, 'xinyun-role'),
      (error) => error.code === 'ARCHIVE_FROZEN' && error.detail.status === 'frozen',
    );
    const frozenAgain = await onboarding.confirmAndProvision(archive.archiveId);
    assert.equal(frozenAgain.ok, false);
    assert.equal(frozenAgain.status, 'frozen');
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(store.readManifest(archive.archiveId).workspace.primarySessionId, ready.sessionId);
  } finally {
    t.cleanup();
  }
});

test('M3-A 禁止 reset 路径：reset/resetSession/resetConversation 与封存后 restart 全部拒绝且不改盘；无全局 current', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    const ready = await onboarding.provision(archive.archiveId);
    assert.equal(ready.ok, true);
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshotBefore = readFileSync(paths.snapshotPath, 'utf8');
    const bindingBefore = readFileSync(paths.sessionBindingPath, 'utf8');
    const manifestBefore = readFileSync(paths.manifestPath, 'utf8');
    const stateBefore = readFileSync(paths.onboardingStatePath, 'utf8');

    for (const attempt of [
      () => onboarding.reset(archive.archiveId),
      () => onboarding.resetSession(archive.archiveId),
      () => onboarding.resetConversation(archive.archiveId),
      () => resetSessionStandalone(archive.archiveId),
    ]) {
      await assert.rejects(attempt, (error) => error.code === 'ARCHIVE_NO_RESET' && error.retryable === false);
    }
    await assert.rejects(
      () => machine.restart(archive.archiveId),
      (error) => error.code === 'frozen-cannot-restart' && error.retryable === false,
    );
    assert.throws(
      () => store.switchCurrent(archive.archiveId),
      (error) => error.code === 'ARCHIVE_CURRENT_REMOVED',
    );

    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore, '禁止 reset 后快照字节不变');
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBefore, '禁止 reset 后绑定字节不变');
    assert.equal(readFileSync(paths.manifestPath, 'utf8'), manifestBefore, '禁止 reset 后 manifest 字节不变');
    assert.equal(readFileSync(paths.onboardingStatePath, 'utf8'), stateBefore, '禁止 reset 后 onboarding 读数不变');
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(existsSync(paths.sessionBindingPath), true);
    const index = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(index.current, null, '无全局 current 档案');
    assert.equal(readJson(paths.sessionBindingPath).activeSessionId, ready.sessionId);
  } finally {
    t.cleanup();
  }
});

test('M3-A 修复 M-2：bound 快路径核实/认领 workspace，宿主删除 workspace 时不返回假 ready', async () => {
  // 情况 1：workspace 被宿主删除，会话仍在 ⇒ 重新核实并补建 workspace，navigation 指向新 workspace。
  {
    const { t, store, machine, archive } = setupArchive();
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host);
      await runThrough(machine, archive.archiveId, 'confirm');
      const ready = await onboarding.provision(archive.archiveId);
      assert.equal(ready.ok, true);
      assert.equal(host.workspaces.has(ready.workspaceId), true);

      host.workspaces.delete(ready.workspaceId);
      const repaired = await onboarding.provision(archive.archiveId);
      assert.equal(repaired.ok, true);
      assert.equal(repaired.status, 'ready');
      assert.notEqual(repaired.workspaceId, ready.workspaceId, '不得返回已失效的旧 workspaceId');
      assert.equal(host.workspaces.has(repaired.workspaceId), true, '返回的 workspaceId 必须真实存在于宿主');
      assert.equal(host.calls.workspaceCreate.length, 2);
      assert.equal(repaired.workspaceCreated, true);
      assert.equal(repaired.sessionId, ready.sessionId, '绑定会话保持不变');
      assert.equal(store.readManifest(archive.archiveId).workspace.workspaceId, repaired.workspaceId, 'manifest 持久化新 workspaceId');
      assert.equal(host.calls.sessionCreate.length, 1, '不新建会话');
    } finally {
      t.cleanup();
    }
  }

  // 情况 2：workspace 被宿主删除且补建失败 ⇒ 返回 failed，不得返回 ready。
  {
    const { t, store, machine, archive } = setupArchive();
    try {
      const host = makeFakeProvisioningHost();
      const onboarding = makeProvisioner(store, machine, host);
      await runThrough(machine, archive.archiveId, 'confirm');
      const ready = await onboarding.provision(archive.archiveId);
      assert.equal(ready.ok, true);

      host.workspaces.delete(ready.workspaceId);
      host.fail.workspaceCreate = true;
      const failed = await onboarding.provision(archive.archiveId);
      assert.equal(failed.ok, false);
      assert.equal(failed.status, 'failed');
      assert.equal(failed.ready, false);
      assert.equal(failed.code, 'WORKSPACE_CREATE_FAILED');
      assert.equal(failed.navigation, null);
      assert.equal(failed.phase, 'workspace');
    } finally {
      t.cleanup();
    }
  }
});

test('M3-A 修复 L-1：onboarding 诊断读数落盘失败时返回 diagWriteOk:false，主流程不受影响', async () => {
  const ioWrap = makeIo();
  const { t, store, machine, archive } = setupArchive({ io: ioWrap.io });
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host, { io: ioWrap.io });
    await runThrough(machine, archive.archiveId, 'confirm');
    ioWrap.state.fail = (path) => path.endsWith('onboarding-state.json.tmp');
    const ready = await onboarding.provision(archive.archiveId);
    assert.equal(ready.ok, true, 'diag 写失败不得影响主流程');
    assert.equal(ready.diagWriteOk, false);
    ioWrap.clearFail();
    const again = await onboarding.provision(archive.archiveId);
    assert.equal(again.ok, true);
    assert.equal(again.diagWriteOk, true);
  } finally {
    t.cleanup();
  }
});

test('M3-A apply 暴露 onboarding 句柄并导出 onboarding 模块；schema 校验可选 provisioning 字段', async () => {
  const t = tempRoot('xinyun-onboarding-apply-');
  try {
    const host = makeFakeProvisioningHost();
    const ctx = {
      ...host,
      agentPresets: { register: () => ({ ok: true }) },
      agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'm' }) },
      llm: { listProviders: () => ['p'] },
      on: () => () => {},
    };
    const applied = apply(ctx, {
      archivesRoot: t.archivesRoot,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    assert.equal(applied.configured, true);
    assert.ok(applied.onboarding instanceof OnboardingProvisioner);
    assert.equal(applied.onboarding.workspaceRegistry, host.workspaceRegistry);
    assert.equal(applied.onboarding.sessionController, host.sessionController);

    const auto = apply({}, { homedir: t.dir });
    assert.ok(auto.onboarding instanceof OnboardingProvisioner, '零配置安装也提供 onboarding');
    assert.equal(resolve(auto.store.workspaceRoot), resolve(t.dir, '.dsh', 'xinyun-role', 'archives'));
    auto.dispose();
  } finally {
    t.cleanup();
  }
});

test('已绑定但会话仍 blank（旧档案 / 上次占位没发成）：provision 补发一次占位 prompt', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    const first = await onboarding.provision(archive.archiveId);
    assert.equal(first.ok, true);
    const sid = first.sessionId;
    assert.equal(host.calls.sessionPrompt.length, 1, '新建会话时已发一次');

    // 模拟会话仍是 blank（例如旧档案或上次占位未成功）。
    host.sessions.get(sid).blank = true;
    const second = await onboarding.provision(archive.archiveId);
    assert.equal(second.ok, true);
    assert.equal(host.calls.sessionPrompt.length, 2, 'blank 会话补发占位 prompt');
    assert.equal(host.calls.sessionPrompt.at(-1).sessionId, sid);

    // 已非 blank：不再重复发。
    host.sessions.get(sid).blank = false;
    await onboarding.provision(archive.archiveId);
    assert.equal(host.calls.sessionPrompt.length, 2, '非 blank 会话不再发占位');
  } finally {
    t.cleanup();
  }
});

test('ensureFirstSession 返回 created:false（create 后异常收养）且会话仍 blank：provision 仍发开场占位', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    host.fail.sessionCreateAfter = true;
    const result = await onboarding.provision(archive.archiveId);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.sessionCreated, false, '异常收养路径 created=false');
    assert.equal(result.sessionClaimed, true);
    assert.equal(host.calls.sessionPrompt.length, 1, 'created=false 但会话仍 blank 也要发占位 prompt');
    assert.equal(host.calls.sessionPrompt[0].sessionId, result.sessionId);
    assert.deepEqual(host.calls.sessionPrompt[0].content, [{ type: 'text', text: OPENING_PROMPT_TEXT }]);
    assert.equal(result.openingTurn.sent, true);
    assert.equal(host.sessions.get(result.sessionId).blank, false, '占位 prompt 后脱离 blank');
  } finally {
    t.cleanup();
  }
});

test('ensureFirstSession 返回 created:false 且会话非 blank：provision 不重复发占位 prompt', async () => {
  const { t, store, machine, archive } = setupArchive();
  try {
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host);
    await runThrough(machine, archive.archiveId, 'confirm');
    // 已存在的会话（非 blank）：ensureFirstSession 走认领复用，created=false。
    const existing = host.sessionController.create({ sessionId: 'sess-preexisting', agentPreset: 'xinyun-role' });
    host.sessions.get(existing.sessionId).blank = false;
    const result = await onboarding.provision(archive.archiveId, { sessionId: 'sess-preexisting' });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.sessionId, 'sess-preexisting');
    assert.equal(result.sessionCreated, false);
    assert.equal(host.calls.sessionPrompt.length, 0, '非 blank 会话不得发占位 prompt');
    assert.equal(result.openingTurn, undefined);
  } finally {
    t.cleanup();
  }
});

test('共享工作区：全局 workspaceRoot 下档案由软件建在 <root>/<archiveId>，DSH 里只建一个「方寸心云角色」工作区', async () => {
  const t = tempRoot('xinyun-shared-ws-');
  try {
    const workspaceRoot = join(t.dir, '角色工作区');
    const store = makeStore(t.archivesRoot, { workspaceRoot });
    const { machine } = makeMachine(store);
    const host = makeFakeProvisioningHost();
    const onboarding = makeProvisioner(store, machine, host, { workspaceRoot, workspaceTitle: '方寸心云角色' });

    // 即使调用方传了逐档案位置，也被忽略（位置由软件统一管理）。
    const a1 = store.create({ id: 'a-one', name: '甲', workspacePath: join(t.dir, '别处') });
    const a2 = store.create({ id: 'a-two', name: '乙' });
    assert.equal(a1.workspacePath, join(workspaceRoot, 'a-one'));
    assert.equal(a2.workspacePath, join(workspaceRoot, 'a-two'));
    assert.equal(existsSync(join(t.dir, '别处')), false, '不得在 workspaceRoot 之外建档案目录');

    await runThrough(machine, 'a-one', 'confirm');
    await runThrough(machine, 'a-two', 'confirm');
    const r1 = await onboarding.provision('a-one');
    const r2 = await onboarding.provision('a-two');
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);

    assert.equal(host.calls.workspaceCreate.length, 1, '两个档案只建一个 DSH 工作区');
    assert.equal(host.calls.workspaceCreate[0].path, workspaceRoot);
    assert.equal(host.calls.workspaceCreate[0].title, '方寸心云角色');
    assert.equal(r1.workspaceId, r2.workspaceId, '两个档案共用同一个 workspaceId');
    assert.equal(r1.navigation.cwd, workspaceRoot, '共享工作区下会话 cwd = 共享 workspaceRoot');
    assert.equal(r2.navigation.cwd, workspaceRoot, '共享工作区下会话 cwd = 共享 workspaceRoot');
    assert.equal(host.sessions.get(r1.sessionId).cwd, workspaceRoot, '宿主会话 cwd 也是共享 workspaceRoot');
    assert.equal(host.sessions.get(r2.sessionId).cwd, workspaceRoot, '宿主会话 cwd 也是共享 workspaceRoot');
    assert.equal(r1.navigation.workspacePath, join(workspaceRoot, 'a-one'), '档案数据 path 仍是 <root>/<archiveId>');
    assert.equal(r2.navigation.workspacePath, join(workspaceRoot, 'a-two'), '档案数据 path 仍是 <root>/<archiveId>');
    assert.equal(store.workspacePathOf('a-one'), join(workspaceRoot, 'a-one'));
    assert.equal(store.workspacePathOf('a-two'), join(workspaceRoot, 'a-two'));
    assert.equal(existsSync(xinyunPaths(store.runtimeDirOf('a-one')).manifestPath), true, '档案数据落在自己子目录');
    assert.equal(existsSync(xinyunPaths(store.runtimeDirOf('a-two')).manifestPath), true, '档案数据落在自己子目录');
    assert.notEqual(r1.sessionId, r2.sessionId, '各自仍绑定自己的唯一会话');
  } finally {
    t.cleanup();
  }
});
