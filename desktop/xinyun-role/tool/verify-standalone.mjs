#!/usr/bin/env node
/**
 * tool/verify-standalone.mjs —— 校验自包含打包产物可脱离源码 checkout 独立加载。
 *
 * 把打包 staging（默认 .build/standalone）当独立包 import，用最小假宿主跑：
 *   apply → 建档 → buildHumanArchiveInputs（加载 compiled init-preset/param-ranges/chain，
 *   经数据钩子读 vendored app/data/preset-axis.json 等）→ 六步封存 → buildSpeechPrompt
 *   （加载 prompt layers，读 address-frame.json / prompts）→ recallMemories（加载 token-index/
 *   garble/action，读 synonyms.json / word-class.json）。
 * 全都不读 source checkout 的 app/dist、app/data。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toolDir = dirname(fileURLToPath(import.meta.url));
const pluginDir = resolve(toolDir, '..');
const staging = resolve(pluginDir, '.build', 'standalone');
const pkgUrl = pathToFileURL(`${staging.replace(/\\/gu, '/')}/`).href;

function makeAxes(fill) {
  const ids = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
  return Object.fromEntries(ids.map((id, index) => [id, fill ?? (index % 2 === 0 ? 3 : -3)]));
}

function makeFakeHost() {
  const services = new Map();
  services.set('llm', { stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } }; }, listProviders: () => ['fake-provider'] });
  services.set('agentDefaultModel', { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) });
  services.set('agentPresets', { register: (d) => ({ ok: true, id: d.id }) });
  const core = {
    get(name) { return services.has(name) ? services.get(name) : null; },
    inject(_names, callback) { return typeof callback === 'function' ? callback(ctx) : undefined; },
    on() { return () => {}; },
    effect(fn) { const c = fn(); let active = true; return () => { if (active) { active = false; if (typeof c === 'function') c(); } }; },
  };
  const ctx = new Proxy(core, {
    get(target, prop) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop);
      if (Reflect.has(target, prop)) return Reflect.get(target, prop);
      if (prop === 'then') return undefined;
      throw new Error(`cannot get property "${prop}" without inject`);
    },
  });
  return { ctx };
}

const { apply } = await import(new URL('index.js', pkgUrl).href);
const { buildHumanArchiveInputs } = await import(new URL('lib/human-init.js', pkgUrl).href);
const { buildSpeechPrompt } = await import(new URL('lib/speech-prompt.js', pkgUrl).href);
const { recallMemories } = await import(new URL('lib/memory-recall.js', pkgUrl).href);

const root = mkdtempSync(join(tmpdir(), 'xinyun-standalone-'));
const archivesRoot = join(root, 'archives');
const dataDir = fileURLToPath(new URL('app/data/', pkgUrl));
let applied = null;
try {
  const host = makeFakeHost();
  applied = apply(host.ctx, { archivesRoot }); // 不显式传 dataDir，走包内默认
  assert.equal(applied.configured, true, 'standalone apply 未就绪');
  assert.ok(applied.store && applied.machine, 'standalone store/machine 缺失');

  const human = {
    name: '小云', sex: '女', age: 17,
    race: { mode: 'system', system: 'arknights', name: '菲林' },
    callTas: ['小云'], user: { name: '阿明', sex: '男', birthday: '2000-05-20', callYou: ['阿明'] },
    taIsWho: ['主人'], iAmWho: ['女仆'],
    world: { sync: false, mode: 'manual', nature: '山地', culture: '城市' },
    axes: makeAxes(), appearance: '银发金瞳', habit: '说话很轻', memory: '她记得雨天',
  };
  const inputs = await buildHumanArchiveInputs(human, { nowIso: () => '2026-12-15T00:00:00.000Z' });
  assert.equal(inputs.name, '小云');
  assert.match(inputs.blocks.identity, /名字：小云/u);

  const archive = applied.store.create({ name: '小云' });
  const id = archive.archiveId;
  await applied.machine.step(id, 'profile', inputs.profile);
  await applied.machine.step(id, 'render', inputs.render);
  await applied.machine.step(id, 'render/confirm', {});
  await applied.machine.step(id, 'archive', inputs.archive);
  await applied.machine.step(id, 'compile', {});
  const confirmed = await applied.machine.step(id, 'confirm', {});
  assert.equal(confirmed.state, 'SEALED', 'standalone 六步未封存');

  const runtimeDir = applied.store.runtimeDirOf(id);
  const prompt = await buildSpeechPrompt({ runtimeDir, dataDir, nowSeconds: Math.floor(Date.now() / 1000), firstRound: true });
  assert.match(prompt.stableSystem, /生理性别：女/u);
  assert.match(prompt.stableSystem, /种族：/u);

  const recall = recallMemories({ runtimeDir, dataDir, query: '雨天', now: Math.floor(Date.now() / 1000) });
  assert.ok(Array.isArray(recall.hits), 'recallMemories 未返回 hits');

  console.log(JSON.stringify({
    ok: true,
    pkgUrl,
    archiveId: id,
    promptChars: prompt.stableSystem.length,
    recallHits: recall.hits.length,
  }, null, 2));
} finally {
  applied?.dispose?.();
  rmSync(root, { recursive: true, force: true });
}
