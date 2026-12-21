import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { ArchiveStore, xinyunPaths, makeManifest, ARCHIVE_MANIFEST_SCHEMA } from '../lib/archive-store.js';
import { InitMachine } from '../lib/init-machine.js';
import { FirstTurnRunner } from '../lib/first-turn.js';

/** 已编译核心数据目录，显式注入（不从 cwd 猜）。 */
export const dataDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'app', 'data');

/** 与 classId 'RLRLRLRL' 极性一致的 15 轴测试夹具（S 轴符号对位；P1–P7 用于 personaAxes 口径）。 */
export const PROFILE_AXES = Object.freeze({
  S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80,
  P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20,
});

export function tempRoot(prefix = 'xinyun-role-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    archivesRoot: join(dir, 'archives'),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export function makeIo() {
  const state = { fail: null, writes: [], attempts: [] };
  const io = {
    existsSync,
    mkdirSync: (path, options) => mkdirSync(path, options),
    writeFileSync: (path, text) => {
      state.attempts.push(path);
      if (state.fail !== null && state.fail(path)) {
        const predicate = state.fail;
        state.fail = null;
        void predicate;
        throw new Error(`injected write failure: ${path}`);
      }
      writeFileSync(path, text, 'utf8');
      state.writes.push(path);
    },
    renameSync: (from, to) => renameSync(from, to),
    readFileSync: (path, encoding) => readFileSync(path, encoding),
    rmSync: (path, options) => rmSync(path, options),
    readdirSync: (path) => readdirSync(path),
  };
  return {
    io,
    state,
    failOnceEnding: (suffix) => { state.fail = (path) => path.endsWith(suffix); },
    clearFail: () => { state.fail = null; },
    writesEnding: (suffix) => state.writes.filter((path) => path.endsWith(suffix)).length,
  };
}

export function makeStore(archivesRoot, options = {}) {
  return new ArchiveStore({
    archivesRoot,
    engineVersion: 'xinyun-plugin/0.1.0-test',
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
    ...options,
  });
}

export function sampleArchiveInput(overrides = {}) {
  const deadArchive = {
    schema: 'dead-archive/v1',
    persona: '名字：小云\n自称：我\n她的生日：2006-03-04',
    fields: {
      name: '小云',
      self_claim: '我',
      birthday: '2006-03-04',
      user_name: '',
      user_gender: '',
      user_birth_month: '',
    },
  };
  const archive = {
    blocks: {
      trait: '温柔而坚定',
      identity: '名字：小云\n生理性别：女',
      notice_whitelist: ['日常起居', '情绪起伏', '关系变化'],
      address_terms: ['你', '我', '她'],
    },
  };
  const draft = {
    classId: 'RLRLRLRL',
    preset: { version: 'test/v1', values: { a: 1 }, pending: [] },
    deadArchive,
    prose: '她喜欢下雨天',
  };
  return {
    archive,
    draft,
    deadArchive,
    identity: { source: 'init/archive blocks.identity', fields: { sex: '女', race: '人类' } },
    personaBlocks: { blocks: { trait: '温柔而坚定' } },
    // 默认夹具走手动世界（sync:false）：既有测试不因现实同步触发网络；现实同步测试显式设 sync:true 并注入 fake fetch。
    world: { nature: '内陆平原', civ: '乡镇', description: '', sync: false },
    ...overrides,
  };
}

export function makeMachine(store, options = {}) {
  const counter = { calls: 0 };
  const renderPort = (input) => {
    counter.calls += 1;
    const text = input.freeText;
    return [
      { kind: 'memory', about: 'self', text: `她记得${text}`, why: 'freeText' },
      { kind: 'cognition', about: 'self', text: '她喜欢雨天', why: 'freeText' },
    ];
  };
  const machine = new InitMachine({
    store,
    clock: () => 1790000000,
    renderPort,
    ...options,
  });
  return { machine, counter };
}

export async function runThrough(machine, archiveId, stopAfter = 'compile', archiveInput = sampleArchiveInput()) {
  await machine.step(archiveId, 'profile', { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } });
  if (stopAfter === 'profile') return;
  await machine.step(archiveId, 'render', { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' });
  if (stopAfter === 'render') return;
  await machine.step(archiveId, 'render/confirm', {});
  if (stopAfter === 'renderConfirm') return;
  await machine.step(archiveId, 'archive', archiveInput);
  if (stopAfter === 'archive') return;
  await machine.step(archiveId, 'compile', {});
  if (stopAfter === 'compile') return;
  await machine.step(archiveId, 'confirm', { atEpochSeconds: 1790000100 });
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** 首轮 runner + 可观测的 speech 调用计数（默认台词合法、无数字/括号）。 */
export function makeRunner(store, options = {}) {
  const calls = { speech: 0, last: null };
  const speech = options.speech ?? (async (args) => {
    calls.speech += 1;
    calls.last = args;
    return '我在这里陪着你';
  });
  const runner = new FirstTurnRunner({
    store,
    dataDir,
    speech,
    maxReplyChars: 150,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
    ...options,
  });
  return { runner, calls };
}

/** 首轮输入：cwd 默认是档案 workspace，preset 正确，模型给定。 */
export function firstTurnInput(archive, overrides = {}) {
  return {
    archiveId: archive.archiveId,
    sessionId: 'sess-1',
    messageId: 'msg-1',
    userMessage: '你好呀',
    cwd: archive.workspacePath,
    agentPreset: 'xinyun-role',
    model: 'fake-model',
    ...overrides,
  };
}

export function writeManifestFixture(archivesRoot, archiveId, overrides = {}) {
  const workspacePath = join(archivesRoot, archiveId);
  const runtimeDir = join(workspacePath, 'app', 'runtime');
  const paths = xinyunPaths(runtimeDir);
  mkdirSync(paths.metaDir, { recursive: true });
  const manifest = makeManifest({
    archiveId,
    workspacePath,
    createdAt: '2026-12-08T00:00:00.000Z',
    engineVersion: 'xinyun-plugin/0.1.0',
    presetId: 'xinyun-role',
    ...overrides,
  });
  writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { manifest, paths, runtimeDir, workspacePath, manifestSchema: ARCHIVE_MANIFEST_SCHEMA };
}
