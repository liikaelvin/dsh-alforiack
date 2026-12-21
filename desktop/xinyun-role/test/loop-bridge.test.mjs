/**
 * test/loop-bridge.test.mjs —— M2-A 假 DSH loop 宿主测试
 *
 * 假宿主模拟 DSH 核对接缝：
 *  agent/created（serial）→ systemPrompt.section/context 装配 → agent/pre-step waterfall
 *  → session/event(user/message, assistant/message, turn/end) → session.deriveMessages() 多轮历史。
 * 模型输出由假 DSH loop 产出（不是插件调 ctx.llm）；验证：
 *  1) 两轮对话第二轮模型输入由 DSH 历史携带，system/context 不重复塞聊天日志；
 *  2) 严格 1:1 会话↔档案绑定（同 session 幂等、冲突拒绝且不改状态、同 session 不能绑第二档案）；
 *  3) 幂等重放不推进 turn；
 *  4) 提交失败可恢复；
 *  5) 不写档案目录外文件、无 process.chdir、不碰全局配置。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { apply, LoopBridge, createLoopBridge, bindSession, readBinding, turnMemoryIdOf } from '../index.js';
import { tempRoot, dataDir, runThrough, makeIo, makeStore, makeMachine } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';
import { idleOutboxPath, IDLE_OUTBOX_SCHEMA, IDLE_OUTBOX_VERSION } from '../lib/idle-wake-wire.js';
import { buildIdleOutboxMaterial } from '../lib/idle-outbox-material.js';
import { APPRAISAL_DELTA_SYSTEM, APPRAISAL_DELTA_OUTPUT_RULE } from '../../../app/dist/core/appraisal-delta.js';
import { SLEEP_PROMPT_FALLBACK_SOURCE_KIND } from '../lib/loop-bridge.js';
import { SLEEP_PROMPT_FALLBACK_CONTEXT } from '../lib/sleep-reply-gate.js';
import { requestSleep, sleepWakePath } from '../lib/sleep-wake.js';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

function messageText(message) {
  if (!message || !Array.isArray(message.content)) return '';
  return message.content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
}

function historyText(messages) {
  return (messages ?? []).map(messageText).join('\n');
}

function realUserText(messages) {
  return (messages ?? [])
    .filter((message) => message?.role === 'user' && (message?.source?.kind === 'user' || message?.source?.kind === undefined || message?.source?.kind === null))
    .map(messageText)
    .join('\n');
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

/** 最小假 DSH loop 宿主：实现 agent/created、agent/pre-step、systemPrompt、session/event 与 deriveMessages。 */
function makeFakeDshLoopHost(options = {}) {
  const listeners = new Map();
  const services = new Map();
  const replies = Array.isArray(options.replies) && options.replies.length > 0 ? [...options.replies] : ['我记住了'];
  const modelCalls = [];
  const appraisalCalls = [];
  const registeredPresets = [];
  let replyIndex = 0;
  let directLlmCalls = 0;
  const appraisalReply = options.appraisalReply;
  const defaultAppraisalReply = JSON.stringify({
    d_joy: 0, d_sadness: 0, d_disgust: 0, d_fear: 0, d_anger: 0, surprise: 0,
  });

  const plugins = {
    agentPresets: {
      register(definition) { registeredPresets.push(definition); return { ok: true, id: definition.id }; },
    },
    agentDefaultModel: {
      currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }),
    },
    llm: {
      // 正式 speech 走 DSH loop；评价六数（appraisal）走公开 ctx.llm.stream 一次性调用。
      stream(callOptions) {
        if (callOptions?.system === APPRAISAL_DELTA_SYSTEM) {
          appraisalCalls.push(callOptions);
          const index = appraisalCalls.length - 1;
          const userText = callOptions?.messages?.[0]?.content?.[0]?.text ?? '';
          let reply;
          if (typeof appraisalReply === 'function') reply = appraisalReply({ index, callOptions, userText });
          else if (typeof appraisalReply === 'string') reply = appraisalReply;
          else reply = defaultAppraisalReply;
          return (async function* stream() {
            if (reply instanceof Error) throw reply;
            if (reply && typeof reply === 'object' && reply.throw instanceof Error) throw reply.throw;
            const text = typeof reply === 'string' ? reply : defaultAppraisalReply;
            yield { type: 'text-delta', text };
            yield { type: 'finish', reason: { kind: 'completed' } };
          })();
        }
        // 非评价直连（例如 speech 绕开 loop）立即暴露。
        directLlmCalls += 1;
        throw new Error('M2-A loop 路径不应调用 ctx.llm.stream 直连');
      },
      listProviders: () => ['fake-provider'],
    },
    get(name) { return services.get(name) ?? null; },
    inject(names, callback) { return typeof callback === 'function' ? callback(ctx) : undefined; },
  };

  const ctx = {
    ...plugins,
    sessionProjections: {
      stateOf(session, key) {
        if (key === 'agentPreset') return session.header.agentPreset ?? null;
        return undefined;
      },
    },
    on(name, listener) {
      const list = listeners.get(name) ?? [];
      list.push(listener);
      listeners.set(name, list);
      return () => {
        const current = listeners.get(name) ?? [];
        const index = current.indexOf(listener);
        if (index >= 0) current.splice(index, 1);
      };
    },
  };
  services.set('agentPresets', plugins.agentPresets);
  services.set('agentDefaultModel', plugins.agentDefaultModel);
  services.set('llm', plugins.llm);
  if (options.attachments !== undefined && options.attachments !== null) services.set('attachments', options.attachments);

  function dispatchSessionEvent(session, event) {
    for (const listener of [...(listeners.get('session/event') ?? [])]) {
      try { listener(session, event); } catch { /* DSH 对 session/event 监听错误做包含，不中断 append */ }
    }
  }

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) {
      await listener(payload);
    }
  }

  class FakeSession {
    constructor(id, cwd, preset) {
      this.id = id;
      this.header = { id, cwd, agentPreset: preset };
      this.seq = 0;
      this.events = [];
      this.messageEvents = [];
      this.surface = { nodes: [] };
      this.systemText = null;
      this.runtimeContextText = null;
    }

    eventAt(seq) { return this.events[seq]; }

    append(type, data, opts = {}) {
      const event = {
        type, seq: this.seq++, data,
        ...(opts.surfaceOp === undefined ? {} : { surfaceOp: opts.surfaceOp }),
        ...(opts.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: opts.sourceEventSeqs }),
      };
      this.events.push(event);
      const isSurface = type === 'system/message' || type === 'user/message' || type === 'assistant/message';
      const op = opts.surfaceOp ?? (isSurface ? 'append' : undefined);
      if (isSurface) {
        this.messageEvents.push(event);
        if (op === 'append') this.surface.nodes.push(event.seq);
        else if (op && typeof op === 'object' && op.op === 'replace') {
          const start = this.surface.nodes.indexOf(op.startSeq);
          const end = this.surface.nodes.indexOf(op.endSeq);
          if (start >= 0 && end >= start) this.surface.nodes.splice(start, end - start + 1, event.seq);
        }
      }
      dispatchSessionEvent(this, event);
      return event;
    }

    /** DSH 语义：按表面节点派生模型历史（插件可用 surface replace 遮掉旧节点）。 */
    deriveMessages() {
      return this.surface.nodes.map((seq) => {
        const event = this.events[seq];
        return event.type === 'user/message' ? event.data : event.data.message;
      });
    }
  }

  async function createAgent({ sessionId, cwd, preset = 'xinyun-role', model = 'fake-model', missingSystemPromptContext = false }) {
    const session = new FakeSession(sessionId, cwd, preset);
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];

    const agentCtx = {
      systemPrompt: {
        section(definition) {
          if (sections.has(definition.name)) throw new Error(`duplicate section ${definition.name}`);
          sections.set(definition.name, definition);
          return () => { if (sections.get(definition.name) === definition) sections.delete(definition.name); };
        },
        ...(missingSystemPromptContext ? {} : {
          context(definition) {
            if (contexts.has(definition.name)) throw new Error(`duplicate context ${definition.name}`);
            contexts.set(definition.name, definition);
            return () => { if (contexts.get(definition.name) === definition) contexts.delete(definition.name); };
          },
        }),
      },
      on(name, listener) {
        if (name === 'agent/pre-step') {
          preSteps.push(listener);
          return () => {
            const index = preSteps.indexOf(listener);
            if (index >= 0) preSteps.splice(index, 1);
          };
        }
        return () => {};
      },
      effect(fn) {
        const dispose = fn();
        let cleaned = false;
        return () => {
          if (cleaned) return;
          cleaned = true;
          if (typeof dispose === 'function') dispose();
        };
      },
    };

    const agent = { id: sessionId, session, options: { provider: 'fake-provider', model, agentPreset: preset }, ctx: agentCtx };

    function assemblePrompt() {
      const sectionsOrdered = [...sections.values()]
        .sort((a, b) => (a.order - b.order) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((section) => ({
          name: section.name,
          text: typeof section.text === 'function' ? section.text({ agent, scope: agent }) : section.text,
        }));
      const contextsOrdered = [...contexts.values()]
        .sort((a, b) => (a.order - b.order) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((entry) => ({
          name: entry.name,
          text: typeof entry.text === 'function' ? entry.text({ agent, scope: agent }) : entry.text,
        }));
      const system = sectionsOrdered.map((item) => item.text).filter((text) => text.length > 0).join('\n\n');
      const contextBody = contextsOrdered.map((item) => item.text).filter((text) => text.length > 0).join('\n\n');
      const context = contextBody === ''
        ? ''
        : `Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\n${contextBody}`;
      return { system, context };
    }

    async function runTurn(userText, { messageId, content } = {}) {
      const turn = session.events.filter((event) => event.type === 'turn/start').length + 1;
      session.append('turn/start', { turn });
      const userMessage = {
        id: messageId ?? `user-${turn}`,
        role: 'user',
        content: Array.isArray(content) ? content : [{ type: 'text', text: userText }],
        source: { kind: 'user' },
      };
      const payload = { agent, messages: [userMessage], turn, step: 1, signal: new AbortController().signal };
      let index = 0;
      const next = async () => {
        if (index >= preSteps.length) return { kind: 'enter', messages: [userMessage] };
        const listener = preSteps[index++];
        return listener(payload, next);
      };
      const decision = await next();
      if (decision.kind === 'reject') throw new Error('pre-step rejected');
      // pre-step 可能在进入模型前刷新 systemPrompt.context（如空闲主动消息只读材料）；在这里装配更贴近宿主。
      const { system, context } = assemblePrompt();
      const contextChanged = context !== '' && context !== session.runtimeContextText;
      if (contextChanged) {
        const contextMessage = {
          id: `ctx-${turn}`,
          role: 'user',
          content: [{ type: 'text', text: context }],
          source: { kind: 'runtime-context' },
        };
        decision.messages = [...decision.messages, contextMessage];
      }

      if (system !== session.systemText) {
        session.append('system/message', {
          turn,
          step: 1,
          message: { id: `sys-${turn}`, role: 'system', content: system === '' ? [] : [{ type: 'text', text: system }], source: { kind: 'system-prompt' } },
        });
        session.systemText = system;
      }
      for (const message of decision.messages) {
        session.append('user/message', message);
      }
      if (contextChanged) session.runtimeContextText = context;

      // 假 DSH loop 模型：输入是 Session 自身 deriveMessages() 的结果。
      const messages = structuredClone(session.deriveMessages());
      const reply = replies[replyIndex++ % replies.length];
      modelCalls.push({ turn, system, context, messages, reply });

      session.append('assistant/message', {
        turn,
        step: 1,
        message: {
          id: `assistant-${turn}`,
          role: 'assistant',
          content: [{ type: 'text', text: reply }],
          source: { kind: 'model', provider: 'fake-provider', model: 'fake-model' },
        },
        stream: [],
      });
      session.append('step/end', { turn, step: 1 });
      session.append('turn/end', { turn, reason: { kind: 'completed' } });
      return { turn, reply, messages };
    }

    await emitSerial('agent/created', { agent, source: 'startup' });
    return {
      agent,
      session,
      ctx: agentCtx,
      hooks: { sections, contexts, preSteps },
      runTurn,
    };
  }

  async function disposeAgent(created) {
    await emitSerial('agent/disposed', { agent: created.agent });
  }

  return { ctx, createAgent, disposeAgent, modelCalls, registeredPresets, dispatchSessionEvent, appraisalCalls, get directLlmCalls() { return directLlmCalls; } };
}

async function sealedInTemp(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

// ── 1) 两轮对话 + DSH 历史 + 无重复聊天日志 + 磁盘/全局纪律 ────────────────────

test('M2-A 两轮对话：正式 speech 走 DSH loop，第二轮不带 DSH 历史，折叠日志块进入 system/context', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀'] });
  const t = tempRoot('xinyun-loop-2turn-');
  const originalChdir = process.chdir;
  let chdirCalls = 0;
  const cwdBefore = process.cwd();
  process.chdir = (...args) => { chdirCalls += 1; return originalChdir.apply(process, args); };
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir, maxReplyChars: 150, nowIso: () => '2026-12-15T00:00:00.000Z' });
    assert.equal(applied.configured, true);
    assert.equal(applied.loopRegistered, true);
    assert.ok(applied.loopBridge instanceof LoopBridge);
    assert.ok(applied.runner, '直连 runner 仅保留首轮验证，仍可构造但不参与正式 loop 路径');

    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');

    const created = await host.createAgent({ sessionId: 'sess-loop-1', cwd: archive.workspacePath });
    assert.equal(created.hooks.sections.has('xinyun:stable'), true, '在 agent 作用域注册稳定层 section');
    assert.equal(created.hooks.contexts.has('xinyun:state'), true, '在 agent 作用域注册状态层 context');
    assert.equal(created.hooks.preSteps.length, 1, '注册 agent/pre-step');

    const paths = xinyunPaths(archive.runtimeDir);
    const bindingPath = paths.sessionBindingPath;
    assert.equal(bindingPath, join(archive.workspacePath, 'app', 'runtime', 'xinyun', 'session-binding.json'));
    assert.equal(existsSync(bindingPath), true, '绑定持久化在档案内 app/runtime/xinyun/session-binding.json');
    const binding1 = readJson(bindingPath);
    assert.equal(binding1.schema, 'xinyun-session-binding/v1');
    assert.equal(binding1.archiveId, archive.archiveId);
    assert.equal(binding1.activeSessionId, 'sess-loop-1');
    assert.deepEqual(binding1.boundSessionIds, ['sess-loop-1']);
    const bindingText1 = readFileSync(bindingPath, 'utf8');

    const inspect1 = applied.loopBridge.inspect('sess-loop-1');
    assert.equal(inspect1.bound, true);
    assert.equal(inspect1.materialsReady, true);
    assert.equal(inspect1.stableText.includes('七件工具'), false, '首轮材料沿用无工具版本文案');
    assert.equal(inspect1.stableText.includes('生理性别：女'), true);
    assert.equal(inspect1.contextText.includes('我叫小明'), false);

    // ── 第一轮：我叫小明 ───────────────────────────────────────────────────────
    const turn1 = await created.runTurn('我叫小明');
    await applied.loopBridge.flush('sess-loop-1');
    assert.equal(turn1.reply, '我记住了');
    assert.equal(host.modelCalls.length, 1);

    const snapshotPath = paths.snapshotPath;
    const chatLogPath = paths.chatLogPath;
    assert.equal(readJson(snapshotPath).turn, 1);
    assert.equal(readJson(chatLogPath).lines.length, 2);
    assert.deepEqual(readJson(chatLogPath).lines.map((line) => line.text), ['我叫小明', '我记住了']);
    const ledger1 = applied.loopBridge.committer.inspectCommit(archive.archiveId);
    assert.equal(ledger1.committed.length, 1);
    assert.equal(ledger1.prepared.length, 0);
    assert.equal(ledger1.committed[0].messageId, 'user-1', '幂等键使用 sessionId+messageId');
    assert.equal(ledger1.committed[0].sessionId, 'sess-loop-1');
    assert.equal(ledger1.committed[0].userSeq, 2, 'ledger 记录 user/message 的 seq');
    assert.equal(ledger1.committed[0].assistantSeq, 4, 'ledger 记录 assistant/message 的 seq');
    const inspectAfter1 = applied.loopBridge.inspect('sess-loop-1');
    assert.equal(inspectAfter1.committedTurns, 1);
    assert.equal(inspectAfter1.lastCommit.speech, '我记住了');

    // ── 第二轮：我叫什么 ───────────────────────────────────────────────────────
    const turn2 = await created.runTurn('我叫什么');
    await applied.loopBridge.flush('sess-loop-1');
    assert.equal(turn2.reply, '你叫小明呀');

    assert.equal(host.modelCalls.length, 2);
    const call1 = host.modelCalls[0];
    const call2 = host.modelCalls[1];
    const call1Text = historyText(call1.messages);
    const call2Text = historyText(call2.messages);

    assert.equal(call1Text.includes('我叫小明'), true);
    assert.equal(realUserText(call2.messages).includes('我叫小明'), false, '第二轮真实用户消息不带旧句');
    assert.equal(realUserText(call2.messages).includes('我叫什么'), true, '第二轮真实用户消息只有当前句');
    assert.equal(realUserText(call2.messages).includes('我记住了'), false, '第二轮真实用户消息不带旧回复');
    assert.equal(call2Text.includes('我叫什么'), true, '第二轮模型输入包含当前用户句');

    // 历史由插件折叠日志块进入 memory/action 材料，不由 DSH session 历史带。
    assert.equal(call1.system.includes('我叫小明'), false);
    assert.equal(call1.context.includes('我叫小明'), false);
    assert.equal(call2.system.includes('我叫小明') || call2.context.includes('我叫小明'), true, '折叠日志块包含第一轮 user');
    assert.equal(call2.system.includes('我记住了') || call2.context.includes('我记住了'), true, '折叠日志块包含第一轮 assistant');
    assert.equal(call2.context.includes('对话开始于'), true, '日志块按 memory.log 形式进入上下文');
    assert.equal(realUserText(call2.messages).includes('我叫小明'), false, '旧 DSH 历史不再携带第一轮 user');
    assert.equal(call1.system, call2.system, '稳定层两轮保持不变，不重复追加 system/message');
    assert.equal(call2.messages.filter((message) => message.role === 'system').length, 1, 'DSH 日志只有一个 system/message');
    assert.equal(call1.system.includes('七件工具'), false, '稳定层不承诺工具');
    assert.equal(call1.system.includes('生理性别：女'), true);
    assert.equal(host.directLlmCalls, 0, '正式 speech 不由插件直连 ctx.llm');

    assert.equal(readJson(snapshotPath).turn, 2);
    const chat2 = readJson(chatLogPath);
    assert.equal(chat2.lines.length, 4);
    assert.deepEqual(chat2.lines.map((line) => line.text), ['我叫小明', '我记住了', '我叫什么', '你叫小明呀']);
    const ledger2 = applied.loopBridge.committer.inspectCommit(archive.archiveId);
    assert.equal(ledger2.committed.length, 2);
    assert.equal(ledger2.prepared.length, 0);
    assert.equal(applied.loopBridge.inspect('sess-loop-1').committedTurns, 2);
    assert.equal(applied.loopBridge.inspect('sess-loop-1').lastCommit.speech, '你叫小明呀');
    assert.equal(applied.loopBridge.inspect('sess-loop-1').contextText.includes('我叫小明'), true, '折叠日志块包含上一轮 user');
    assert.equal(readFileSync(bindingPath, 'utf8'), bindingText1, '两轮对话不反复改写绑定文件');

    // ── 磁盘/cwd/全局纪律 ──────────────────────────────────────────────────────
    assert.equal(chdirCalls, 0, '整个链路不得调用 process.chdir');
    assert.equal(process.cwd(), cwdBefore, '进程 cwd 不得变化');
    const files = listFiles(t.dir);
    assert.ok(files.length > 0);
    for (const rel of files) {
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
      assert.ok(rel === 'archives/index.json' || rel.startsWith(`archives/${archive.archiveId}/`), `意外文件：${rel}`);
      assert.equal(rel.endsWith('.tmp'), false, `残留 .tmp：${rel}`);
    }
    assert.equal(files.includes(`archives/${archive.archiveId}/app/runtime/xinyun/session-binding.json`), true);

    // 新模块静态纪律：不碰全局配置/不 chdir（index.js 允许解析插件自己的 ~/.dsh/xinyun-role/settings.json）。
    for (const rel of ['index.js', 'lib/loop-bridge.js', 'lib/session-binding.js', 'lib/turn-committer.js']) {
      const source = readFileSync(join(packageDir, rel), 'utf8');
      assert.equal(/process\.chdir\s*\(/.test(source), false, `${rel} 不得调用 process.chdir`);
      if (rel !== 'index.js') {
        assert.equal(source.includes('homedir'), false, `${rel} 不得读取全局 home 配置`);
        assert.equal(source.includes('.dsh'), false, `${rel} 不得引用 .dsh 全局配置`);
      }
      assert.equal(source.includes('DSH_PROFILE'), false, `${rel} 不得读取 DSH_PROFILE`);
      assert.equal(source.includes('profiles/desktop'), false, `${rel} 不得读取 DSH profile 目录`);
    }
  } finally {
    process.chdir = originalChdir;
    t.cleanup();
  }
});

// ── 2) 严格 1:1 绑定：识别、幂等、冲突拒绝不改状态、一 session 只绑一档 ────────

test('M2-A 1:1 绑定：非 xinyun-role 会话不接管；同 session 幂等；冲突拒绝且不改任何状态；session 不能绑第二档案', async () => {
  const host = makeFakeDshLoopHost();
  const t = tempRoot('xinyun-loop-bind-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const { machine } = makeMachine(applied.store);
    const archiveA = applied.store.create({ name: 'A' });
    await runThrough(machine, archiveA.archiveId, 'confirm');
    const archiveB = applied.store.create({ name: 'B' });
    await runThrough(machine, archiveB.archiveId, 'confirm');
    const pathsA = xinyunPaths(archiveA.runtimeDir);
    const pathsB = xinyunPaths(archiveB.runtimeDir);

    // 非 xinyun-role 会话（即使 cwd 在档案 workspace）不绑定、不注册提示词。
    const other = await host.createAgent({ sessionId: 'other-session', cwd: archiveA.workspacePath, preset: 'default' });
    assert.equal(existsSync(pathsA.sessionBindingPath), false, '非 xinyun-role 会话不得创建绑定文件');
    assert.equal(applied.loopBridge.inspect('other-session'), null);
    assert.equal(other.hooks.sections.size, 0);
    assert.equal(other.hooks.preSteps.length, 0);

    // 正常绑定。
    const agent1 = await host.createAgent({ sessionId: 'sess-1', cwd: archiveA.workspacePath });
    const bindingText = readFileSync(pathsA.sessionBindingPath, 'utf8');
    const binding = readJson(pathsA.sessionBindingPath);
    assert.equal(binding.activeSessionId, 'sess-1');
    assert.deepEqual(binding.boundSessionIds, ['sess-1']);

    // 同 session 重复绑定幂等：不写盘。
    const bindAgain = bindSession({ store: applied.store, archiveId: archiveA.archiveId, sessionId: 'sess-1', nowIso: () => '2026-12-16T00:00:00.000Z' });
    assert.equal(bindAgain.idempotent, true);
    assert.equal(bindAgain.changed, false);
    assert.equal(readFileSync(pathsA.sessionBindingPath, 'utf8'), bindingText, '幂等绑定不改绑定文件字节');
    const dupAgent = await host.createAgent({ sessionId: 'sess-1', cwd: archiveA.workspacePath });
    assert.equal(dupAgent.agent.id, 'sess-1');
    assert.equal(readFileSync(pathsA.sessionBindingPath, 'utf8'), bindingText);

    // 另一 session 抢同一档案：可见错误、不改任何状态、不注册 hooks。
    const snapshotBefore = readFileSync(pathsA.snapshotPath, 'utf8');
    await assert.rejects(
      () => host.createAgent({ sessionId: 'sess-2', cwd: archiveA.workspacePath }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT' && error.stage === 'archive',
    );
    assert.equal(readFileSync(pathsA.sessionBindingPath, 'utf8'), bindingText, '冲突不得改绑定文件');
    assert.equal(readFileSync(pathsA.snapshotPath, 'utf8'), snapshotBefore, '冲突不得改档案快照');
    assert.equal(existsSync(pathsA.chatLogPath), false, '冲突不得产生聊天记录');
    assert.equal(existsSync(pathsA.turnCommitPath), false, '冲突不得产生提交账本');
    assert.equal(applied.loopBridge.inspect('sess-2'), null);
    assert.equal(applied.loopBridge.inspect('sess-1').bound, true, '原绑定不受冲突影响');

    // RULECHANGE-2026-12-17：共享 workspace 后 cwd 只是兜底/诊断，sessionId→binding 才是主键。
    // 同一 session 即使 cwd 指向第二档案，仍按 binding 认回原档案（幂等），绝不串档、不写第二档案，
    // 并把 cwd 与 binding 不一致记为诊断。旧的「抛 SESSION_BINDING_CONFLICT」口径已作废。
    const cwdSwitched = await host.createAgent({ sessionId: 'sess-1', cwd: archiveB.workspacePath });
    assert.equal(cwdSwitched.agent.id, 'sess-1');
    assert.equal(readFileSync(pathsA.sessionBindingPath, 'utf8'), bindingText, 'cwd 改变后仍认原档案，绑定文件不变');
    assert.equal(existsSync(pathsB.sessionBindingPath), false, '活跃会话 cwd 指向第二档案不得写入其绑定');
    const mismatchDiag = applied.loopBridge.inspect('sess-1');
    assert.ok(
      (mismatchDiag?.gaps ?? []).some((gap) => typeof gap === 'string' && gap.includes('CWD_BINDING_MISMATCH')),
      'cwd 与绑定不一致应记为诊断',
    );

    // agent/disposed 释放 active（保留 boundSessionIds），但该 session 仍不能绑定第二档案。
    await host.disposeAgent(agent1);
    assert.equal(applied.loopBridge.inspect('sess-1'), null);
    const released = readJson(pathsA.sessionBindingPath);
    assert.equal(released.activeSessionId, null);
    assert.deepEqual(released.boundSessionIds, ['sess-1']);
    assert.equal(typeof released.releasedAt, 'string');

    // 新口径：sess-1 仍在 A 的 boundSessionIds 里，主键按 sessionId 认回 A（resume），
    // 即使 cwd 指向 B 也不改绑、不写 B；cwd 差异记为诊断。
    const releasedResume = await host.createAgent({ sessionId: 'sess-1', cwd: archiveB.workspacePath });
    assert.equal(releasedResume.agent.id, 'sess-1');
    assert.equal(readJson(pathsA.sessionBindingPath).activeSessionId, 'sess-1', '释放后同 session 仍认回原档案 A');
    assert.equal(existsSync(pathsB.sessionBindingPath), false, '第二档案不得被同一 session 写入绑定');

    // M3：释放后旧绑定历史仍在 ⇒ 额外新会话仍被拒绝（不能改绑/新建）。
    await assert.rejects(
      () => host.createAgent({ sessionId: 'sess-new-after-release', cwd: archiveA.workspacePath }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT' && error.stage === 'archive',
    );
    assert.deepEqual(readJson(pathsA.sessionBindingPath).boundSessionIds, ['sess-1']);

    // 释放后同一 session 重新绑定原档案（resume 语义）允许。
    const resumed = await host.createAgent({ sessionId: 'sess-1', cwd: archiveA.workspacePath });
    assert.equal(resumed.agent.id, 'sess-1');
    const rebound = readJson(pathsA.sessionBindingPath);
    assert.equal(rebound.activeSessionId, 'sess-1');
    assert.deepEqual(rebound.boundSessionIds, ['sess-1']);
    const readBack = readBinding(applied.store, archiveA.archiveId);
    assert.equal(readBack.activeSessionId, 'sess-1');
  } finally {
    t.cleanup();
  }
});

// ── 3) 幂等重放 ──────────────────────────────────────────────────────────────

test('M2-A 幂等重放：同一 user messageId 重放事件不推进 turn、不重复落盘；同 messageId 不同内容可见冲突', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了'] });
  const t = tempRoot('xinyun-loop-replay-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-replay', cwd: archive.workspacePath });

    await created.runTurn('我叫小明', { messageId: 'msg-fixed-1' });
    await applied.loopBridge.flush('sess-replay');
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshotText1 = readFileSync(paths.snapshotPath, 'utf8');
    const chatText1 = readFileSync(paths.chatLogPath, 'utf8');
    const ledgerText1 = readFileSync(paths.turnCommitPath, 'utf8');
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(readJson(paths.chatLogPath).lines.length, 2);

    // 重放同一轮的 user/message + assistant/message + turn/end 事件（相同 messageId/seq）。
    const turn1Events = created.session.events.filter((event) => (
      event.type === 'user/message' && event.data?.source?.kind === 'user'
    ) || event.type === 'assistant/message' || event.type === 'turn/end');
    for (const event of turn1Events) host.dispatchSessionEvent(created.session, event);
    await applied.loopBridge.flush('sess-replay');

    const state = applied.loopBridge.inspect('sess-replay');
    assert.equal(state.replayedCommits, 1, '重放命中已提交回执，不二次提交');
    assert.equal(state.committedTurns, 1, '重放不推进轮次');
    assert.equal(state.pendingCommit.status, 'committed');
    assert.equal(state.pendingCommit.receipt.duplicate, true);
    assert.equal(state.pendingCommit.receipt.replayed, true);
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(readJson(paths.chatLogPath).lines.length, 2);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotText1);
    assert.equal(readFileSync(paths.chatLogPath, 'utf8'), chatText1);
    assert.equal(readFileSync(paths.turnCommitPath, 'utf8'), ledgerText1, '幂等回放不改提交账本');
    assert.equal(host.modelCalls.length, 1, '重放不重新调模型');

    // 同 messageId 不同用户内容：可见 MESSAGE_ID_CONFLICT，不改盘。
    await assert.rejects(
      () => applied.loopBridge.committer.commitTurn({
        archiveId: archive.archiveId,
        sessionId: 'sess-replay',
        messageId: 'msg-fixed-1',
        userMessage: '换了内容',
        speech: '我记住了',
        maxReplyChars: 150,
      }),
      (error) => error.code === 'MESSAGE_ID_CONFLICT' && error.stage === 'commit',
    );
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotText1);
  } finally {
    t.cleanup();
  }
});

// ── 4) 提交失败可恢复 ────────────────────────────────────────────────────────

test('M2-A 提交失败可恢复：snapshot 写失败留下 prepared，下一轮 pre-step 自愈完成提交且不重复落盘', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀'] });
  const t = tempRoot('xinyun-loop-recover-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const base = makeIo();
    let snapshotTmpWrites = 0;
    const io = {
      ...base.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('snapshot.json.tmp')) {
          snapshotTmpWrites += 1;
          // 第 1 次是提示词前世界行刷新落盘；第 2 次是提交点 snapshot 原子写 ⇒ 让提交失败。
          if (snapshotTmpWrites === 2) throw new Error(`injected write failure: ${path}`);
        }
        return base.io.writeFileSync(path, text);
      },
    };
    const createdBridge = createLoopBridge({ ctx: host.ctx, store, dataDir, io, maxReplyChars: 150 });
    assert.equal(createdBridge.registered, true);
    const bridge = createdBridge.bridge;

    const created = await host.createAgent({ sessionId: 'sess-recover', cwd: archive.workspacePath });
    await created.runTurn('我叫小明');
    await bridge.flush('sess-recover');

    const failedState = bridge.inspect('sess-recover');
    assert.equal(failedState.pendingCommit.status, 'failed');
    assert.equal(failedState.pendingCommit.error.code, 'TURN_COMMIT_FAILED');
    assert.equal(failedState.lastCommitError.code, 'TURN_COMMIT_FAILED');
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(readJson(paths.snapshotPath).turn, 0, '失败时 snapshot 未推进');
    const ledgerFailed = bridge.committer.inspectCommit(archive.archiveId);
    assert.equal(ledgerFailed.prepared.length, 1, '留下 prepared 供恢复');
    assert.equal(ledgerFailed.committed.length, 0);

    // 下一轮 pre-step 先重试上一轮失败提交，然后正常进入本轮。
    await created.runTurn('我叫什么');
    await bridge.flush('sess-recover');
    assert.equal(bridge.inspect('sess-recover').committedTurns, 2);
    assert.equal(bridge.inspect('sess-recover').lastCommitError, null);
    assert.equal(readJson(paths.snapshotPath).turn, 2);
    const chat = readJson(paths.chatLogPath);
    assert.equal(chat.lines.length, 4, '恢复不重复追加聊天记录');
    assert.deepEqual(chat.lines.map((line) => line.text), ['我叫小明', '我记住了', '我叫什么', '你叫小明呀']);
    const ledger = bridge.committer.inspectCommit(archive.archiveId);
    assert.equal(ledger.committed.length, 2);
    assert.equal(ledger.prepared.length, 0);
    const files = listFiles(t.dir);
    for (const rel of files) {
      assert.equal(rel.endsWith('.tmp'), false, `恢复后不得残留 .tmp：${rel}`);
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
    }
    for (const written of base.state.writes) {
      const full = resolve(written);
      assert.ok(
        full === resolve(t.archivesRoot) || full.startsWith(`${resolve(t.archivesRoot)}${sep}`),
        `注入 io 记录的写盘必须都在 archivesRoot 内：${written}`,
      );
    }
  } finally {
    t.cleanup();
  }
});

// ── 5) pre-step 校验绑定/快照 ────────────────────────────────────────────────

test('M2-A pre-step 校验：绑定被篡改/快照缺失时可见失败且不进入模型、不写提交', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了'] });
  const t = tempRoot('xinyun-loop-precheck-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-pre', cwd: archive.workspacePath });
    const paths = xinyunPaths(archive.runtimeDir);

    // 篡改绑定（active 置空）→ pre-step 阻断。
    const binding = readJson(paths.sessionBindingPath);
    writeFileSync(paths.sessionBindingPath, `${JSON.stringify({ ...binding, activeSessionId: null }, null, 2)}\n`, 'utf8');
    await assert.rejects(
      () => created.runTurn('你好'),
      (error) => error.code === 'SESSION_BINDING_INVALID' && error.stage === 'preflight',
    );
    assert.equal(host.modelCalls.length, 0, '绑定失效不得进入模型');
    assert.equal(readJson(paths.snapshotPath).turn, 0);
    assert.equal(existsSync(paths.chatLogPath), false);
    assert.equal(existsSync(paths.turnCommitPath), false);

    // 恢复绑定、删除 snapshot → pre-step 阻断。
    writeFileSync(paths.sessionBindingPath, `${JSON.stringify(binding, null, 2)}\n`, 'utf8');
    await import('node:fs').then(({ rmSync }) => rmSync(paths.snapshotPath, { force: true }));
    await assert.rejects(
      () => created.runTurn('你好'),
      (error) => error.code === 'SNAPSHOT_INCOMPLETE' && error.stage === 'preflight',
    );
    assert.equal(host.modelCalls.length, 0, '快照缺失不得进入模型');
    assert.equal(existsSync(paths.turnCommitPath), false);
  } finally {
    t.cleanup();
  }
});

// ── 6) M2-B1 长期记忆：A 轮写入 → B 轮无历史召回注入；不重复注入 ─────────────

test('M2-B1 长期记忆：A轮写入记忆，B轮记忆常态静默（不自动注入、无A历史），1:1绑定不冲突', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀', '好'] });
  const t = tempRoot('xinyun-mem-loop-');
  try {
    const applied = apply(host.ctx, {
      archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150, nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);

    // A 轮：说出事实 → 提交后写入长期记忆。
    const agentA = await host.createAgent({ sessionId: 'sess-mem-a', cwd: archive.workspacePath });
    await agentA.runTurn('我叫小明');
    await applied.loopBridge.flush('sess-mem-a');
    const libA = readJson(paths.memoryPath);
    const turnEntriesA = libA.entries.filter((entry) => entry && entry.source === 'xinyun:turn');
    assert.equal(turnEntriesA.length, 1);
    assert.equal(turnEntriesA[0].text, '我叫小明');
    assert.equal(turnEntriesA[0].id, turnMemoryIdOf({ archiveId: archive.archiveId, sessionId: 'sess-mem-a', messageId: 'user-1' }));
    assert.equal(applied.loopBridge.inspect('sess-mem-a').memoryWrites, 1);
    assert.equal(libA.entries.filter((entry) => entry && entry.source === 'xinyun:speech').length, 1, '她的最终台词也写入长期记忆');
    assert.equal(libA.entries.find((entry) => entry && entry.source === 'xinyun:speech').text, '我记住了');
    assert.equal(applied.loopBridge.inspect('sess-mem-a').memoryInjections, 0, '无关首轮不注入记忆');

    // 释放 A 的绑定；M3 唯一会话：新会话被拒，原绑定会话恢复后无 A 轮对话历史（同一档案连续命）。
    await host.disposeAgent(agentA);
    await assert.rejects(
      () => host.createAgent({ sessionId: 'sess-mem-b', cwd: archive.workspacePath }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT' && error.stage === 'archive',
    );
    const agentB = await host.createAgent({ sessionId: 'sess-mem-a', cwd: archive.workspacePath });
    assert.equal(agentB.session.deriveMessages().length, 0, '恢复会话初始没有任何 A 轮对话历史');
    const turnB1 = await agentB.runTurn('我叫什么', { messageId: 'user-b-1' });
    await applied.loopBridge.flush('sess-mem-a');
    assert.equal(turnB1.reply, '你叫小明呀');
    assert.equal(host.modelCalls.length, 2);

    const callB1 = host.modelCalls[1];
    const b1Text = historyText(callB1.messages);
    assert.equal(realUserText(callB1.messages).includes('我叫小明'), false, 'B 轮真实用户消息不带 A 轮原文（历史走折叠日志）');
    assert.equal(realUserText(callB1.messages).includes('我叫什么'), true);
    assert.equal(callB1.system.includes('我叫小明') || callB1.context.includes('我叫小明'), true, '折叠日志块提供 A 轮历史');
    assert.equal(callB1.messages.some((message) => message?.source?.kind === 'xinyun:memory'), false, '不自动注入 xinyun:memory');
    const stateB1 = applied.loopBridge.inspect('sess-mem-a');
    assert.equal(stateB1.memoryRecalls, 0);
    assert.equal(stateB1.memoryInjections, 0);

    // B 轮第二句：仍不自动注入；旧对话不应靠记忆原料混进提示词。
    await agentB.runTurn('我叫什么');
    await applied.loopBridge.flush('sess-mem-a');
    const callB2 = host.modelCalls[2];
    assert.equal(realUserText(callB2.messages).includes('我叫小明'), false, '第二句真实用户消息不带 A 轮记忆');
    const stateB2 = applied.loopBridge.inspect('sess-mem-a');
    assert.equal(stateB2.memoryInjections, 0);
    assert.equal(agentB.session.events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'xinyun:memory').length, 0);

    const memoryBytes = readFileSync(paths.memoryPath, 'utf8');
    const bindingBytes = readFileSync(paths.sessionBindingPath, 'utf8');
    await assert.rejects(
      () => host.createAgent({ sessionId: 'sess-mem-c', cwd: archive.workspacePath }),
      (error) => error.code === 'SESSION_BINDING_CONFLICT' && error.stage === 'archive',
    );
    assert.equal(readFileSync(paths.memoryPath, 'utf8'), memoryBytes, '绑定冲突不得改记忆库');
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBytes, '绑定冲突不得改绑定');
    const binding = readJson(paths.sessionBindingPath);
    assert.equal(binding.activeSessionId, 'sess-mem-a');
    assert.deepEqual(binding.boundSessionIds, ['sess-mem-a']);
  } finally {
    t.cleanup();
  }
});

// ── 7) M2-B1 长期记忆：0 命中不注入、不编造 ─────────────────────────────────

test('M2-B1 长期记忆：没有的事 0 命中如实空、不注入任何材料消息', async () => {
  const host = makeFakeDshLoopHost({ replies: ['不知道呢'] });
  const t = tempRoot('xinyun-mem-nohit-');
  try {
    const applied = apply(host.ctx, {
      archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150, nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-mem-nohit', cwd: archive.workspacePath });
    await created.runTurn('你喜欢什么颜色');
    await applied.loopBridge.flush('sess-mem-nohit');

    assert.equal(host.modelCalls.length, 1);
    const call = host.modelCalls[0];
    assert.equal(call.messages.some((message) => message?.source?.kind === 'xinyun:memory'), false);
    assert.equal(call.messages.filter((message) => message?.role === 'user' && message?.source?.kind === 'user').length, 1, '仅当前用户消息（无额外用户材料消息注入）');
    const state = applied.loopBridge.inspect('sess-mem-nohit');
    assert.equal(state.memoryRecalls, 0, '记忆常态静默：不自动检索');
    assert.equal(state.memoryInjections, 0);
    assert.equal(state.lastMemoryRecall, null);
    assert.equal(created.session.events.some((event) => event.type === 'user/message' && event.data?.source?.kind === 'xinyun:memory'), false);
    // 本轮用户句仍按轮写入长期记忆（写入与命中互不编造）。
    const lib = readJson(paths.memoryPath);
    assert.equal(lib.entries.filter((entry) => entry?.source === 'xinyun:turn').map((entry) => entry.text).includes('你喜欢什么颜色'), true);
  } finally {
    t.cleanup();
  }
});

// ── 8) M2-B1 记忆写入幂等：重放不重复、损坏 memory.json 可见报错 ────────────

test('M2-B1 长期记忆：事件重放不重复写记忆条目；损坏 memory.json 不因自动注入阻断对话且不被覆盖', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了'] });
  const t = tempRoot('xinyun-mem-replay-');
  try {
    const applied = apply(host.ctx, {
      archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150, nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-mem-replay', cwd: archive.workspacePath });
    await created.runTurn('我叫小明', { messageId: 'msg-mem-1' });
    await applied.loopBridge.flush('sess-mem-replay');
    const memoryBytes1 = readFileSync(paths.memoryPath, 'utf8');
    assert.equal(readJson(paths.memoryPath).entries.filter((entry) => entry?.source === 'xinyun:turn').length, 1);

    const turnEvents = created.session.events.filter((event) => (
      event.type === 'user/message' && event.data?.source?.kind === 'user'
    ) || event.type === 'assistant/message' || event.type === 'turn/end');
    for (const event of turnEvents) host.dispatchSessionEvent(created.session, event);
    await applied.loopBridge.flush('sess-mem-replay');

    assert.equal(readFileSync(paths.memoryPath, 'utf8'), memoryBytes1, '重放不重复写记忆库（字节一致）');
    assert.equal(readJson(paths.memoryPath).entries.filter((entry) => entry?.source === 'xinyun:turn').length, 1);
    assert.equal(applied.loopBridge.inspect('sess-mem-replay').memoryDuplicates >= 1, true);
    assert.equal(host.modelCalls.length, 1);

    // 损坏 memory.json：pre-step 检索读取失败可见抛错，不进入模型、不改 snapshot/坏文件。
    writeFileSync(paths.memoryPath, '{broken memory', 'utf8');
    await created.runTurn('我叫什么');
    await applied.loopBridge.flush('sess-mem-replay');
    assert.equal(host.modelCalls.length, 2, '记忆损坏不再阻断模型调用（记忆不是请求材料）');
    assert.equal(readJson(paths.snapshotPath).turn, 2);
    assert.equal(readFileSync(paths.memoryPath, 'utf8'), '{broken memory', '不覆盖坏记忆文件');
  } finally {
    t.cleanup();
  }
});

// ── 10) H-1：preset 取不到(null) 不得绑定普通会话；已绑定会话可恢复 ──────────

test('M2 修复 H-1：preset===null 的未绑定普通会话只读跳过（不写盘/不占名额/不提交/不注入）；已绑定会话 preset 取不到仍可恢复', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀'] });
  const t = tempRoot('xinyun-loop-h1-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshotBytesBefore = readFileSync(paths.snapshotPath, 'utf8');
    const memoryBytesBefore = existsSync(paths.memoryPath) ? readFileSync(paths.memoryPath, 'utf8') : null;

    // 1) 未绑定普通会话（preset 取不到 → null，cwd 在档案目录）：只读跳过。
    const plain = await host.createAgent({ sessionId: 'plain-null-1', cwd: archive.workspacePath, preset: null });
    assert.equal(existsSync(paths.sessionBindingPath), false, 'preset=null 未绑定会话不得创建绑定文件');
    assert.equal(applied.loopBridge.inspect('plain-null-1'), null);
    assert.equal(plain.hooks.sections.size, 0, '不得注册稳定层');
    assert.equal(plain.hooks.contexts.size, 0, '不得注册状态层');
    assert.equal(plain.hooks.preSteps.length, 0, '不得注册 pre-step');
    plain.session.append('turn/start', { turn: 1 });
    plain.session.append('user/message', {
      id: 'plain-user-1', role: 'user', content: [{ type: 'text', text: '普通会话输入' }], source: { kind: 'user' },
    });
    plain.session.append('assistant/message', {
      turn: 1, step: 1,
      message: { id: 'plain-assistant-1', role: 'assistant', content: [{ type: 'text', text: '普通回复' }], source: { kind: 'model' } },
    });
    plain.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
    await applied.loopBridge.flush();
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytesBefore, '普通会话不得推进档案快照');
    assert.equal(existsSync(paths.chatLogPath), false, '普通会话不得写聊天记录');
    assert.equal(existsSync(paths.memoryPath) ? readFileSync(paths.memoryPath, 'utf8') : null, memoryBytesBefore, '普通会话不得写长期记忆');
    assert.equal(existsSync(paths.turnCommitPath), false, '普通会话不得写提交账本');

    // 2) 正式 xinyun-role 会话正常绑定并占用唯一名额。
    const bound = await host.createAgent({ sessionId: 'sess-h1', cwd: archive.workspacePath });
    assert.equal(applied.loopBridge.inspect('sess-h1').bound, true);
    const bindingAfterBind = readJson(paths.sessionBindingPath);
    assert.deepEqual(bindingAfterBind.boundSessionIds, ['sess-h1']);

    // 3) 另一个 preset=null 的新会话：只读跳过（不改绑定、不冲突、不写盘）。
    const plain2 = await host.createAgent({ sessionId: 'plain-null-2', cwd: archive.workspacePath, preset: null });
    assert.equal(applied.loopBridge.inspect('plain-null-2'), null);
    assert.equal(plain2.hooks.preSteps.length, 0);
    assert.deepEqual(readJson(paths.sessionBindingPath).boundSessionIds, ['sess-h1']);

    // 4) 释放 active 后，原绑定会话 preset 取不到（恢复场景）：允许恢复激活。
    await host.disposeAgent(bound);
    assert.equal(readJson(paths.sessionBindingPath).activeSessionId, null);
    const restored = await host.createAgent({ sessionId: 'sess-h1', cwd: archive.workspacePath, preset: null });
    assert.equal(applied.loopBridge.inspect('sess-h1').bound, true, '已绑定会话 preset=null 仍可恢复');
    assert.equal(restored.hooks.preSteps.length, 1);
    const restoredBinding = readJson(paths.sessionBindingPath);
    assert.equal(restoredBinding.activeSessionId, 'sess-h1');
    assert.deepEqual(restoredBinding.boundSessionIds, ['sess-h1']);
    // 恢复后的会话可正常完成一轮对话（说明完整接管）。
    await restored.runTurn('我叫小明');
    await applied.loopBridge.flush('sess-h1');
    assert.equal(applied.loopBridge.inspect('sess-h1').committedTurns, 1);
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(host.directLlmCalls, 0);
  } finally {
    t.cleanup();
  }
});

// ── 11) H-3：绑定前先校验；瞬态失败回滚不留下 boundSessionIds ──────────────────

test('M2 修复 H-3：snapshot/材料校验先于绑定；校验或 hooks 失败回滚不留绑定名额，真正首个会话可正常绑定', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了'] });
  const t = tempRoot('xinyun-loop-h3-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');

    // 场景 A：首个会话 agent/created 时 snapshot 暂时不可读 ⇒ 校验先失败，不写绑定。
    const { rmSync } = await import('node:fs');
    rmSync(paths.snapshotPath, { force: true });
    await assert.rejects(
      () => host.createAgent({ sessionId: 'sess-h3-fail-snapshot', cwd: archive.workspacePath }),
      (error) => error.code === 'SNAPSHOT_INCOMPLETE' && error.stage === 'preflight',
    );
    assert.equal(existsSync(paths.sessionBindingPath), false, 'snapshot 校验失败不得创建绑定文件');
    assert.equal(applied.loopBridge.inspect('sess-h3-fail-snapshot'), null);

    // 恢复 snapshot：真正的首个会话可正常绑定（未被失败会话占名额）。
    writeFileSync(paths.snapshotPath, snapshotBytes, 'utf8');
    const first = await host.createAgent({ sessionId: 'sess-h3-real', cwd: archive.workspacePath });
    const binding = readJson(paths.sessionBindingPath);
    assert.equal(binding.activeSessionId, 'sess-h3-real');
    assert.deepEqual(binding.boundSessionIds, ['sess-h3-real'], '失败会话不得留在 boundSessionIds');
    await host.disposeAgent(first);

    // 场景 B：绑定已写但 hooks 注册失败（宿主缺 systemPrompt.context）⇒ 回滚删除本次新建的绑定文件。
    const archiveB = applied.store.create({ name: '小雪' });
    await runThrough(machine, archiveB.archiveId, 'confirm');
    const pathsB = xinyunPaths(archiveB.runtimeDir);
    await assert.rejects(
      () => host.createAgent({
        sessionId: 'sess-h3-fail-hooks', cwd: archiveB.workspacePath, missingSystemPromptContext: true,
      }),
      (error) => error.code === 'LOOP_BRIDGE_UNAVAILABLE' && error.stage === 'preflight',
    );
    assert.equal(existsSync(pathsB.sessionBindingPath), false, 'hooks 失败回滚必须删除本次新建的绑定文件');
    assert.equal(applied.loopBridge.inspect('sess-h3-fail-hooks'), null);
    const firstB = await host.createAgent({ sessionId: 'sess-h3-real-b', cwd: archiveB.workspacePath });
    const bindingB = readJson(pathsB.sessionBindingPath);
    assert.equal(bindingB.activeSessionId, 'sess-h3-real-b');
    assert.deepEqual(bindingB.boundSessionIds, ['sess-h3-real-b']);
    await firstB.runTurn('你好呀');
    await applied.loopBridge.flush('sess-h3-real-b');
    assert.equal(readJson(pathsB.snapshotPath).turn, 1);
  } finally {
    t.cleanup();
  }
});

// ── 12) M-1 / M-4：completed 但末条 assistant 异常不静默；多 assistant 只留末条并给审计计数 ──

test('M2 修复 M-1：turn/end completed 但末条 assistant 带 tool-call / 空台词不静默，写可见诊断且不提交状态', async () => {
  const host = makeFakeDshLoopHost({ replies: ['正常回复'] });
  const t = tempRoot('xinyun-loop-m1-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-m1', cwd: archive.workspacePath });
    const snapshotBefore = readFileSync(paths.snapshotPath, 'utf8');
    const memoryBefore = existsSync(paths.memoryPath) ? readFileSync(paths.memoryPath, 'utf8') : null;

    const appendSkippedTurn = (turn, assistantContent) => {
      created.session.append('turn/start', { turn });
      created.session.append('user/message', {
        id: `u-${turn}`, role: 'user', content: [{ type: 'text', text: `用户输入${turn}` }], source: { kind: 'user' },
      });
      created.session.append('assistant/message', {
        turn, step: 1,
        message: { id: `a-${turn}`, role: 'assistant', content: assistantContent, source: { kind: 'model' } },
      });
      created.session.append('turn/end', { turn, reason: { kind: 'completed' } });
    };

    // 1) 末条 assistant 带 tool-call。
    appendSkippedTurn(1, [{ type: 'tool-call', id: 'call-1', name: 'search', input: {} }]);
    await applied.loopBridge.flush('sess-m1');
    let state = applied.loopBridge.inspect('sess-m1');
    assert.equal(state.skippedTurns, 1, '诊断计数 skippedTurns 可见');
    assert.equal(state.lastSkippedTurn.reason, 'assistant-tool-call');
    assert.equal(state.gaps.some((gap) => gap.includes('轮次未提交')), true, 'gaps 可见');
    assert.equal(state.lastCommitError.code, 'TURN_NOT_COMMITTED', 'lastCommitError 可见');
    assert.equal(state.pendingCommit, null, '不创建待提交轮');
    assert.equal(state.committedTurns, 0);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore, '不得推进快照');
    assert.equal(existsSync(paths.chatLogPath), false, '不得写聊天记录');
    assert.equal(existsSync(paths.memoryPath) ? readFileSync(paths.memoryPath, 'utf8') : null, memoryBefore, '不得写记忆');
    assert.equal(existsSync(paths.turnCommitPath), false, '不得写提交账本');

    // 2) 末条 assistant 空台词。
    appendSkippedTurn(2, [{ type: 'text', text: '   ' }]);
    await applied.loopBridge.flush('sess-m1');
    state = applied.loopBridge.inspect('sess-m1');
    assert.equal(state.skippedTurns, 2);
    assert.equal(state.lastSkippedTurn.reason, 'assistant-empty-speech');
    assert.equal(state.gaps.filter((gap) => gap.includes('轮次未提交')).length, 2);
    assert.equal(state.lastCommitError.code, 'TURN_NOT_COMMITTED');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore);
    assert.equal(existsSync(paths.chatLogPath), false);

    // 3) 之后正常一轮仍可提交（跳过轮不破坏状态）。
    await created.runTurn('正常输入', { messageId: 'msg-ok-1' });
    await applied.loopBridge.flush('sess-m1');
    state = applied.loopBridge.inspect('sess-m1');
    assert.equal(state.skippedTurns, 2, '历史跳过计数保留');
    assert.equal(state.committedTurns, 1);
    assert.equal(state.lastCommitError, null, '正常提交后 current lastCommitError 清零');
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(readJson(paths.chatLogPath).lines.map((line) => line.text).join('|'), '正常输入|正常回复');
  } finally {
    t.cleanup();
  }
});

test('M2 修复 M-4：一轮多条 assistant 文本只提交末条为 speech；lastAssistantTextCount 审计读数可见', async () => {
  const host = makeFakeDshLoopHost({ replies: ['正常回复'] });
  const t = tempRoot('xinyun-loop-m4-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-m4', cwd: archive.workspacePath });

    created.session.append('turn/start', { turn: 1 });
    created.session.append('user/message', {
      id: 'u-m4-1', role: 'user', content: [{ type: 'text', text: '你好' }], source: { kind: 'user' },
    });
    created.session.append('assistant/message', {
      turn: 1, step: 1,
      message: { id: 'a-m4-1', role: 'assistant', content: [{ type: 'text', text: '第一句' }], source: { kind: 'model' } },
    });
    created.session.append('assistant/message', {
      turn: 1, step: 2,
      message: { id: 'a-m4-2', role: 'assistant', content: [{ type: 'text', text: '最后一句' }], source: { kind: 'model' } },
    });
    created.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
    await applied.loopBridge.flush('sess-m4');

    const state = applied.loopBridge.inspect('sess-m4');
    assert.equal(state.committedTurns, 1);
    assert.equal(state.lastCommit.speech, '最后一句', '口径：多 assistant 文本只留末条作为本轮 speech');
    assert.equal(state.lastAssistantTextCount, 2, '审计读数：本轮 assistant 文本条数');
    assert.deepEqual(readJson(paths.chatLogPath).lines.map((line) => line.text), ['你好', '最后一句']);
  } finally {
    t.cleanup();
  }
});

// ── 9) M2-B1 记忆写入崩溃重试：提交已落、记忆写失败 → 下一轮 pre-step 恢复且不重复 ──

test('M2-B1 长期记忆：提交已落但 memory 写失败，下一轮 pre-step 恢复且记忆条目/轮次不重复', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀'] });
  const t = tempRoot('xinyun-mem-crash-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const base = makeIo();
    base.failOnceEnding('memory.json.tmp');
    const createdBridge = createLoopBridge({
      ctx: host.ctx, store, dataDir, io: base.io, maxReplyChars: 150, nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const bridge = createdBridge.bridge;
    const created = await host.createAgent({ sessionId: 'sess-mem-crash', cwd: archive.workspacePath });
    await created.runTurn('我叫小明');
    await bridge.flush('sess-mem-crash');
    const paths = xinyunPaths(archive.runtimeDir);

    const failedState = bridge.inspect('sess-mem-crash');
    assert.equal(failedState.pendingCommit.status, 'failed');
    assert.equal(failedState.pendingCommit.error.code, 'ARCHIVE_WRITE_FAILED');
    assert.equal(readJson(paths.snapshotPath).turn, 1, '轮次已提交（memory 写失败不影响已提交账本）');
    assert.equal(readJson(paths.memoryPath).entries.filter((entry) => entry?.source === 'xinyun:turn').length, 0);

    // 下一轮 pre-step 先重试恢复：commitTurn 回放不推进 turn，memory 写成功一次。
    await created.runTurn('我叫什么');
    await bridge.flush('sess-mem-crash');
    assert.equal(readJson(paths.snapshotPath).turn, 2);
    const lib = readJson(paths.memoryPath);
    const turnEntries = lib.entries.filter((entry) => entry?.source === 'xinyun:turn');
    assert.deepEqual(turnEntries.map((entry) => entry.text), ['我叫小明', '我叫什么']);
    assert.equal(readJson(paths.chatLogPath).lines.length, 4, '恢复不重复追加聊天记录');
    assert.equal(bridge.inspect('sess-mem-crash').lastCommitError, null);
    for (const rel of listFiles(t.dir)) {
      assert.equal(rel.endsWith('.tmp'), false, `恢复后不得残留 .tmp：${rel}`);
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
    }
  } finally {
    t.cleanup();
  }
});

// ── 12) appraisal：提交点恰好一次评价调用、pre-step 不调用、重放不二次调用、不污染 session ──

test('M3-S6 appraisal：提交点恰好一次 DSH LLM 评价调用；pre-step 不调用；重放不二次调用且不污染 session/聊天历史', async () => {
  const appraisalReply = JSON.stringify({
    d_joy: 0.6, d_sadness: 0, d_disgust: 0, d_fear: 0, d_anger: 0, surprise: 0.5,
  });
  const host = makeFakeDshLoopHost({ replies: ['我记住了'], appraisalReply });
  const t = tempRoot('xinyun-loop-appraisal-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-appraisal', cwd: archive.workspacePath });

    // pre-step 阶段不得调用评价模型。
    const preStepPayload = { agent: created.agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal };
    await created.hooks.preSteps[0](preStepPayload, async () => ({ kind: 'enter', messages: [] }));
    assert.equal(host.appraisalCalls.length, 0, 'pre-step 不得触发评价调用');

    await created.runTurn('你考了第一名');
    const sessionEventsAfterTurn = created.session.events.length;
    await applied.loopBridge.flush('sess-appraisal');

    assert.equal(host.appraisalCalls.length, 1, '每轮提交点只调用一次评价模型');
    assert.equal(created.session.events.length, sessionEventsAfterTurn, '评价调用不得向 DSH session 追加事件');
    const call = host.appraisalCalls[0];
    assert.equal(call.system, APPRAISAL_DELTA_SYSTEM);
    assert.equal(call.temperature, 0);
    assert.equal(call.messages[0].content[0].text, `你考了第一名\n\n${APPRAISAL_DELTA_OUTPUT_RULE}`);
    assert.equal(
      created.session.events.some((event) => JSON.stringify(event).includes('=== 输出 ===')),
      false,
      '评价提示词不得写入 session 事件',
    );

    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, 1);
    assert.equal(snapshot.stateAdvance.appraisal.status, 'applied');
    assert.equal(snapshot.stateAdvance.appraisal.source, 'dsh-llm');
    assert.equal(snapshot.stateAdvance.appraisal.delta.d_joy, 0.6);
    assert.equal(snapshot.stateAdvance.appraisal.instantSurprise, 0.5);
    assert.equal(snapshot.character.emotion.emo_surprise, 0.5);
    assert.equal(snapshot.character.emotion.emo_relief, 0);
    assert.equal(
      snapshot.character.emotion.emo_joy,
      snapshot.stateAdvance.appraisal.levels.emo_joy,
      '快照情绪推动值＝applyDelta 读数（轮末 clearInstant 不动 joy）',
    );
    const chat = readJson(paths.chatLogPath).lines;
    assert.deepEqual(chat.map((line) => line.text), ['你考了第一名', '我记住了'], '评价不写聊天记录');
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');

    // 重放同一轮事件：不二次调用评价模型、不改快照/聊天记录/账本。
    const turn1Events = created.session.events.filter((event) => (
      event.type === 'user/message' && event.data?.source?.kind === 'user'
    ) || event.type === 'assistant/message' || event.type === 'turn/end');
    for (const event of turn1Events) host.dispatchSessionEvent(created.session, event);
    await applied.loopBridge.flush('sess-appraisal');
    const state = applied.loopBridge.inspect('sess-appraisal');
    assert.equal(host.appraisalCalls.length, 1, '重放不得二次调用评价模型');
    assert.equal(state.replayedCommits, 1);
    assert.equal(state.committedTurns, 1);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '重放不改快照');
    assert.equal(readJson(paths.chatLogPath).lines.length, 2);
    assert.equal(created.session.events.length, sessionEventsAfterTurn, '重放不改 DSH session 事件');
    assert.equal(host.directLlmCalls, 0, '除评价外不得直连 ctx.llm（speech 走 DSH loop）');
  } finally {
    t.cleanup();
  }
});

test('M3-S6 appraisal 失败不阻断前台对话：模型失败 → 回合仍提交、聊天/历史正常、情绪只回落、gap 可见', async () => {
  const host = makeFakeDshLoopHost({
    replies: ['我记住了'],
    appraisalReply: () => new Error('评价模型炸了'),
  });
  const t = tempRoot('xinyun-loop-appraisal-fail-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-appraisal-fail', cwd: archive.workspacePath });

    await created.runTurn('你考了第一名');
    await applied.loopBridge.flush('sess-appraisal-fail');

    assert.equal(host.appraisalCalls.length, 1);
    const state = applied.loopBridge.inspect('sess-appraisal-fail');
    assert.equal(state.committedTurns, 1, '评价失败不阻断回合提交');
    assert.equal(state.lastCommitError, null);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, 1);
    assert.equal(snapshot.stateAdvance.appraisal.status, 'failed');
    assert.equal(snapshot.stateAdvance.appraisal.applied, false);
    assert.equal(snapshot.stateAdvance.emotion.applied, true, '情绪只做时间回落');
    assert.ok(snapshot.stateAdvance.gaps.some((gap) => gap.includes('评价模型炸了')));
    assert.ok(snapshot.gaps.some((gap) => gap.includes('评价模型炸了')), 'gap 在快照可见');
    assert.equal(readJson(paths.chatLogPath).lines.length, 2, '聊天历史照常写入');
    const derived = created.session.deriveMessages();
    assert.equal(derived.some((message) => messageText(message).includes('你考了第一名')), true, 'DSH 历史照常保留用户句');
    assert.equal(derived.some((message) => messageText(message).includes('我记住了')), true, 'DSH 历史照常保留回复');
  } finally {
    t.cleanup();
  }
});

// ── 13) 空闲主动消息：下一轮普通对话提示词只读材料（outbox → systemPrompt.context） ──

function writeOutboxFile(runtimeDir, entries) {
  writeFileSync(idleOutboxPath(runtimeDir), `${JSON.stringify({
    schema: IDLE_OUTBOX_SCHEMA,
    version: IDLE_OUTBOX_VERSION,
    entries,
  }, null, 2)}\n`, 'utf8');
}

test('空闲主动消息只读材料：晚于最近回合的 outbox 消息进入下一轮提示词上下文，脱敏/最多5条，不改 outbox/不伪造会话事件', async () => {
  const host = makeFakeDshLoopHost({ replies: ['第一轮回复', '第二轮回复'] });
  const t = tempRoot('xinyun-loop-idle-material-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-idle-mat', cwd: archive.workspacePath });

    await created.runTurn('第一轮用户句');
    await applied.loopBridge.flush('sess-idle-mat');
    const turnAt = readJson(join(paths.turnsDir, '0001.json')).at;
    const longText = `空闲长消息${'啊'.repeat(260)}`;
    const entries = [
      ...Array.from({ length: 5 }, (_, index) => ({
        kind: 'message', messages: [`空闲第${index + 1}条`], tool: null, at: turnAt + 100 + index, status: 'pending',
      })),
      {
        kind: 'message',
        messages: ['我去看了 C:\\Users\\me\\secret.txt，api_key=sk-abcdefghijk'],
        tool: 'secret_tool_xyz',
        at: turnAt + 106,
        status: 'pending',
      },
      { kind: 'message', messages: [longText], tool: null, at: turnAt + 107, status: 'pending' },
      { kind: 'message', messages: ['空闲第8条'], tool: null, at: turnAt + 108, status: 'read' },
    ];
    writeOutboxFile(archive.runtimeDir, entries);
    const outboxBefore = readFileSync(idleOutboxPath(archive.runtimeDir), 'utf8');

    await created.runTurn('第二轮用户句');
    await applied.loopBridge.flush('sess-idle-mat');

    assert.equal(host.modelCalls.length, 2);
    const call1 = host.modelCalls[0];
    const call2 = host.modelCalls[1];
    assert.equal(call1.context.includes('你先前空闲时主动对他说过的话'), false, '空闲前正常提示词不包含该只读块');
    assert.equal(call2.system, call1.system, '稳定层不因 outbox 材料变化');
    assert.match(call2.context, /你先前空闲时主动对他说过的话/);
    assert.match(call2.context, /空闲时/);
    assert.match(call2.context, /不是待办/);
    assert.match(call2.context, /不是新动作/);
    assert.match(call2.context, /不要重复宣告/);
    assert.match(call2.context, /用户可能正在回应/);

    // 最多 5 条：保留最近 5 条，较早的 1-3 条不注入。
    assert.equal(call2.context.includes('空闲第1条'), false);
    assert.equal(call2.context.includes('空闲第2条'), false);
    assert.equal(call2.context.includes('空闲第3条'), false);
    for (const text of ['空闲第4条', '空闲第5条', '空闲第8条']) {
      assert.equal(call2.context.includes(text), true, `应包含 ${text}`);
    }
    // 脱敏：路径/密钥不泄漏，逐条 ≤200 字符。
    assert.equal(call2.context.includes('C:\\Users\\me\\secret.txt'), false);
    assert.equal(call2.context.includes('sk-abcdefghijk'), false);
    assert.equal(call2.context.includes('（内部路径）'), true);
    assert.equal(call2.context.includes('（已隐去）'), true);
    assert.equal(call2.context.includes('secret_tool_xyz'), false, '不泄漏 outbox 工具名');
    assert.equal(call2.context.includes(archive.runtimeDir), false, '不泄漏档案运行目录路径');
    assert.equal(call2.context.includes(archive.archiveId), false, '不泄漏内部 archiveId');
    const longLine = call2.context.split('\n').find((line) => line.includes('空闲长消息'));
    assert.ok(longLine, '长消息应被截断后保留');
    assert.equal(longLine.startsWith('- '), true);
    assert.equal(Array.from(longLine.slice(2)).length <= 200, true, '单条 ≤200 字符');
    assert.equal(longLine.endsWith('…'), true);

    // 只读：outbox 字节不变；不伪造 user/assistant 会话事件（材料只进 systemPrompt.context，由宿主按既有
    // runtime-context 机制携带）。
    assert.equal(readFileSync(idleOutboxPath(archive.runtimeDir), 'utf8'), outboxBefore, '不得改写 outbox');
    const forged = created.session.events.filter((event) => {
      if (event.type === 'assistant/message') return JSON.stringify(event).includes('你先前空闲时主动对他说过的话');
      if (event.type === 'user/message') {
        const kind = event.data?.source?.kind;
        return (kind === 'user' || String(kind ?? '').includes('idle'))
          && JSON.stringify(event).includes('你先前空闲时主动对他说过的话');
      }
      return false;
    });
    assert.equal(forged.length, 0, '不得把空闲材料伪造为 user/assistant 会话事件');
    assert.equal(created.session.events.some((event) => String(event.data?.source?.kind ?? '').includes('idle')), false);
    assert.equal(created.session.events.filter((event) => event.type === 'user/message' && event.data?.source?.kind === 'user').length, 2);
    assert.equal(created.session.events.filter((event) => event.type === 'assistant/message').length, 2);

    const state = applied.loopBridge.inspect('sess-idle-mat');
    assert.equal(state.idleOutbox.status, 'ok');
    assert.equal(state.idleOutbox.count, 5);
    assert.equal(state.idleOutbox.total, 8);
    assert.equal(state.idleOutbox.conservative, false);
    assert.equal(state.idleOutbox.lastTurnAt, readJson(join(paths.turnsDir, '0002.json')).at, '取最新回合时刻（不假设两轮同一秒）');
    assert.equal(readJson(paths.snapshotPath).turn, 2);
  } finally {
    t.cleanup();
  }
});

test('空闲主动消息只读材料：旧消息（早于最近回合）不注入；无 outbox 正常提示词不变', async () => {
  const host = makeFakeDshLoopHost({ replies: ['回复一', '回复二'] });
  const t = tempRoot('xinyun-loop-idle-old-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');

    // 无 outbox：正常提示词不变（无该块），状态 missing。
    const agentA = await host.createAgent({ sessionId: 'sess-idle-none', cwd: archive.workspacePath });
    await agentA.runTurn('普通第一句');
    await applied.loopBridge.flush('sess-idle-none');
    const callNone = host.modelCalls[0];
    assert.equal(callNone.context.includes('你先前空闲时主动对他说过的话'), false);
    assert.equal(applied.loopBridge.inspect('sess-idle-none').idleOutbox.status, 'missing');
    await host.disposeAgent(agentA);

    // 旧消息：at 早于最近回合 at → 不注入。
    const archiveB = applied.store.create({ name: '小雪' });
    await runThrough(machine, archiveB.archiveId, 'confirm');
    const pathsB = xinyunPaths(archiveB.runtimeDir);
    const agentB = await host.createAgent({ sessionId: 'sess-idle-old', cwd: archiveB.workspacePath });
    await agentB.runTurn('第一句');
    await applied.loopBridge.flush('sess-idle-old');
    const turnAt = readJson(join(pathsB.turnsDir, '0001.json')).at;
    writeOutboxFile(archiveB.runtimeDir, [
      { kind: 'message', messages: ['旧的空闲消息不该再注入'], tool: null, at: turnAt - 50, status: 'pending' },
      { kind: 'ask-consent', messages: ['询问同意消息不注入'], tool: 'some.tool', at: turnAt + 100, status: 'pending' },
    ]);
    await agentB.runTurn('第二句');
    await applied.loopBridge.flush('sess-idle-old');
    const callOld = host.modelCalls[2];
    assert.equal(callOld.context.includes('你先前空闲时主动对他说过的话'), false);
    assert.equal(callOld.context.includes('旧的空闲消息不该再注入'), false);
    assert.equal(callOld.context.includes('询问同意消息不注入'), false, '仅 kind=message 才注入');
    assert.equal(applied.loopBridge.inspect('sess-idle-old').idleOutbox.status, 'ok');
    assert.equal(applied.loopBridge.inspect('sess-idle-old').idleOutbox.count, 0);
  } finally {
    t.cleanup();
  }
});

test('空闲主动消息只读材料：无回合时保守只注入 pending（不注入 read 旧消息）', async () => {
  const host = makeFakeDshLoopHost({ replies: ['第一轮回复'] });
  const t = tempRoot('xinyun-loop-idle-no-turn-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-idle-noturn', cwd: archive.workspacePath });
    writeOutboxFile(archive.runtimeDir, [
      { kind: 'message', messages: ['待消费的空闲消息'], tool: null, at: 1790000000, status: 'pending' },
      { kind: 'message', messages: ['已读的旧空闲消息'], tool: null, at: 1789999999, status: 'read' },
    ]);
    const direct = buildIdleOutboxMaterial({ runtimeDir: archive.runtimeDir });
    assert.equal(direct.status, 'ok');
    assert.equal(direct.conservative, true, '读不到最近回合时间走保守口径');
    assert.equal(direct.lastTurnAt, null);
    assert.equal(direct.count, 1);
    await created.runTurn('你好');
    await applied.loopBridge.flush('sess-idle-noturn');
    const call = host.modelCalls[0];
    assert.match(call.context, /待消费的空闲消息/);
    assert.equal(call.context.includes('已读的旧空闲消息'), false, '读不到最近回合时保守只取 pending');
    assert.equal(applied.loopBridge.inspect('sess-idle-noturn').idleOutbox.status, 'ok');
  } finally {
    t.cleanup();
  }
});

test('空闲主动消息只读材料：坏 outbox 不拖垮普通回合（不注入、gap 可见、坏文件不覆盖、无路径泄漏）', async () => {
  const host = makeFakeDshLoopHost({ replies: ['第一轮回复', '第二轮回复'] });
  const t = tempRoot('xinyun-loop-idle-bad-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-idle-bad', cwd: archive.workspacePath });
    await created.runTurn('第一轮');
    await applied.loopBridge.flush('sess-idle-bad');

    writeFileSync(idleOutboxPath(archive.runtimeDir), '{broken outbox json', 'utf8');
    await created.runTurn('第二轮');
    await applied.loopBridge.flush('sess-idle-bad');

    assert.equal(host.modelCalls.length, 2, '坏 outbox 不阻断进入模型');
    const call2 = host.modelCalls[1];
    assert.equal(call2.context.includes('你先前空闲时主动对他说过的话'), false, '坏 outbox 不注入');
    assert.equal(readFileSync(idleOutboxPath(archive.runtimeDir), 'utf8'), '{broken outbox json', '坏文件不覆盖');
    const state = applied.loopBridge.inspect('sess-idle-bad');
    assert.equal(state.idleOutbox.status, 'corrupt');
    assert.equal(state.committedTurns, 2, '普通回合仍正常提交');
    assert.equal(readJson(paths.snapshotPath).turn, 2);
    assert.equal(readJson(paths.chatLogPath).lines.length, 4);
    const gap = state.gaps.find((item) => typeof item === 'string' && item.includes('空闲主动消息 outbox'));
    assert.ok(gap, '坏 outbox 的 gap 可见');
    assert.equal(gap.includes(archive.runtimeDir), false, 'gap 不含绝对路径');
    assert.equal(gap.includes('\\'), false, 'gap 不含路径分隔符形态');
  } finally {
    t.cleanup();
  }
});

// ── P3b：agent/pre-step 睡眠态提示词兜底（不是 no-model，不 reject、不丢用户消息） ──

function localHourOf(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return d.getHours() + (d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60) / 60;
}

/** desiredSubject → 明示构造 circadian 统计状态（center 按当刻本地小时反解，strength=1、样本够阈值）。 */
function circadianForSubject(subject, now = 1600) {
  const propensity = (subject - 0.2) / 0.9;
  const cosValue = Math.min(1, Math.max(-1, 2 * propensity - 1));
  const diffHours = (Math.acos(cosValue) / (2 * Math.PI)) * 24;
  const center = (((localHourOf(now) + diffHours) % 24) + 24) % 24;
  return { sleepCenterHour: center, strength: 1, sampleCount: 6 };
}

/** 写测试用 chat-log（仅独立观测）与睡眠状态；subject 由 state.circadian 控制（P2j）。 */
function writeSleepGateFixtures(runtimeDir, { subject = 1.1, state = {} } = {}) {
  const maxCount = 9;
  const ratio = Math.max(0, Math.min(1, 1 - (subject - 0.2) / 0.9));
  const currentCount = Math.round(ratio * maxCount);
  const lines = [];
  for (let i = 0; i < maxCount; i += 1) lines.push({ at: 3600 + i, who: 'user', text: '在' });
  for (let i = 0; i < currentCount; i += 1) lines.push({ at: i, who: 'user', text: '在' });
  writeFileSync(
    join(runtimeDir, 'chat-log.json'),
    `${JSON.stringify({ schema: 'chat-log/v1', lines })}\n`,
    'utf8',
  );
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  const next = {
    schema: 'xinyun-sleep-wake/v1',
    version: 1,
    phase: 'asleep',
    sleeping: true,
    since: 1600,
    lastSleepAt: 1600,
    lastWakeAt: null,
    sleepPressure: 0.2,
    sleepDebt: 0.1,
    pressureAt: 1600,
    sleepOnset: 'request',
    wakeKind: null,
    bandBeforeWake: null,
    wakeEnergy: 0.5,
    circadian: circadianForSubject(subject, 1600),
    events: [],
    ...state,
  };
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return file;
}

test('P3b 睡着且叫不醒：pre-step 追加 xinyun-idle 睡眠态上下文、不 reject、不改用户消息、仍调假模型并正常提交', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……'] });
  const t = tempRoot('xinyun-loop-sleep-fallback-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-sleep', cwd: archive.workspacePath });

    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1 });
    const turn = await created.runTurn('喂');
    await applied.loopBridge.flush('sess-sleep');

    // 不 reject、不丢用户消息、模型仍被调用（提示词兜底，不是 no-model）
    assert.equal(turn.reply, '……');
    assert.equal(host.modelCalls.length, 1, '提示词兜底路径仍调用（假）模型');
    assert.equal(host.directLlmCalls, 0);
    const call = host.modelCalls[0];
    const userMessages = call.messages.filter((message) => message?.source?.kind === 'user');
    assert.equal(userMessages.length, 1, '真实用户消息原样保留');
    assert.equal(messageText(userMessages[0]), '喂');
    const sleepy = call.messages.filter((message) => message?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.equal(sleepy.length, 1, '模型输入末尾追加一条睡眠态上下文');
    const userIndex = call.messages.findIndex((message) => message?.source?.kind === 'user' && messageText(message) === '喂');
    const sleepyIndex = call.messages.findIndex((message) => message?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.ok(userIndex >= 0 && sleepyIndex > userIndex, '睡眠态上下文追加在用户消息之后');
    assert.notEqual(sleepy[0].role, 'assistant', '不伪造 assistant');
    assert.equal(sleepy[0].source.kind, 'xinyun-idle');
    assert.equal(messageText(sleepy[0]), SLEEP_PROMPT_FALLBACK_CONTEXT);
    assert.match(messageText(sleepy[0]), /系统空闲\/睡眠态上下文.*不是用户消息/u);
    assert.match(messageText(sleepy[0]), /睡着.*没有被叫醒/u);
    assert.match(messageText(sleepy[0]), /提示词兜底.*模型仍会被调用/u);

    // 会话里不手写 assistant：assistant/message 只来自假 DSH loop 的那一条
    const assistants = created.session.events.filter((event) => event.type === 'assistant/message');
    assert.equal(assistants.length, 1);
    assert.equal(assistants[0].data.message.content[0].text, '……');
    const contextEvents = created.session.events.filter((event) => event.type === 'user/message'
      && event.data?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.equal(contextEvents.length, 1, '上下文只作为本步消息进入会话（无额外伪造事件）');
    const realUsers = created.session.events.filter((event) => event.type === 'user/message'
      && event.data?.source?.kind === 'user');
    assert.equal(realUsers.length, 1);
    assert.equal(realUsers[0].data.id, 'user-1', '用户消息 id 未被改写');

    const state = applied.loopBridge.inspect('sess-sleep');
    assert.equal(state.sleepGate.action, 'prompt-fallback');
    assert.equal(state.sleepGate.responds, false);
    assert.equal(state.sleepGate.band, 6);
    assert.equal(state.sleepGate.reason, 'asleep:sleep-through');
    assert.equal(state.sleepGateFallbacks, 1);
    assert.equal(state.committedTurns, 1, '用户话未丢，仍正常提交本轮');
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.ok(readJson(paths.chatLogPath).lines.some((line) => line.who === 'user' && line.text === '喂'));
  } finally {
    t.cleanup();
  }
});

test('P3b 醒着/叫醒/undetermined/空闲与噪声消息：pass 不拦、不追加睡眠上下文、不改消息', async () => {
  const host = makeFakeDshLoopHost({ replies: ['醒着回一句', '叫醒回一句', '未定照常回'] });
  const t = tempRoot('xinyun-loop-sleep-pass-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-sleep-pass', cwd: archive.workspacePath });

    // 醒着：band1–3 照常回应，不注入
    writeSleepGateFixtures(archive.runtimeDir, {
      subject: 0.2,
      state: { phase: 'awake', sleeping: false, lastWakeAt: 1600, wakeKind: 'woken', bandBeforeWake: 6, sleepOnset: 'natural' },
    });
    await created.runTurn('中午好');
    await applied.loopBridge.flush('sess-sleep-pass');
    assert.equal(host.modelCalls.length, 1);
    assert.equal(host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), false);
    let inspect = applied.loopBridge.inspect('sess-sleep-pass');
    assert.equal(inspect.sleepGate.action, 'pass');
    assert.equal(inspect.sleepGate.responds, true);
    assert.equal(inspect.sleepGateFallbacks, 0);

    // 睡着 band4 但叫了角色名：叫醒 pass，不兜底
    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.7 });
    await created.runTurn('小云');
    await applied.loopBridge.flush('sess-sleep-pass');
    assert.equal(host.modelCalls.length, 2);
    assert.equal(host.modelCalls[1].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), false);
    inspect = applied.loopBridge.inspect('sess-sleep-pass');
    assert.equal(inspect.sleepGate.action, 'pass', JSON.stringify(inspect.sleepGate));
    assert.equal(inspect.sleepGate.responds, true);
    assert.equal(inspect.sleepGate.band, 4);
    assert.equal(inspect.sleepGate.reason, 'awake:woken');
    assert.equal(inspect.sleepGateFallbacks, 0);

    // undetermined（旧状态缺压力字段）：pass + gap，不默认睡眠、不注入
    const legacy = {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'awake', sleeping: false,
      since: 1600, lastSleepAt: 1600, lastWakeAt: 1600, events: [],
    };
    writeFileSync(sleepWakePath(archive.runtimeDir), `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');
    await created.runTurn('在吗');
    await applied.loopBridge.flush('sess-sleep-pass');
    assert.equal(host.modelCalls.length, 3);
    assert.equal(host.modelCalls[2].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), false);
    inspect = applied.loopBridge.inspect('sess-sleep-pass');
    assert.equal(inspect.sleepGate.action, 'pass');
    assert.ok(inspect.sleepGate.gaps.length > 0);
    assert.ok(inspect.sleepGate.gaps.some((gap) => /undetermined|SLEEP_PRESSURE_FIELDS_MISSING/u.test(gap)));
    assert.equal(inspect.sleepGateFallbacks, 0);

    // 睡眠态下的空闲/记忆/工具/运行时上下文与空文本噪声：无真实用户话 ⇒ 不判门、不注入、不改消息
    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1 });
    const listener = created.hooks.preSteps[0];
    const noiseMessages = [
      { id: 'ctx-1', role: 'user', content: [{ type: 'text', text: 'Current runtime context.' }], source: { kind: 'runtime-context' } },
      { id: 'mem-1', role: 'user', content: [{ type: 'text', text: '参考材料（xinyun:memory）' }], source: { kind: 'xinyun:memory' } },
      { id: 'idle-1', role: 'user', content: [{ type: 'text', text: '（这是你在空闲时主动想对他说的话）' }], source: { kind: 'xinyun-idle', form: 'notice' } },
      { id: 'tool-1', role: 'tool', content: [{ type: 'text', text: '工具输出' }], source: { kind: 'tool' } },
      { id: 'blank-1', role: 'user', content: [{ type: 'text', text: '   ' }], source: { kind: 'user' } },
    ];
    const beforeMessages = structuredClone(noiseMessages);
    const noiseDecision = await listener(
      { agent: created.agent, messages: noiseMessages, turn: 9, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: noiseMessages }),
    );
    assert.equal(noiseDecision.kind, 'enter');
    assert.deepEqual(noiseDecision.messages, beforeMessages, '噪声/空闲消息不得被追加睡眠上下文或改写');
    assert.equal(host.modelCalls.length, 3, '直接 pre-step 不触发模型');
  } finally {
    t.cleanup();
  }
});

test('P3b 睡眠门失败/角色名缺失：失败 pass+gap 不拦、坏状态不覆盖；缺 name 如实 gap 不硬编码', async () => {
  const host = makeFakeDshLoopHost({ replies: ['照常回复', '……'] });
  const t = tempRoot('xinyun-loop-sleep-fail-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-sleep-fail', cwd: archive.workspacePath });

    // 坏状态文件：gate 失败 ⇒ pass+gap，不拦、不进睡眠兜底、坏文件不覆盖
    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1 });
    const file = sleepWakePath(archive.runtimeDir);
    writeFileSync(file, '{oops not json\n', 'utf8');
    await created.runTurn('在吗');
    await applied.loopBridge.flush('sess-sleep-fail');
    assert.equal(host.modelCalls.length, 1, '失败 pass：仍调用假模型');
    assert.equal(host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), false, '失败不注入兜底上下文');
    assert.equal(readFileSync(file, 'utf8'), '{oops not json\n', '坏状态文件不被覆盖');
    let inspect = applied.loopBridge.inspect('sess-sleep-fail');
    assert.equal(inspect.sleepGate.action, 'pass');
    assert.equal(inspect.sleepGate.responds, null);
    assert.ok(inspect.sleepGate.gaps.some((gap) => /FILE_CORRUPT|SLEEP_GATE_FAILED/u.test(gap)), JSON.stringify(inspect.sleepGate.gaps));
    assert.ok(inspect.sleepGate.gaps.every((gap) => !gap.includes(t.root)), 'gap 不含绝对路径');
    assert.equal(readJson(paths.snapshotPath).turn, 1, '用户话未丢仍提交');

    // 缺角色名：不硬编码名字，如实 gap；仍走提示词兜底（不拦）
    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1 });
    const realName = applied.loopBridge.titleSync.effectiveNameOf(archive.archiveId);
    assert.equal(realName.effectiveName, '小云', '名字从现有档案快照读');
    applied.loopBridge.titleSync.effectiveNameOf = () => ({ effectiveName: '' });
    await created.runTurn('喂');
    await applied.loopBridge.flush('sess-sleep-fail');
    assert.equal(host.modelCalls.length, 2);
    const fallback = host.modelCalls[1].messages.find((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.ok(fallback, '缺名字仍走提示词兜底');
    inspect = applied.loopBridge.inspect('sess-sleep-fail');
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.ok(inspect.sleepGate.gaps.some((gap) => /SLEEP_GATE_NAME_MISSING|名字|角色名/u.test(gap)), JSON.stringify(inspect.sleepGate.gaps));
    assert.equal(inspect.sleepGateFallbacks, 1);
  } finally {
    t.cleanup();
  }
});

// ── P3c：真实用户言语唤醒能量 → 写回同一 sleep-wake 状态；叫醒记录 waking，不 reject/不改用户消息 ──

test('P3c 睡着 band4 名字/喂/嗨：pre-step 记录 waking（wakeKind woken/bandBeforeWake 4）并写回 wakeEnergy；不 reject/不改用户消息/仍调假模型', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……', '……', '……'] });
  const t = tempRoot('xinyun-loop-sleep-wake-band4-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-wake-band4', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    let userEventCount = 0;
    for (const [index, utterance] of ['小云', '喂', '嗨'].entries()) {
      writeSleepGateFixtures(archive.runtimeDir, { subject: 0.7, state: { wakeEnergy: 0.5 } });
      const turn = await created.runTurn(utterance);
      await applied.loopBridge.flush('sess-wake-band4');

      // 不 reject、模型仍被调用、不追加睡眠兜底上下文（已叫醒）
      assert.equal(turn.reply, '……', utterance);
      assert.equal(host.modelCalls.length, index + 1, `${utterance}：模型仍被调用`);
      assert.equal(host.directLlmCalls, 0);
      const call = host.modelCalls[index];
      assert.equal(
        call.messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND),
        false,
        `${utterance}：叫醒后不追加睡眠兜底`,
      );

      // 真实用户消息原样保留：数量只增一条、文本/id 未改
      const realUsers = created.session.events.filter((event) => event.type === 'user/message'
        && event.data?.source?.kind === 'user');
      assert.equal(realUsers.length, userEventCount + 1, `${utterance}：真实用户消息只多一条`);
      userEventCount = realUsers.length;
      const latest = realUsers.at(-1);
      assert.equal(messageText(latest.data), utterance);
      assert.equal(latest.data.id, `user-${turn.turn}`);

      // 同一 sleep-wake 状态被写回：phase waking/wakeKind woken/bandBeforeWake 4/wakeEnergy 0
      const raw = readJson(file);
      assert.equal(raw.phase, 'waking', utterance);
      assert.equal(raw.sleeping, false);
      assert.equal(raw.wakeKind, 'woken', utterance);
      assert.equal(raw.bandBeforeWake, 4, utterance);
      assert.equal(raw.wakeEnergy, 0, `${utterance}：跳档归零写回`);
      assert.equal(raw.lastWakeAt, 1600);
      assert.equal(raw.events.at(-1).type, 'wake');
      assert.equal(raw.events.at(-1).at, 1600);
      assert.equal(raw.schema, 'xinyun-sleep-wake/v1');
      assert.equal(existsSync(join(archive.runtimeDir, 'xinyun', 'sleep-wake.json.tmp')), false);

      const inspect = applied.loopBridge.inspect('sess-wake-band4');
      assert.equal(inspect.sleepWake.phaseBefore, 'asleep');
      assert.equal(inspect.sleepWake.bandBefore, 4);
      assert.equal(inspect.sleepWake.jumped, true);
      assert.equal(inspect.sleepWake.energyBefore, 0.5);
      assert.equal(inspect.sleepWake.energyAfter, 0);
      assert.equal(inspect.sleepWake.energyWritten, true);
      assert.equal(inspect.sleepWake.duplicate, false);
      assert.equal(inspect.sleepWake.woke, true);
      assert.equal(inspect.sleepWake.wakeKind, 'woken');
      assert.equal(inspect.sleepWake.bandBeforeWake, 4);
      assert.equal(inspect.sleepGate.action, 'pass', JSON.stringify(inspect.sleepGate));
      assert.equal(inspect.sleepGate.responds, true);
      assert.equal(inspect.sleepGate.band, 4);
      assert.equal(inspect.sleepGate.reason, 'awake:woken');
      assert.equal(inspect.sleepGateFallbacks, 0);
    }
  } finally {
    t.cleanup();
  }
});

test('P3c 睡着 band4 普通话：不叫醒、保持 asleep、无 wake 记录、E 不变不写盘、仍追加 prompt fallback 且不改用户消息', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……'] });
  const t = tempRoot('xinyun-loop-sleep-wake-band4-ordinary-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-wake-ordinary', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.7, state: { wakeEnergy: 0.2 } });
    const rawBefore = readFileSync(file, 'utf8');
    const turn = await created.runTurn('今天天气不错');
    await applied.loopBridge.flush('sess-wake-ordinary');

    // 普通话非唤醒言语（P2i value=0）：不增 E、不跳档、保持 asleep、无 wake
    assert.equal(turn.reply, '……');
    assert.equal(host.modelCalls.length, 1);
    const call = host.modelCalls[0];
    const realUsers = call.messages.filter((m) => m?.source?.kind === 'user');
    assert.equal(realUsers.length, 1);
    assert.equal(messageText(realUsers[0]), '今天天气不错', '真实用户消息未被改写');
    const fallback = call.messages.filter((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.equal(fallback.length, 1, '叫不醒仍追加提示词兜底上下文');
    assert.equal(messageText(fallback[0]), SLEEP_PROMPT_FALLBACK_CONTEXT);
    const userIndex = call.messages.findIndex((m) => m?.source?.kind === 'user');
    const fallbackIndex = call.messages.findIndex((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.ok(userIndex >= 0 && fallbackIndex > userIndex, '睡眠兜底上下文追加在用户消息之后');

    assert.equal(readFileSync(file, 'utf8'), rawBefore, 'energy 不变 ⇒ 不写盘（字节一致）');
    const raw = readJson(file);
    assert.equal(raw.phase, 'asleep');
    assert.equal(raw.sleeping, true);
    assert.equal(raw.wakeKind, null);
    assert.equal(raw.wakeEnergy, 0.2);

    const inspect = applied.loopBridge.inspect('sess-wake-ordinary');
    assert.equal(inspect.sleepWake.phaseBefore, 'asleep');
    assert.equal(inspect.sleepWake.bandBefore, 4);
    assert.equal(inspect.sleepWake.jumped, false);
    assert.equal(inspect.sleepWake.energyBefore, 0.2);
    assert.equal(inspect.sleepWake.energyAfter, 0.2);
    assert.equal(inspect.sleepWake.energyWritten, false);
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepWake.wakeKind, null);
    assert.equal(inspect.sleepWake.bandBeforeWake, null);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.equal(inspect.sleepGate.responds, false);
    assert.equal(inspect.sleepGate.band, 4);
    assert.equal(inspect.sleepGate.reason, 'asleep:not-woken');
    assert.equal(inspect.sleepGateFallbacks, 1);
    assert.equal(inspect.committedTurns, 1, '用户话未丢仍正常提交');
    assert.equal(readJson(paths.snapshotPath).turn, 1);
  } finally {
    t.cleanup();
  }
});

test('P3c band4 缺 wakeEnergy：按 0 起算并记 WAKE_ENERGY_MISSING gap，仍叫不醒 prompt fallback', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……'] });
  const t = tempRoot('xinyun-loop-sleep-wake-missing-energy-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-wake-missing-energy', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.7 });
    const legacy = readJson(file);
    delete legacy.wakeEnergy;
    writeFileSync(file, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');
    const turn = await created.runTurn('今天天气不错');
    await applied.loopBridge.flush('sess-wake-missing-energy');

    assert.equal(turn.reply, '……');
    assert.equal(host.modelCalls.length, 1);
    assert.ok(host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND));
    assert.equal(readJson(file).wakeEnergy, undefined, '非唤醒言语 E 不变 ⇒ 不补造字段');
    const inspect = applied.loopBridge.inspect('sess-wake-missing-energy');
    assert.equal(inspect.sleepWake.energyBefore, 0);
    assert.equal(inspect.sleepWake.energyAfter, 0);
    assert.equal(inspect.sleepWake.woke, false);
    assert.ok(inspect.sleepGate.gaps.some((gap) => /WAKE_ENERGY_MISSING/u.test(gap)), JSON.stringify(inspect.sleepGate.gaps));
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
  } finally {
    t.cleanup();
  }
});

test('P3d band5 跨轮：5→4 写 wakeBand4/E0（仍 asleep 兜底），下一轮用 wakeBand4→3 才醒；band6 言语不唤醒/不跳档/不累积 E/不写盘', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……', '……', '……', '……', '……', '……', '……', '……'] });
  const t = tempRoot('xinyun-loop-sleep-wake-band56-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-wake-band56', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    // band5 不足：一次「喂」=0.5 < 0.65 不跳档，只累积 E=0.5
    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.9, state: { wakeEnergy: 0 } });
    await created.runTurn('喂');
    await applied.loopBridge.flush('sess-wake-band56');
    let inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 5);
    assert.equal(inspect.sleepWake.jumped, false);
    assert.equal(inspect.sleepWake.energyBefore, 0);
    assert.equal(inspect.sleepWake.energyAfter, 0.5);
    assert.equal(inspect.sleepWake.energyWritten, true);
    assert.equal(inspect.sleepWake.wakeBandAfter, 5);
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.equal(inspect.sleepGate.band, 5);
    assert.equal(inspect.sleepGate.responds, false);
    let raw = readJson(file);
    assert.equal(raw.phase, 'asleep');
    assert.equal(raw.sleeping, true);
    assert.equal(raw.wakeEnergy, 0.5);
    assert.equal(raw.wakeBand, 5);
    assert.equal(raw.wakeKind, null);
    assert.equal(host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), true);

    // band5 多次：第二次「喂」0.5+0.5=1.0 ≥ 0.65 跳档到 4、E 归零（force 写回 0）；
    // 跳档后档位 4 > 3 且 band5 verdict 不回 ⇒ 不记为醒来、保持 asleep + prompt fallback
    await created.runTurn('喂');
    await applied.loopBridge.flush('sess-wake-band56');
    inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 5);
    assert.equal(inspect.sleepWake.bandAfter, 4);
    assert.equal(inspect.sleepWake.jumped, true);
    assert.equal(inspect.sleepWake.energyBefore, 0.5);
    assert.equal(inspect.sleepWake.energyAfter, 0);
    assert.equal(inspect.sleepWake.energyWritten, true);
    assert.equal(inspect.sleepWake.wakeBandAfter, 4);
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepWake.wakeKind, null);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.equal(inspect.sleepGate.band, 4);
    assert.equal(inspect.sleepGate.responds, true);
    assert.ok(inspect.sleepGate.gaps.some((gap) => /SLEEP_WAKE_NOT_WOKEN_ASLEEP/u.test(gap)));
    assert.equal(readJson(file).wakeBand, 4);
    raw = readJson(file);
    assert.equal(raw.phase, 'asleep');
    assert.equal(raw.wakeEnergy, 0, '跳档归零显式写回');
    assert.equal(raw.wakeBand, 4);
    assert.equal(raw.wakeKind, null);
    assert.equal(raw.bandBeforeWake, null);
    assert.equal(host.modelCalls[1].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), true);

    await created.runTurn('喂');
    await applied.loopBridge.flush('sess-wake-band56');
    inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 4);
    assert.equal(inspect.sleepWake.bandAfter, 3);
    assert.equal(inspect.sleepWake.jumped, true);
    assert.equal(inspect.sleepWake.energyAfter, 0);
    assert.equal(inspect.sleepWake.woke, true);
    assert.equal(inspect.sleepWake.wakeKind, 'woken');
    assert.equal(inspect.sleepWake.bandBeforeWake, 4);
    assert.equal(inspect.sleepGate.action, 'pass');
    assert.equal(inspect.sleepGateFallbacks, 2, 'woken turn does not add fallback');
    raw = readJson(file);
    assert.equal(raw.phase, 'waking');
    assert.equal(raw.sleeping, false);
    assert.equal(raw.wakeKind, 'woken');
    assert.equal(raw.bandBeforeWake, 4);
    assert.equal(raw.wakeEnergy, 0);
    assert.equal(raw.wakeBand, null);

    // band6 强制睡眠：叫名字（value=1）跳一档到 5、E 归零，但 verdict 一律不回 ⇒ 保持 asleep
    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1, state: { wakeEnergy: 0.5, wakeBand: 6 } });
    const rawBand6 = readFileSync(file, 'utf8');
    await created.runTurn('小云');
    await applied.loopBridge.flush('sess-wake-band56');
    inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 6);
    assert.equal(inspect.sleepWake.jumped, false);
    assert.equal(inspect.sleepWake.energyBefore, 0.5);
    assert.equal(inspect.sleepWake.energyAfter, 0.5);
    assert.equal(inspect.sleepWake.energyWritten, false);
    assert.ok(inspect.sleepWake.gaps.some((gap) => /SLEEP_WAKE_BAND6_FORCED_SLEEP/u.test(gap)));
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.equal(inspect.sleepGate.band, 6);
    assert.equal(inspect.sleepGate.reason, 'asleep:sleep-through');
    assert.equal(inspect.sleepGate.responds, false);
    raw = readJson(file);
    assert.equal(raw.phase, 'asleep');
    assert.equal(raw.wakeEnergy, 0.5);
    assert.equal(raw.wakeBand, 6);
    assert.equal(raw.wakeKind, null);
    assert.equal(raw.bandBeforeWake, null);
    assert.equal(readFileSync(file, 'utf8'), rawBand6);
    assert.equal(host.modelCalls[3].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), true);

    // band6 一次「喂」=0.5 < 1.0：只累积 E=0.5，不跳档不醒
    for (const [index, utterance] of ['喂', '嗨'].entries()) {
      await created.runTurn(utterance);
      await applied.loopBridge.flush('sess-wake-band56');
      inspect = applied.loopBridge.inspect('sess-wake-band56');
      assert.equal(inspect.sleepWake.bandBefore, 6, utterance);
      assert.equal(inspect.sleepWake.jumped, false, utterance);
      assert.equal(inspect.sleepWake.energyAfter, 0.5, utterance);
      assert.equal(inspect.sleepWake.woke, false, utterance);
      assert.equal(readFileSync(file, 'utf8'), rawBand6, `${utterance}: band6 no write`);
      assert.equal(readJson(file).wakeBand, 6);
      assert.equal(host.modelCalls[3 + index].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND), true);
    }
    assert.equal(readJson(file).phase, 'asleep');
    assert.equal(host.modelCalls.length, 6);

    // band5 by name across turns: first name 5->4 (wakeBand4, E0, asleep), next name wakeBand4->3 wakes
    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.9, state: { wakeEnergy: 0 } });
    await created.runTurn('小云');
    await applied.loopBridge.flush('sess-wake-band56');
    inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 5);
    assert.equal(inspect.sleepWake.bandAfter, 4);
    assert.equal(inspect.sleepWake.jumped, true);
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    raw = readJson(file);
    assert.equal(raw.phase, 'asleep');
    assert.equal(raw.wakeBand, 4);
    assert.equal(raw.wakeEnergy, 0);

    await created.runTurn('小云');
    await applied.loopBridge.flush('sess-wake-band56');
    inspect = applied.loopBridge.inspect('sess-wake-band56');
    assert.equal(inspect.sleepWake.bandBefore, 4);
    assert.equal(inspect.sleepWake.jumped, true);
    assert.equal(inspect.sleepWake.woke, true);
    assert.equal(inspect.sleepWake.bandBeforeWake, 4);
    raw = readJson(file);
    assert.equal(raw.phase, 'waking');
    assert.equal(raw.wakeBand, null);
    assert.equal(raw.bandBeforeWake, 4);
  } finally {
    t.cleanup();
  }
});

test('P3c 重复 pre-step 同一真实用户消息：按幂等 key 跳过，不重复累积/写回 wakeEnergy、不改用户消息', async () => {
  const host = makeFakeDshLoopHost({ replies: ['不该被调用'] });
  const t = tempRoot('xinyun-loop-sleep-wake-idempotent-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-wake-idem', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    writeSleepGateFixtures(archive.runtimeDir, { subject: 0.9, state: { wakeEnergy: 0 } });
    const userMessage = {
      id: 'user-repeat-1',
      role: 'user',
      content: [{ type: 'text', text: '喂' }],
      source: { kind: 'user' },
    };
    const payload = { agent: created.agent, messages: [userMessage], turn: 7, step: 1, signal: new AbortController().signal };
    const listener = created.hooks.preSteps[0];
    const beforeMessages = structuredClone(payload.messages);

    const first = await listener(payload, async () => ({ kind: 'enter', messages: [userMessage] }));
    assert.equal(first.kind, 'enter');
    assert.equal(first.messages.length, 2, '叫不醒追加一条睡眠兜底上下文');
    assert.equal(messageText(first.messages[0]), '喂');
    assert.equal(first.messages[1].source.kind, SLEEP_PROMPT_FALLBACK_SOURCE_KIND);
    assert.deepEqual(first.messages[0], userMessage, '不改用户消息');
    assert.equal(readJson(file).wakeEnergy, 0.5);
    const rawAfterFirst = readFileSync(file, 'utf8');
    let inspect = applied.loopBridge.inspect('sess-wake-idem');
    assert.equal(inspect.sleepWake.duplicate, false);
    assert.equal(inspect.sleepWake.energyAfter, 0.5);
    assert.equal(inspect.sleepWake.energyWritten, true);

    // 同一消息同一 payload 再次 pre-step：幂等跳过，不再累积 0.5→1.0，不重写文件
    const second = await listener(payload, async () => ({ kind: 'enter', messages: [userMessage] }));
    assert.equal(second.kind, 'enter');
    assert.equal(second.messages.length, 2);
    assert.deepEqual(second.messages[0], userMessage);
    assert.equal(readFileSync(file, 'utf8'), rawAfterFirst, '重复 pre-step 不重复写盘');
    assert.equal(readJson(file).wakeEnergy, 0.5, '不重复加能量');
    inspect = applied.loopBridge.inspect('sess-wake-idem');
    assert.equal(inspect.sleepWake.duplicate, true);
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepWake.energyWritten, false);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.deepEqual(payload.messages, beforeMessages, '入参消息未被改写');
    assert.equal(host.modelCalls.length, 0, '直接 pre-step 不触发模型');
  } finally {
    t.cleanup();
  }
});

test('P3c 无 runtimeDir/坏状态：fail-open + gap，不写盘不覆盖坏文件、不 reject、模型仍被调用', async () => {
  const host = makeFakeDshLoopHost({ replies: ['照常回复'] });
  const t = tempRoot('xinyun-loop-sleep-wake-failopen-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const paths = xinyunPaths(archive.runtimeDir);
    const created = await host.createAgent({ sessionId: 'sess-wake-failopen', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);

    // 坏状态文件：读数失败 fail-open 记 gap；不覆盖坏文件；gate 也 pass+gap 不拦；仍调假模型并正常提交
    writeSleepGateFixtures(archive.runtimeDir, { subject: 1.1 });
    writeFileSync(file, '{broken sleep state\n', 'utf8');
    const rawBad = readFileSync(file, 'utf8');
    const turn = await created.runTurn('喂');
    await applied.loopBridge.flush('sess-wake-failopen');
    assert.equal(turn.reply, '照常回复');
    assert.equal(host.modelCalls.length, 1, '失败不拦仍调（假）模型');
    assert.equal(
      host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND),
      false,
      '坏状态不注入睡眠兜底',
    );
    assert.equal(readFileSync(file, 'utf8'), rawBad, '坏状态文件不被覆盖');
    const inspect = applied.loopBridge.inspect('sess-wake-failopen');
    assert.equal(inspect.sleepWake.phaseBefore, null);
    assert.equal(inspect.sleepWake.woke, false);
    assert.ok(inspect.sleepWake.gaps.some((gap) => /SLEEP_WAKE_ENERGY_READ_FAILED/u.test(gap)), JSON.stringify(inspect.sleepWake.gaps));
    assert.equal(inspect.sleepGate.action, 'pass');
    assert.ok(inspect.sleepGate.gaps.some((gap) => /FILE_CORRUPT|SLEEP_GATE_FAILED/u.test(gap)));
    assert.ok(inspect.sleepGate.gaps.every((gap) => !gap.includes(t.root)), 'gap 不含绝对路径');
    assert.equal(readJson(paths.snapshotPath).turn, 1, '用户话未丢仍提交');

    // 无 runtimeDir：直接进 pre-step 兜底入口 ⇒ pass + gap，不判门不写盘不抛
    const userMessage = {
      id: 'user-no-runtime',
      role: 'user',
      content: [{ type: 'text', text: '喂' }],
      source: { kind: 'user' },
    };
    for (const runtimeDir of ['', '   ', undefined]) {
      const fakeState = {
        runtimeDir,
        lastSleepGate: null,
        lastSleepWake: null,
        sleepWakeAppliedKeys: [],
        sleepGateFallbacks: 0,
      };
      const payload = { turn: 1, step: 1, messages: [userMessage] };
      const decision = { kind: 'enter', messages: [userMessage] };
      const returned = applied.loopBridge._applySleepPromptFallback(fakeState, payload, decision);
      assert.equal(returned, decision, '按 pass 原样返回 decision');
      assert.equal(fakeState.lastSleepGate.action, 'pass');
      assert.ok(fakeState.lastSleepGate.gaps.some((gap) => /SLEEP_GATE_RUNTIME_DIR_MISSING/u.test(gap)));
      assert.equal(fakeState.sleepGateFallbacks, 0);
      assert.equal(fakeState.lastSleepWake, null, '未进入唤醒能量累积');
    }
  } finally {
    t.cleanup();
  }
});

// ── P3e：插件显式 asleep 相位与旧 awareness 读数分开；新档案构造 wakeBand=4 ──

test('P3e/P2j 新档案无 chat-log 的 asleep（构造 wakeBand=4）：由 circadian 先验 resolved band4 仍 prompt-fallback；band4 名字可唤醒；缺 wakeBand 不猜不写', async () => {
  const host = makeFakeDshLoopHost({ replies: ['……', '……', '……'] });
  const t = tempRoot('xinyun-loop-sleep-phase-undetermined-');
  try {
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    applied.loopBridge.clock = () => 1600;
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-phase-undet', cwd: archive.workspacePath });
    const file = sleepWakePath(archive.runtimeDir);
    assert.equal(existsSync(join(archive.runtimeDir, 'chat-log.json')), false, '新档案尚无 chat-log 样本');

    // requestSleep 是显式插件睡眠入口：写入 phase=asleep 并明示构造初始 wakeBand=4 + gap
    const slept = requestSleep({ runtimeDir: archive.runtimeDir, at: 1600, now: 1600 });
    assert.equal(slept.state.phase, 'asleep');
    assert.equal(slept.state.wakeBand, 4);
    assert.ok(slept.gaps.some((gap) => gap.code === 'WAKE_BAND_INITIAL_CONSTRUCTED'));
    assert.equal(readJson(file).wakeBand, 4);

    // 第一轮普通话：无 chat-log 也有 circadian 宽弱先验 subject，asleep 构造 wakeBand=4 走 prompt-fallback（不是 pass）
    const turn1 = await created.runTurn('今天天气不错');
    await applied.loopBridge.flush('sess-phase-undet');
    assert.equal(turn1.reply, '……');
    assert.equal(host.modelCalls.length, 1, '提示词兜底仍调用（假）模型');
    assert.equal(
      host.modelCalls[0].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND),
      true,
      'asleep+circadian 先验仍追加睡眠态提示词上下文',
    );
    let inspect = applied.loopBridge.inspect('sess-phase-undet');
    assert.equal(inspect.sleepGate.action, 'prompt-fallback', '不是 pass');
    assert.equal(inspect.sleepGate.band, 4, 'circadian 先验 subject + 构造 wakeBand=4 给出 band4（非 undetermined）');
    assert.equal(inspect.sleepGate.responds, false, 'band4 普通话不唤');
    assert.equal(inspect.sleepGate.reason, 'asleep:not-woken');
    assert.equal(
      inspect.sleepGate.gaps.some((gap) => /SLEEP_PHASE_ASLEEP_AWARENESS_UNDETERMINED/u.test(gap)),
      false,
    );
    assert.equal(inspect.sleepWake.phaseBefore, 'asleep');
    assert.equal(inspect.sleepWake.bandBefore, 4, 'P3c 使用构造 wakeBand 4（不猜）');
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepGateFallbacks, 1);
    assert.equal(readJson(file).phase, 'asleep');
    assert.equal(readJson(file).wakeBand, 4);
    const realUsers = created.session.events.filter((event) => event.type === 'user/message'
      && event.data?.source?.kind === 'user');
    assert.equal(messageText(realUsers.at(-1).data), '今天天气不错', '不改用户消息');

    // 第二轮叫名字：构造 wakeBand=4 可被真实言语唤醒（band4→3 记 waking），无需旧公式 subject 读数
    const turn2 = await created.runTurn('小云');
    await applied.loopBridge.flush('sess-phase-undet');
    assert.equal(turn2.reply, '……');
    assert.equal(host.modelCalls.length, 2);
    const fallbackCountOf = (call) => call.messages
      .filter((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND).length;
    assert.equal(
      fallbackCountOf(host.modelCalls[1]),
      0,
      '叫醒轮不新增睡眠兜底上下文，也不再从历史继承上一轮兜底',
    );
    inspect = applied.loopBridge.inspect('sess-phase-undet');
    assert.equal(inspect.sleepWake.bandBefore, 4);
    assert.equal(inspect.sleepWake.bandAfter, 3);
    assert.equal(inspect.sleepWake.woke, true);
    assert.equal(inspect.sleepWake.wakeKind, 'woken');
    assert.equal(inspect.sleepWake.bandBeforeWake, 4);
    assert.equal(inspect.sleepGate.action, 'pass');
    let raw = readJson(file);
    assert.equal(raw.phase, 'waking');
    assert.equal(raw.wakeKind, 'woken');
    assert.equal(raw.bandBeforeWake, 4);
    assert.equal(raw.wakeBand, null);
    assert.equal(raw.events.at(-1).type, 'wake');
    assert.equal(raw.events.at(-1).at, 1600);

    // 缺 wakeBand 的旧 asleep 状态（仅有 circadian 先验可读）：不补造 wakeBand、不写盘；名字「小云」不匹配角色名「小云二」仍不醒
    const archive2 = applied.store.create({ name: '小云二' });
    const { machine: machine2 } = makeMachine(applied.store);
    await runThrough(machine2, archive2.archiveId, 'confirm');
    const created2 = await host.createAgent({ sessionId: 'sess-phase-noband', cwd: archive2.workspacePath });
    const file2 = sleepWakePath(archive2.runtimeDir);
    mkdirSync(dirname(file2), { recursive: true });
    writeFileSync(file2, `${JSON.stringify({
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'asleep', sleeping: true,
      since: 1600, lastSleepAt: 1600, lastWakeAt: null,
      sleepPressure: 0.2, sleepDebt: 0.1, pressureAt: 1600,
      sleepOnset: 'request', wakeKind: null, wakeEnergy: 0, events: [],
      circadian: circadianForSubject(0.7, 1600),
    }, null, 2)}\n`, 'utf8');
    const raw2 = readFileSync(file2, 'utf8');
    const turn3 = await created2.runTurn('云二');
    await applied.loopBridge.flush('sess-phase-noband');
    assert.equal(turn3.reply, '……');
    assert.equal(host.modelCalls.length, 3);
    assert.equal(
      host.modelCalls[2].messages.some((m) => m?.source?.kind === SLEEP_PROMPT_FALLBACK_SOURCE_KIND),
      true,
      '缺 wakeBand 不补造、不小云二匹配小云，仍按 asleep 相位提示词兜底',
    );
    inspect = applied.loopBridge.inspect('sess-phase-noband');
    assert.equal(inspect.sleepWake.woke, false);
    assert.equal(inspect.sleepWake.energyWritten, false);
    assert.equal(inspect.sleepGate.action, 'prompt-fallback');
    assert.equal(inspect.sleepGate.band, 4);
    assert.equal(inspect.sleepGate.reason, 'asleep:not-woken');
    assert.equal(readFileSync(file2, 'utf8'), raw2, '缺 wakeBand 不补造也不改状态');
    assert.equal(Object.hasOwn(readJson(file2), 'wakeBand'), false);
  } finally {
    t.cleanup();
  }
});

test('多模态：只发图片的用户消息仍提交回合，chat-log 与记忆记录图片占位', async () => {
  const t = tempRoot('xinyun-loop-image-');
  const sourceFile = join(t.dir, 'cat.png');
  writeFileSync(sourceFile, Buffer.from('fake-png-bytes'));
  const host = makeFakeDshLoopHost({
    replies: ['我看到了'],
    attachments: { imageHostPath: () => sourceFile, fileHostPath: () => sourceFile },
  });
  try {
    const applied = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      maxReplyChars: 150,
      nowIso: () => '2026-12-15T00:00:00.000Z',
      attachmentRetentionDays: 30,
    });
    const archive = applied.store.create({ name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    const created = await host.createAgent({ sessionId: 'sess-image', cwd: archive.workspacePath });

    const attachment = {
      attachmentId: `sha256:${'a'.repeat(64)}`,
      mediaType: 'image/png',
      bytes: 1234,
      width: 800,
      height: 600,
      name: 'cat.png',
    };
    await created.runTurn('', { content: [{ type: 'image', attachment }] });
    await applied.loopBridge.flush('sess-image');

    const paths = xinyunPaths(archive.runtimeDir);
    const chat = readJson(paths.chatLogPath);
    assert.equal(chat.lines[0]?.who, 'user');
    assert.match(chat.lines[0]?.text ?? '', /\[图片：cat\.png（image\/png，800×600） #att-aaaaaaaa，绝对路径：/u);
    assert.equal(chat.lines[1]?.text, '我看到了');
    assert.equal(readJson(paths.snapshotPath).turn, 1, '图片-only 消息也应提交为第 1 轮');

    const memory = readJson(paths.memoryPath);
    assert.ok(
      memory.entries.some((entry) => typeof entry.text === 'string' && entry.text.includes('[图片：cat.png')),
      '图片-only 用户消息应进入记忆账本',
    );

    const attachmentsDir = join(archive.runtimeDir, 'xinyun', 'attachments');
    const copyPath = join(attachmentsDir, 'files', 'aaaaaaaa.png');
    assert.equal(existsSync(copyPath), true, '附件副本应复制进档案');
    const index = readJson(join(attachmentsDir, 'index.json'));
    assert.equal(index.schema, 'xinyun-attachment-index/v1');
    assert.equal(index.entries.length, 1);
    assert.equal(index.entries[0].copyPath, copyPath);
    assert.equal(index.entries[0].originalPath, sourceFile);
    assert.equal(index.entries[0].kind, 'image');
  } finally {
    t.cleanup();
  }
});
