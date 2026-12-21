#!/usr/bin/env node
/**
 * tool/host-smoke.mjs —— M1-C2 隔离宿主冒烟/集成测试
 *
 * 只构建一个最小假 DSH 宿主 ctx（按已核对接口：ctx.llm.stream /
 * ctx.agentDefaultModel.currentSelection / ctx.agentPresets.register，另带最小
 * ctx.get / ctx.inject），真实加载插件入口 apply 与 lib 模块，在临时目录内跑完整链路：
 *   空档案 → 六步初始化状态机 → SEALED → 预检 → 提示词 → 假模型流 → 台词校验
 *   → 原子提交（快照/轮档/聊天记录/账本）→ 重复消息幂等回放 → 第二档案/第二会话隔离
 *
 * 不安装插件到任何 profile，不改 DSH 配置，不读 cwd 猜路径，不调用 process.chdir，
 * 所有写盘只落在传入的临时根（或 mkdtemp 自建临时根）下的 archives/。
 *
 * 用法：
 *   node tool/host-smoke.mjs
 *   XINYUN_HOST_SMOKE_ROOT=<已存在的临时目录> node tool/host-smoke.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { apply, preflight, buildSpeechPrompt, assertNoChatLogInSystem, name as pluginName } from '../index.js';
import { hashCanonical, turnFilePath } from '../lib/archive-store.js';

const toolDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(toolDir, '..');
const productDir = resolve(packageDir, '..', '..');
const dataDir = resolve(productDir, 'app', 'data');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

/** 最小假 DSH 宿主：严格 Cordis 代理，只有 ctx.get 可取服务；直接读 ctx.llm 等抛同款错误。 */
export function makeFakeDshHost() {
  const llmCalls = [];
  const registeredPresets = [];
  const injectedScopes = [];
  const services = new Map();
  const replies = [
    ['我在这里', '陪着你'],
    ['我也', '在这里'],
    ['嗯我', '听着呢'],
  ];

  const llm = {
    stream(options) {
      const index = llmCalls.length;
      llmCalls.push({
        provider: options.provider,
        model: options.model,
        system: options.system,
        messages: options.messages,
        sessionId: options.sessionId,
        signal: options.signal,
      });
      const pieces = replies[index] ?? ['好'];
      return (async function* () {
        yield { type: 'reasoning-delta', text: '先想一想' };
        for (const text of pieces) {
          yield { type: 'text-delta', text };
        }
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
    listProviders: () => ['fake-provider'],
  };
  const agentDefaultModel = {
    currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }),
  };
  const agentPresets = {
    register(definition) {
      registeredPresets.push(definition);
      return { ok: true, id: definition.id };
    },
  };
  services.set('llm', llm);
  services.set('agentDefaultModel', agentDefaultModel);
  services.set('agentPresets', agentPresets);

  const core = {
    get(name) {
      return services.has(name) ? services.get(name) : null;
    },
    inject(names, callback) {
      injectedScopes.push([...names]);
      return typeof callback === 'function' ? callback(ctx) : undefined;
    },
    on() {
      return () => {};
    },
    effect(execute) {
      const cleanup = execute();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (typeof cleanup === 'function') cleanup();
      };
    },
  };
  const ctx = new Proxy(core, {
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
      if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver);
      if (prop === 'then') return undefined;
      throw new Error(`cannot get property "${prop}" without inject`);
    },
  });

  return { ctx, llmCalls, registeredPresets, injectedScopes };
}

function makeArchiveInput({
  name = '小云',
  selfClaim = '我',
  birthday = '2006-03-04',
  sex = '女',
  race = '人类',
  trait = '温柔而坚定',
} = {}) {
  const deadArchive = {
    schema: 'dead-archive/v1',
    persona: `名字：${name}\n自称：${selfClaim}\n她的生日：${birthday}`,
    fields: {
      name,
      self_claim: selfClaim,
      birthday,
      user_name: '',
      user_gender: '',
      user_birth_month: '',
    },
  };
  return {
    archive: {
      blocks: {
        trait,
        identity: `名字：${name}\n生理性别：${sex}`,
        notice_whitelist: ['日常起居', '情绪起伏', '关系变化'],
        address_terms: ['你', '我', '她'],
      },
    },
    draft: {
      classId: 'RLRLRLRL',
      preset: { version: 'smoke/v1', values: { a: 1 }, pending: [] },
      deadArchive,
      prose: `她${trait}`,
    },
    deadArchive,
    identity: { source: 'init/archive blocks.identity', fields: { sex, race } },
    personaBlocks: { blocks: { trait } },
    world: { nature: '内陆平原', civ: '乡镇', description: '', sync: true },
  };
}

/** 真实 InitMachine 从空档案六步跑到封存，返回档案句柄与关键路径。 */
async function sealArchive(machine, store, { id, name, input }) {
  const archive = store.create({ id, name });
  const runtimeDir = archive.runtimeDir;
  const workspacePath = archive.workspacePath;

  const smokeAxes = {
    S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80,
    P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20,
  };
  const profile = await machine.step(id, 'profile', {
    axes: smokeAxes,
    result: { classId: 'RLRLRLRL', axes: smokeAxes },
  });
  assert.equal(profile.state, 'PROFILED');

  const render = await machine.step(id, 'render', {
    freeText: '她喜欢下雨天',
    model: 'fake-model',
    promptVersion: 'smoke/v1',
    items: [
      { kind: 'memory', about: 'self', text: '你曾说过喜欢下雨天', why: 'smoke' },
      { kind: 'cognition', about: 'self', text: '你会在下雨时想起她', why: 'smoke' },
    ],
  });
  assert.equal(render.state, 'RENDERED');
  assert.equal(render.cached, false);

  const renderConfirm = await machine.step(id, 'render/confirm', {});
  assert.equal(renderConfirm.state, 'RENDER_CONFIRMED');
  assert.equal(renderConfirm.writtenIds.length, 2);

  const archived = await machine.step(id, 'archive', input);
  assert.equal(archived.state, 'ARCHIVED');

  const compiled = await machine.step(id, 'compile', {});
  assert.equal(compiled.state, 'COMPILED');
  assert.match(compiled.fingerprint, /^sha256:[0-9a-f]{64}$/);

  const confirm = await machine.step(id, 'confirm', {});
  assert.equal(confirm.state, 'SEALED');

  const manifest = store.readManifest(id, runtimeDir);
  assert.equal(manifest.state.sealed, true);
  const paths = {
    runtimeDir,
    manifestPath: join(runtimeDir, 'xinyun', 'archive-manifest.json'),
    snapshotPath: join(runtimeDir, 'snapshot.json'),
    deadArchivePath: join(runtimeDir, 'dead-archive.json'),
    chatLogPath: join(runtimeDir, 'chat-log.json'),
    turnCommitPath: join(runtimeDir, 'xinyun', 'turn-commit.json'),
  };
  for (const file of [paths.manifestPath, paths.snapshotPath, paths.deadArchivePath]) {
    assert.equal(existsSync(file), true, `封存后缺文件：${file}`);
  }
  assert.equal(readJson(paths.snapshotPath).turn, 0, '封存后首轮前 turn 应为 0');
  return { archive, runtimeDir, workspacePath, paths };
}

/** 隔离目录内验证包清单形状（静态核验，不激活 DSH Loader）。 */
function validatePackageManifest() {
  const manifestPath = join(packageDir, 'package.json');
  const pkg = readJson(manifestPath);
  assert.equal(pkg.name, 'alforiack');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  const patchPath = resolve(packageDir, pkg.dsh.bundle.patch);
  assert.ok(patchPath.startsWith(`${packageDir}${sep}`), 'patch 路径越出包目录');
  assert.equal(existsSync(patchPath), true, `patch 文件缺失：${patchPath}`);
  const patchText = readFileSync(patchPath, 'utf8');
  assert.match(patchText, /- insert:/);
  assert.match(patchText, /id: alforiack/);
  assert.match(patchText, /archivesRoot/);
  assert.match(patchText, /id: preset-alforiack/);
  assert.match(patchText, /@deepseek-ai\/dsh-agent-preset/);
  assert.match(patchText, /plugins: \[\]/);
  assert.equal(existsSync(resolve(packageDir, pkg.main)), true, 'main 入口缺失');
  for (const [key, target] of Object.entries(pkg.exports ?? {})) {
    const full = resolve(packageDir, target);
    assert.ok(full.startsWith(`${packageDir}${sep}`), `exports.${key} 越出包目录`);
    // 通配子路径（如 ./locale/*.json）不是单个文件，逐字 existsSync 会误判；只校验其前缀目录存在。
    if (String(target).includes('*')) {
      const base = full.slice(0, full.indexOf('*'));
      assert.equal(existsSync(base), true, `exports.${key} 通配前缀目录缺失：${target}`);
      continue;
    }
    assert.equal(existsSync(full), true, `exports.${key} 目标缺失：${target}`);
  }
  return {
    name: pkg.name,
    main: pkg.main,
    patch: pkg.dsh.bundle.patch,
    exportsChecked: Object.keys(pkg.exports ?? {}).length,
  };
}

/**
 * 执行完整隔离冒烟；成功返回摘要，任何断言失败直接抛出。
 * @param {{root?: string}} [options] root 由调用方给出时不删除根目录（由调用方清理）。
 */
export async function runHostSmoke(options = {}) {
  const providedRoot = typeof options.root === 'string' && options.root.trim() !== '';
  const tempRoot = providedRoot ? resolve(options.root.trim()) : mkdtempSync(join(tmpdir(), 'xinyun-host-smoke-'));
  if (providedRoot) mkdirSync(tempRoot, { recursive: true });
  const archivesRoot = join(tempRoot, 'archives');

  const manifestSummary = validatePackageManifest();
  const cwdBefore = process.cwd();
  const originalChdir = process.chdir;
  let chdirCalls = 0;
  process.chdir = (...args) => {
    chdirCalls += 1;
    return originalChdir.apply(process, args);
  };

  try {
    const host = makeFakeDshHost();
    // 隔离冒烟不触网：现实同步（world.sync=true 的档案由后台脉冲刷新）注入 fake fetch（城市级假定位/天气）。
    const fakeFetchText = async (url) => {
      const payload = String(url).includes('ip-api')
        ? { status: 'success', country: 'CN', regionName: '上海', city: '测试城', lat: 31.2, lon: 121.4, timezone: 'Asia/Shanghai' }
        : { current: { weather_code: 0, temperature_2m: 20 } };
      return { status: 200, text: async () => JSON.stringify(payload) };
    };
    const applied = apply(host.ctx, {
      archivesRoot,
      homedir: join(tempRoot, 'home'),
      presetName: '方寸心云 · 冒烟',
      weatherSync: { fetchText: fakeFetchText, timeoutMs: 100 },
    });
    assert.equal(applied.configured, true);
    assert.ok(applied.store);
    assert.ok(applied.machine);
    assert.ok(applied.runner);
    assert.ok(applied.llmPort);
    assert.ok(applied.loopBridge, 'M2-A：LoopBridge 已构造');
    assert.equal(applied.loopRegistered, true, 'M2-A：宿主有 ctx.on 时 LoopBridge 已注册监听');
    assert.equal(applied.preset.registered, false, 'preset 改为 cordis.patch.yml 声明式，apply 不再运行时注册');
    assert.equal(applied.preset.mode, 'declarative');
    assert.equal(applied.preset.definition.id, 'xinyun-role');
    assert.deepEqual([...applied.preset.definition.plugins], [], 'preset 不得把自己作为子插件再挂载');
    assert.equal(host.registeredPresets.length, 0, 'apply 不得调用 agentPresets.register');
    assert.equal(applied.llmPort.selection().provider, 'fake-provider');
    assert.equal(applied.llmPort.selection().model, 'fake-model');
    assert.equal(await applied.llmPort.modelAvailable({ model: 'fake-model' }), true);

    // ── 档案 A：空档案 → 封存 ───────────────────────────────────────────────
    const inputA = makeArchiveInput();
    const a = await sealArchive(applied.machine, applied.store, {
      id: 'smoke-a',
      name: '小云',
      input: inputA,
    });
    assert.ok(a.workspacePath.startsWith(`${resolve(archivesRoot)}${sep}`));

    // ── 真实预检 + 真实提示词生成（独立调用核对，再交给首轮编排） ────────────
    const turnA1 = {
      archiveId: 'smoke-a',
      sessionId: 'smoke-session-a',
      messageId: 'smoke-msg-1',
      userMessage: '你好呀',
      cwd: a.workspacePath,
      agentPreset: 'xinyun-role',
      model: 'fake-model',
    };
    const preflightResult = await preflight(turnA1, {
      store: applied.store,
      modelAvailable: applied.llmPort.modelAvailable,
    });
    assert.equal(preflightResult.ok, true);
    assert.deepEqual(preflightResult.errors, []);

    const directPrompt = await buildSpeechPrompt({
      runtimeDir: a.runtimeDir,
      dataDir,
      nowSeconds: Math.floor(Date.now() / 1000),
      firstRound: true,
    });
    assert.match(directPrompt.stableSystem, /生理性别：女/);
    assert.match(directPrompt.stableSystem, /种族：人类/);
    assert.equal(directPrompt.blocks.some((block) => block.id === 'action-log'), false);
    assert.doesNotThrow(() => assertNoChatLogInSystem(directPrompt, ['你好呀']));

    // ── 首轮编排：预检 → 提示词 → 假模型 speech → 台词校验 → 原子提交 ────────
    const receiptA1 = await applied.runner.run(turnA1);
    assert.equal(receiptA1.duplicate, false);
    assert.equal(receiptA1.turn, 1);
    assert.equal(receiptA1.snapshotTurn, 1);
    assert.equal(receiptA1.speech, '我在这里陪着你');
    assert.equal(receiptA1.stableHash, directPrompt.stableHash, '首轮编排与直接提示词生成的 stableHash 应一致');

    assert.equal(host.llmCalls.length, 1);
    const callA1 = host.llmCalls[0];
    assert.equal(callA1.provider, 'fake-provider');
    assert.equal(callA1.model, 'fake-model');
    assert.equal(callA1.messages[0].content[0].text, '你好呀');
    assert.match(callA1.system, /生理性别：女/);
    assert.match(callA1.system, /种族：人类/);
    assert.equal(callA1.system.includes('七件工具'), false, 'M-5：直连首轮不带 tools，提示词不得承诺七件工具');
    assert.equal(callA1.signal instanceof AbortSignal, true);

    const snapshotA1 = readJson(a.paths.snapshotPath);
    assert.equal(snapshotA1.turn, 1);
    const chatA1 = readJson(a.paths.chatLogPath);
    assert.equal(chatA1.lines.length, 2);
    assert.deepEqual(chatA1.lines.map((line) => line.who), ['user', 'her']);
    assert.equal(chatA1.lines[0].text, '你好呀');
    assert.equal(chatA1.lines[1].text, '我在这里陪着你');
    const turnFile1 = turnFilePath(a.runtimeDir, 1);
    assert.equal(existsSync(turnFile1), true);
    assert.equal(applied.store.readManifest('smoke-a', a.runtimeDir).state.snapshotTurn, 1);
    assert.equal(applied.runner.inspectCommit('smoke-a').committed.length, 1);
    assert.equal(applied.runner.inspectCommit('smoke-a').prepared.length, 0);
    const turn1Hash = hashCanonical(readJson(turnFile1));

    // ── 重复消息幂等回放：不二次调模型、不再落盘 ──────────────────────────────
    const replayA1 = await applied.runner.run(turnA1);
    assert.equal(replayA1.duplicate, true);
    assert.equal(replayA1.replayed, true);
    assert.equal(replayA1.txid, receiptA1.txid);
    assert.equal(host.llmCalls.length, 1, '重复消息不得二次调模型');
    assert.equal(readJson(a.paths.snapshotPath).turn, 1);
    assert.equal(readJson(a.paths.chatLogPath).lines.length, 2);
    assert.equal(hashCanonical(readJson(turnFile1)), turn1Hash);
    assert.equal(applied.runner.inspectCommit('smoke-a').committed.length, 1);

    await assert.rejects(
      () => applied.runner.run({ ...turnA1, userMessage: '换一句' }),
      (error) => error.code === 'MESSAGE_ID_CONFLICT' && error.stage === 'commit',
    );
    assert.equal(host.llmCalls.length, 1, 'messageId 冲突也不得进模型');

    // ── 第二档案 B：不同身份 + 不同会话，不串档 ──────────────────────────────
    const inputB = makeArchiveInput({
      name: '小雪',
      sex: '男',
      race: '精灵',
      birthday: '2007-05-06',
      trait: '冷静寡言',
    });
    const b = await sealArchive(applied.machine, applied.store, {
      id: 'smoke-b',
      name: '小雪',
      input: inputB,
    });
    const turnB1 = {
      archiveId: 'smoke-b',
      sessionId: 'smoke-session-b',
      messageId: 'smoke-msg-1', // 同 messageId 但不同档案/会话 ⇒ 独立账本键
      userMessage: '在吗',
      cwd: b.workspacePath,
      agentPreset: 'xinyun-role',
      model: 'fake-model',
    };
    const receiptB1 = await applied.runner.run(turnB1);
    assert.equal(receiptB1.duplicate, false);
    assert.equal(receiptB1.turn, 1);
    assert.equal(receiptB1.speech, '我也在这里');
    assert.equal(host.llmCalls.length, 2);
    const callB1 = host.llmCalls[1];
    assert.equal(callB1.sessionId, 'smoke-session-b');
    assert.equal(callB1.messages[0].content[0].text, '在吗');
    assert.match(callB1.system, /生理性别：男/);
    assert.match(callB1.system, /种族：精灵/);
    assert.equal(callB1.system.includes('生理性别：女'), false, '档案 B 不得混入档案 A 身份');
    assert.equal(callB1.system.includes('种族：人类'), false, '档案 B 不得混入档案 A 身份');
    assert.equal(readJson(a.paths.snapshotPath).turn, 1, '跑档案 B 不得改动档案 A 快照');
    assert.equal(readJson(a.paths.chatLogPath).lines.length, 2, '跑档案 B 不得改动档案 A 聊天记录');
    assert.equal(readJson(b.paths.snapshotPath).turn, 1);
    const chatB1 = readJson(b.paths.chatLogPath);
    assert.equal(chatB1.lines.length, 2);
    assert.equal(chatB1.lines[0].text, '在吗');
    assert.equal(chatB1.lines[1].text, '我也在这里');

    // ── 档案 A 第二会话：按独立 messageId 推进到第 2 轮，提示词不带聊天日志 ──
    const turnA2 = {
      ...turnA1,
      sessionId: 'smoke-session-a2',
      messageId: 'smoke-msg-2',
      userMessage: '第二句话',
    };
    const receiptA2 = await applied.runner.run(turnA2);
    assert.equal(receiptA2.duplicate, false);
    assert.equal(receiptA2.turn, 2);
    assert.equal(receiptA2.speech, '嗯我听着呢');
    assert.equal(host.llmCalls.length, 3);
    const callA2 = host.llmCalls[2];
    assert.equal(callA2.sessionId, 'smoke-session-a2');
    assert.equal(callA2.system.includes('你好呀'), false, '提示词不得混入聊天记录');
    assert.equal(callA2.system.includes('第二句话'), false, '提示词不得混入当前用户消息');
    assert.equal(callA2.system.includes('生理性别：男'), false, '档案 A 第二会话不得混入档案 B 身份');
    assert.equal(readJson(a.paths.snapshotPath).turn, 2);
    assert.equal(readJson(a.paths.chatLogPath).lines.length, 4);
    assert.equal(readJson(b.paths.snapshotPath).turn, 1, '档案 A 第二会话不得改动档案 B');

    const replayA2 = await applied.runner.run(turnA2);
    assert.equal(replayA2.duplicate, true);
    assert.equal(host.llmCalls.length, 3, '第二会话重复消息也不得二次调模型');
    assert.equal(readJson(a.paths.chatLogPath).lines.length, 4);

    // ── 确认没有 process.chdir、写盘仅在临时档案根内 ───────────────────────────
    assert.equal(chdirCalls, 0, '整个链路不得调用 process.chdir');
    assert.equal(process.cwd(), cwdBefore, '进程 cwd 不得变化');
    const filesWritten = listFiles(tempRoot);
    assert.ok(filesWritten.length > 0);
    for (const rel of filesWritten) {
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
      assert.equal(rel.endsWith('.tmp'), false, `残留 .tmp：${rel}`);
      assert.ok(
        rel === 'archives/index.json'
          || rel.startsWith('archives/smoke-a/')
          || rel.startsWith('archives/smoke-b/'),
        `意外文件：${rel}`,
      );
    }

    return {
      ok: true,
      plugin: pluginName,
      manifest: manifestSummary,
      preset: {
        registered: applied.preset.registered,
        mode: applied.preset.mode,
        id: applied.preset.definition.id,
        plugins: [...applied.preset.definition.plugins],
      },
      archives: ['smoke-a', 'smoke-b'],
      llmCalls: host.llmCalls.length,
      llmCallSummary: host.llmCalls.map((call, index) => ({
        index,
        provider: call.provider,
        model: call.model,
        sessionId: call.sessionId ?? null,
        userMessage: call.messages?.[0]?.content?.[0]?.text ?? null,
        systemChars: call.system.length,
      })),
      turns: {
        a: readJson(a.paths.snapshotPath).turn,
        b: readJson(b.paths.snapshotPath).turn,
      },
      filesWritten,
      chdirCalls,
      cwdUnchanged: process.cwd() === cwdBefore,
    };
  } finally {
    process.chdir = originalChdir;
    if (!providedRoot) rmSync(tempRoot, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] !== undefined
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const root = typeof process.env.XINYUN_HOST_SMOKE_ROOT === 'string' && process.env.XINYUN_HOST_SMOKE_ROOT.trim() !== ''
    ? process.env.XINYUN_HOST_SMOKE_ROOT.trim()
    : undefined;
  runHostSmoke({ ...(root === undefined ? {} : { root }) })
    .then((summary) => {
      process.stdout.write(`${JSON.stringify(summary)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
      process.exitCode = 1;
    });
}
