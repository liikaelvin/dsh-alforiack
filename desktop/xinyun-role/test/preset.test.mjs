import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { defineXinyunRolePreset, registerXinyunRolePreset, isXinyunRolePreset, XINYUN_ROLE_PRESET_ID } from '../lib/preset.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');

function loadYamlParser() {
  const require = createRequire(import.meta.url);
  const candidates = [
    typeof process.env.XINYUN_JS_YAML_PATH === 'string' && process.env.XINYUN_JS_YAML_PATH.trim() !== ''
      ? process.env.XINYUN_JS_YAML_PATH.trim()
      : null,
    join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'js-yaml'),
    join(packageDir, 'node_modules', 'js-yaml'),
    resolve(packageDir, '..', '..', '..', 'node_modules', 'js-yaml'),
  ].filter((item) => item !== null);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const mod = require(candidate);
      if (typeof mod?.load === 'function') return mod;
    } catch { /* 尝试下一个候选 */ }
  }
  throw new Error(`未找到可用的 YAML 解析器（js-yaml）；候选：${candidates.join(', ')}`);
}

const tick = () => new Promise((resolveTick) => setImmediate(resolveTick));

test('preset 定义是纯函数且稳定：id/plugins 固定，默认不挂自己作为子插件', () => {
  const a = defineXinyunRolePreset();
  const b = defineXinyunRolePreset();
  assert.equal(a.id, 'xinyun-role');
  assert.deepEqual([...a.plugins], []);
  assert.equal(a.name, b.name);
  assert.equal(Object.isFrozen(a), true);
  assert.equal(Object.isFrozen(a.plugins), true);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(isXinyunRolePreset('xinyun-role'), true);
  assert.equal(isXinyunRolePreset({ id: 'xinyun-role' }), true);
  assert.equal(isXinyunRolePreset({ presetId: 'xinyun-role' }), true);
  assert.equal(isXinyunRolePreset('default'), false);

  const custom = defineXinyunRolePreset({ plugins: ['p1', 'p1', '', 'p2'] });
  assert.deepEqual([...custom.plugins], ['p1', 'p2']);
  assert.equal(custom.id, XINYUN_ROLE_PRESET_ID);
});

test('cordis.patch.yml 可解析且声明 @deepseek-ai/dsh-agent-preset(df id=xinyun-role, plugins=[])', () => {
  const yaml = loadYamlParser();
  const patchPath = join(packageDir, 'cordis.patch.yml');
  const parsed = yaml.load(readFileSync(patchPath, 'utf8'));
  assert.ok(Array.isArray(parsed), 'patch 顶层应为数组');
  const inserted = parsed.flatMap((entry) => (Array.isArray(entry?.insert) ? entry.insert : []));
  const pluginRow = inserted.find((row) => row?.id === 'alforiack');
  assert.ok(pluginRow, '缺少 alforiack 插件行');
  assert.equal(pluginRow.name, 'alforiack');
  assert.equal(pluginRow.config.presetId, 'xinyun-role');

  const presetRow = inserted.find((row) => row?.id === 'preset-alforiack');
  assert.ok(presetRow, '缺少 preset-alforiack 声明行');
  assert.equal(presetRow.name, '@deepseek-ai/dsh-agent-preset');
  assert.equal(presetRow.config.id, 'xinyun-role');
  assert.equal(typeof presetRow.config.name, 'string');
  assert.ok(presetRow.config.name.trim() !== '');
  assert.equal(typeof presetRow.config.description, 'string');
  assert.ok(presetRow.config.description.trim() !== '');
  assert.ok(Array.isArray(presetRow.config.plugins), 'preset plugins 必须是数组');
  assert.deepEqual(presetRow.config.plugins, [], 'preset 不得把自己作为子插件再挂一遍');
  assert.equal(
    presetRow.config.plugins.some((item) => item === 'alforiack' || item?.name === 'alforiack'),
    false,
  );
  // 与纯定义保持一致。
  const definition = defineXinyunRolePreset();
  assert.equal(presetRow.config.id, definition.id);
  assert.equal(presetRow.config.name, definition.name);
  assert.equal(presetRow.config.description, definition.description);
  assert.deepEqual(presetRow.config.plugins, [...definition.plugins]);
});

test('profile 对 alforiack 的配置覆盖只匹配插件行，不影响 preset 声明行', () => {
  const yaml = loadYamlParser();
  const parsed = yaml.load(readFileSync(join(packageDir, 'cordis.patch.yml'), 'utf8'));
  const rows = new Map();
  for (const entry of parsed) {
    for (const row of entry?.insert ?? []) rows.set(row.id, structuredClone(row));
  }
  // 模拟真实 profile 中已有的 override（与现场 cordis.patch.yml 同形状，不改真实 profile）。
  const profileOverrides = [
    ['alforiack', {
      name: 'alforiack',
      config: {
        archivesRoot: 'C:/example/archives',
        presetId: 'xinyun-role',
        engineVersion: 'xinyun-plugin/0.1.0',
      },
    }],
  ];
  const beforePreset = structuredClone(rows.get('preset-alforiack'));
  for (const [id, override] of profileOverrides) {
    assert.equal(rows.has(id), true, `override 目标行应存在：${id}`);
    rows.set(id, { id, ...structuredClone(override) });
  }
  assert.equal(rows.get('alforiack').config.archivesRoot, 'C:/example/archives');
  assert.deepEqual(rows.get('preset-alforiack'), beforePreset, 'preset 声明行不得被插件行覆盖影响');
  assert.equal(rows.get('preset-alforiack').config.id, 'xinyun-role');
});

test('register 只调用已核对的 ctx.agentPresets.register；裸 ctx 跳过且不抛', async () => {
  const bare = await registerXinyunRolePreset(undefined);
  assert.equal(bare.registered, false);
  assert.equal(bare.duplicate, false);
  assert.match(bare.reason, /agentPresets\.register/);
  assert.equal(await bare.dispose(), false);

  let received = null;
  const ctx = {
    get(name) { return name === 'agentPresets' ? this.agentPresets : undefined; },
    agentPresets: {
      async register(definition) {
        received = definition;
        return async () => {};
      },
    },
  };
  const ok = await registerXinyunRolePreset(ctx, { plugins: ['my-plugin'] });
  assert.equal(ok.registered, true);
  assert.equal(ok.duplicate, false);
  assert.equal(received.id, 'xinyun-role');
  assert.deepEqual([...received.plugins], ['my-plugin']);

  const bad = await registerXinyunRolePreset({
    get(name) {
      return name === 'agentPresets' ? { register() { throw new Error('boom'); } } : undefined;
    },
  });
  assert.equal(bad.registered, false);
  assert.match(bad.error, /boom/);
});

test('async register 返回 Promise<async disposer>：dispose 等待异步撤销且幂等', async () => {
  const registry = new Map();
  let registerCalls = 0;
  let unregisterCalls = 0;
  const ctx = {
    get(name) {
      if (name !== 'agentPresets') return undefined;
      return {
        async register(definition) {
          registerCalls += 1;
          await tick();
          if (registry.has(definition.id)) throw new Error(`Duplicate agent preset: ${definition.id}`);
          await tick();
          registry.set(definition.id, definition);
          return async () => {
            unregisterCalls += 1;
            await tick();
            registry.delete(definition.id);
          };
        },
      };
    },
  };
  const handle = await registerXinyunRolePreset(ctx);
  assert.equal(handle.registered, true);
  assert.equal(registerCalls, 1);
  assert.equal(unregisterCalls, 0);
  assert.ok(registry.has('xinyun-role'));

  const first = handle.dispose();
  const second = handle.dispose();
  assert.equal(await first, true);
  assert.equal(await second, false, '重复 dispose 幂等');
  assert.equal(unregisterCalls, 1, '异步 disposer 只调用一次');
  assert.equal(registry.has('xinyun-role'), false);
  assert.equal(await handle.dispose(), false);
});

test('ctx.effect 托管：卸载触发异步清理，不残留注册', async () => {
  const cleanups = [];
  let current = null;
  const ctx = {
    get(name) {
      if (name !== 'agentPresets') return undefined;
      return {
        async register(definition) {
          await tick();
          current = definition.id;
          return async () => {
            await tick();
            if (current === definition.id) current = null;
          };
        },
      };
    },
    effect(fn) {
      const cleanup = fn();
      const entry = { cleanup, disposed: false };
      cleanups.push(entry);
      return () => {
        if (entry.disposed) return;
        entry.disposed = true;
        cleanup();
      };
    },
  };
  const handle = await registerXinyunRolePreset(ctx);
  assert.equal(handle.registered, true);
  assert.equal(current, 'xinyun-role');
  assert.equal(cleanups.length, 1);
  // 主机卸载：仅触发 ctx.effect cleanup（异步清理需等待微任务）。
  cleanups[0].cleanup();
  await tick();
  await tick();
  assert.equal(current, null, 'effect 卸载后异步 disposer 已撤销注册');
  // 显式 dispose 仍幂等、不报错。
  await handle.dispose();
  await tick();
  assert.equal(current, null);
});

test('Duplicate 重复注册安全降级：不抛、不产生 unhandled rejection、不误删既有注册', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    const registry = new Map([['xinyun-role', { id: 'xinyun-role' }]]);
    let unregisterCalls = 0;
    const ctx = {
      get(name) {
        if (name !== 'agentPresets') return undefined;
        return {
          async register(definition) {
            await tick();
            if (registry.has(definition.id)) throw new Error(`Duplicate agent preset: ${definition.id}`);
            registry.set(definition.id, definition);
            return async () => { unregisterCalls += 1; registry.delete(definition.id); };
          },
        };
      },
    };
    const handle = await registerXinyunRolePreset(ctx);
    assert.equal(handle.registered, false);
    assert.equal(handle.duplicate, true);
    assert.match(handle.error, /Duplicate agent preset/);
    assert.match(handle.reason, /Duplicate|已由其他声明注册/);
    assert.equal(await handle.dispose(), false);
    assert.equal(unregisterCalls, 0, '不得移除既有注册');
    assert.equal(registry.has('xinyun-role'), true);
    await tick();
    assert.equal(unhandled.length, 0, '重复注册不得产生 unhandled rejection');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }
});

test('ctx.effect 在 register 在飞时卸载：resolve 后立即异步撤销，不残留也不误报已注册', async () => {
  let resolveRegister;
  const gate = new Promise((resolveGate) => { resolveRegister = resolveGate; });
  let disposerCalled = false;
  let cleanupFn = null;
  const ctx = {
    get(name) {
      if (name !== 'agentPresets') return undefined;
      return {
        register() {
          return gate.then(() => async () => {
            await tick();
            disposerCalled = true;
          });
        },
      };
    },
    effect(fn) {
      cleanupFn = fn();
      return () => cleanupFn();
    },
  };
  const handlePromise = registerXinyunRolePreset(ctx);
  await tick();
  cleanupFn(); // 宿主在 register 返回前卸载
  resolveRegister();
  const handle = await handlePromise;
  assert.equal(handle.registered, false, '在飞卸载不应报告已注册');
  assert.equal(handle.duplicate, false);
  await tick();
  assert.equal(disposerCalled, true, 'register resolve 后立即执行异步 disposer');
});
