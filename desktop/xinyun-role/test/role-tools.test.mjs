import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createLoopBridge, recordTurnMemory } from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { ROLE_TOOL_NAMES, ROLE_TOOL_GAPS, TOOL_REQUEST_SLEEP, REQUEST_SLEEP_REASON_MAX_CHARS, createRoleToolDefinitions } from '../lib/role-tools.js';
import { sleepWakePath, loadSleepWakeState } from '../lib/sleep-wake.js';
import { tempRoot, makeStore, makeMachine, runThrough, dataDir, readJson } from './_fixtures.mjs';

const readBytes = (file) => readFileSync(file, 'utf8');

/** 假宿主：agent 作用域 tools 服务（按 agent.ctx.get('tools') 隔离）+ sessions/sessionTitle。 */
function makeRoleToolHost() {
  const listeners = new Map();
  const liveSessions = new Map();
  const titles = new Map();
  const toolScopes = new Map();
  const registerCalls = [];
  const disposeCalls = [];
  const renameCalls = [];
  const services = new Map();

  const sessions = {
    get(id) { return liveSessions.get(id) ?? null; },
  };
  const sessionTitle = {
    get(session) {
      const id = session?.id;
      if (!liveSessions.has(id)) return undefined;
      return {
        title: titles.has(id) ? titles.get(id) : '',
        source: titles.has(id) ? 'user' : 'auto',
        pinned: titles.has(id),
      };
    },
    rename(session, title) {
      const id = session?.id;
      renameCalls.push({ sessionId: id, title });
      titles.set(id, title);
      return { title, source: 'user', pinned: true };
    },
  };
  services.set('sessions', sessions);
  services.set('sessionTitle', sessionTitle);

  const ctx = {
    get(name) { return services.has(name) ? services.get(name) : null; },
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

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) {
      await listener(payload);
    }
  }

  function createAgent({ sessionId, cwd, preset = 'xinyun-role', withTools = true, failRegisterOn = null }) {
    const session = {
      id: sessionId,
      header: { id: sessionId, cwd, agentPreset: preset },
      seq: 0,
      events: [],
      append() {},
      deriveMessages() { return []; },
    };
    liveSessions.set(sessionId, session);
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const scopeTools = new Map();
    toolScopes.set(sessionId, scopeTools);

    const toolsService = {
      register(definition) {
        if (failRegisterOn === definition.name) throw new Error(`register failed: ${definition.name}`);
        if (scopeTools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`);
        scopeTools.set(definition.name, definition);
        registerCalls.push({ sessionId, name: definition.name, scope: 'agent' });
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          if (scopeTools.get(definition.name) === definition) scopeTools.delete(definition.name);
          disposeCalls.push({ sessionId, name: definition.name });
        };
      },
      get(name, scope) {
        return scopeTools.get(name);
      },
      schemas(scope) {
        return [...scopeTools.values()].map((definition) => ({ name: definition.name }));
      },
    };

    const sys = {
      section(definition) {
        if (sections.has(definition.name)) throw new Error(`duplicate section ${definition.name}`);
        sections.set(definition.name, definition);
        return () => { if (sections.get(definition.name) === definition) sections.delete(definition.name); };
      },
      context(definition) {
        if (contexts.has(definition.name)) throw new Error(`duplicate context ${definition.name}`);
        contexts.set(definition.name, definition);
        return () => { if (contexts.get(definition.name) === definition) contexts.delete(definition.name); };
      },
    };

    const agentCtx = {
      get(name) {
        if (name === 'tools') return withTools ? toolsService : null;
        if (name === 'systemPrompt') return sys;
        return null;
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

    const agent = {
      id: sessionId,
      session,
      options: { provider: 'fake-provider', model: 'fake-model', agentPreset: preset },
      ctx: agentCtx,
    };
    return { agent, session, hooks: { sections, contexts, preSteps }, tools: scopeTools };
  }

  async function startAgent(options) {
    const created = createAgent(options);
    await emitSerial('agent/created', { agent: created.agent });
    return created;
  }

  async function disposeAgent(created) {
    await emitSerial('agent/disposed', { agent: created.agent });
  }

  return {
    ctx, services, sessions, sessionTitle, titles, renameCalls, toolScopes,
    registerCalls, disposeCalls, createAgent, startAgent, disposeAgent, emitSerial,
  };
}

async function setupSealed(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'arc-role', name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, machine, archive };
}

function makeBridge(host, store, options = {}) {
  const { bridge } = createLoopBridge({
    ctx: host.ctx,
    store,
    dataDir,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
    ...options,
  });
  return bridge;
}

function toolOf(host, sessionId, name) {
  const def = host.toolScopes.get(sessionId)?.get(name);
  assert.ok(def, `缺少已注册工具 ${name}（session=${sessionId}）`);
  return def;
}

async function callTool(definition, args = {}) {
  const value = await definition.execute(args, { signal: new AbortController().signal });
  const rendered = definition.output.render(args, value);
  return { value, rendered };
}

test('角色工具接线：七件按 agent 作用域注册、不污染其它会话、重复绑定不重复注册、disposed/dispose 清理', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-reg-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    const created = await host.startAgent({ sessionId: 'sess-role', cwd: archive.workspacePath });
    assert.deepEqual([...host.toolScopes.get('sess-role').keys()], ROLE_TOOL_NAMES);
    assert.equal(ROLE_TOOL_NAMES.length, 7);
    assert.deepEqual([...ROLE_TOOL_NAMES], ['edit_cognition', 'memory_recall', 'cognition_read', 'diary_read', 'lexicon_query', 'lexicon_remember', 'request_sleep']);
    for (const name of ROLE_TOOL_NAMES) {
      assert.match(name, /^[a-zA-Z0-9_-]+$/u, `DSH 工具名不合法：${name}`);
      assert.equal(name.includes('.'), false, `DSH 工具名不得带点号：${name}`);
    }
    assert.equal(host.registerCalls.length, 7);
    assert.equal(host.registerCalls.every((item) => item.sessionId === 'sess-role' && item.scope === 'agent'), true);
    assert.equal(host.ctx.get('tools'), null, '不得注册到全局 tools 服务（不污染其它 DSH 会话）');

    for (const name of ROLE_TOOL_NAMES) {
      const def = toolOf(host, 'sess-role', name);
      assert.equal(typeof def.description, 'string');
      assert.equal(def.parameters.type, 'object');
      assert.equal(typeof def.output.render, 'function');
      assert.equal(typeof def.execute, 'function');
      assert.ok(def.output.schema && typeof def.output.schema === 'object');
    }

    const inspected = bridge.inspect('sess-role');
    assert.equal(inspected.tools.registered, true);
    assert.deepEqual(inspected.tools.names, [...ROLE_TOOL_NAMES]);
    assert.deepEqual(inspected.tools.expected, [...ROLE_TOOL_NAMES]);
    assert.deepEqual(inspected.tools.gaps, []);
    assert.equal(inspected.stableText.includes('七件工具'), true, '只有真正注册成功才 toolsEnabled:true');
    assert.equal(inspected.stableText.includes('memory_recall'), true);
    assert.equal(inspected.stableText.includes('cognition_read'), true);
    assert.equal(inspected.stableText.includes('diary_read'), true);
    assert.equal(inspected.stableText.includes('lexicon_query'), true);
    assert.equal(inspected.stableText.includes('lexicon_remember'), true);
    assert.equal(inspected.stableText.includes('request_sleep'), true);
    for (const legacy of ['memory.recall', 'cognition.read', 'diary.read', 'lexicon.query', 'lexicon.remember']) {
      assert.equal(inspected.stableText.includes(legacy), false, `提示词不得含带点工具名：${legacy}`);
    }

    // 非角色会话不经 agent/created 接管：作用域里没有任何工具。
    const plain = await host.startAgent({ sessionId: 'sess-plain', cwd: join(t.dir, 'elsewhere'), preset: 'other' });
    assert.equal(plain.tools.size, 0);
    assert.equal(host.registerCalls.length, 7);
    assert.equal(bridge.inspect('sess-plain'), null);

    // 重复 agent/created（同一活跃会话）幂等：不重复注册。
    await host.emitSerial('agent/created', { agent: created.agent });
    assert.equal(host.registerCalls.length, 7);
    assert.deepEqual([...host.toolScopes.get('sess-role').keys()], ROLE_TOOL_NAMES);

    // agent/disposed：全部工具 dispose，作用域清空。
    await host.disposeAgent(created);
    assert.equal(created.tools.size, 0);
    assert.equal(host.disposeCalls.length, 7);
    assert.equal(bridge.inspect('sess-role'), null);

    // 重连（同一 sessionId 再 agent/created）：重新注册且不重复。
    const reopened = await host.startAgent({ sessionId: 'sess-role', cwd: archive.workspacePath });
    assert.deepEqual([...host.toolScopes.get('sess-role').keys()], ROLE_TOOL_NAMES);
    assert.equal(host.registerCalls.length, 14);

    // 桥卸载：清理该 agent 作用域工具。
    bridge.dispose();
    assert.equal(reopened.tools.size, 0);
    assert.equal(host.disposeCalls.length, 14);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('edit_cognition 工具：改名同步标题、写便签、越权拒、先读后写、技术回执、异常回给模型不崩', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-edit-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    await host.startAgent({ sessionId: 'sess-edit', cwd: archive.workspacePath });
    const edit = toolOf(host, 'sess-edit', 'edit_cognition');
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(host.titles.get('sess-edit'), '小云');

    // 改名 ⇒ 落 cognition.json + 立即同步会话标题 + 技术回执（JSON，不写人话）。
    const renamed = await callTool(edit, { type: 'name', action: 'write', text: '蓝安安' });
    assert.equal(renamed.value.ok, true, renamed.value.content);
    assert.equal(renamed.value.reason, null);
    assert.deepEqual(renamed.value.changedFiles, ['cognition.json']);
    const receipt = JSON.parse(renamed.value.content);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.tool, 'edit_cognition');
    assert.equal(receipt.result.name, '蓝安安');
    assert.equal(renamed.rendered[0].text, renamed.value.content);
    assert.equal(host.titles.get('sess-edit'), '蓝安安', '角色改名后会话标题同步');
    assert.equal(host.renameCalls.at(-1).title, '蓝安安');
    assert.equal(readJson(paths.cognitionPath).slots.self.some((row) => row.id === 'name:蓝安安'), true);
    assert.equal(bridge.inspect('sess-edit').titleSync.last?.renamed, true);

    // 写便签 ⇒ 落 cognition-side.json。
    const noteWrite = await callTool(edit, { type: 'note', action: 'write', text: '他说喜欢下雨。', about: 'user' });
    assert.equal(noteWrite.value.ok, true, noteWrite.value.content);
    assert.deepEqual(noteWrite.value.changedFiles, ['cognition-side.json']);
    const noteId = noteWrite.value.result.id;
    assert.equal(typeof noteId, 'string');
    assert.equal(readJson(paths.cognitionSidePath).notes.length, 1);

    // user_name：当他告诉名字时写入 user 槽 cog-user-name（单名/stance），delete 删除该条。
    const userNameWrite = await callTool(edit, { type: 'user_name', action: 'write', text: 'Kaelvin' });
    assert.equal(userNameWrite.value.ok, true, userNameWrite.value.content);
    assert.deepEqual(userNameWrite.value.changedFiles, ['cognition.json']);
    const userNameRow = readJson(paths.cognitionPath).slots.user.find((row) => row.id === 'cog-user-name');
    assert.equal(userNameRow.text, '他的名字：Kaelvin');
    assert.equal(userNameRow.mutability, 'stance');
    const userNameDelete = await callTool(edit, { type: 'user_name', action: 'delete' });
    assert.equal(userNameDelete.value.ok, true, userNameDelete.value.content);
    assert.equal(readJson(paths.cognitionPath).slots.user.some((row) => row.id === 'cog-user-name'), false);
    const userNameSecondDelete = await callTool(edit, { type: 'user_name', action: 'delete' });
    assert.equal(userNameSecondDelete.value.ok, false);
    assert.match(userNameSecondDelete.value.reason, /先读再写/u);

    // 先读后写：没 list 过的 id 直接 edit ⇒ 拒绝且不改盘。
    const sideBefore = readBytes(paths.cognitionSidePath);
    const missingEdit = await callTool(edit, { type: 'note', action: 'edit', id: 'missing-note', text: '乱改' });
    assert.equal(missingEdit.value.ok, false);
    assert.match(missingEdit.value.reason, /先读再写/u);
    assert.deepEqual(missingEdit.value.changedFiles, []);
    assert.equal(readBytes(paths.cognitionSidePath), sideBefore);

    const listed = await callTool(edit, { type: 'note', action: 'list' });
    assert.equal(listed.value.ok, true);
    assert.equal(listed.value.result.notes.some((note) => note.id === noteId), true);
    const edited = await callTool(edit, { type: 'note', action: 'edit', id: noteId, text: '他说喜欢雨夜。', pinned: true });
    assert.equal(edited.value.ok, true, edited.value.content);
    assert.equal(readJson(paths.cognitionSidePath).notes[0].text, '他说喜欢雨夜。');
    assert.equal(readJson(paths.cognitionSidePath).notes[0].pinned, true);

    // 越权拒：memory/identity/objective/relation pin/diary write。
    for (const [args, pattern] of [
      [{ type: 'memory', action: 'write', text: '想改记忆' }, /记忆/u],
      [{ type: 'identity', action: 'write', text: '想改身份' }, /稳定身份/u],
      [{ type: 'objective', action: 'write', text: '想改客观' }, /客观/u],
      [{ type: 'relation', action: 'pin', id: 'x', pinned: true }, /不允许/u],
      [{ type: 'diary', action: 'edit', id: '2026-12-05', text: '改过去' }, /不允许/u],
      [{ type: 'diary', action: 'delete', id: '2026-12-05' }, /不允许/u],
    ]) {
      const denied = await callTool(edit, args);
      assert.equal(denied.value.ok, false, JSON.stringify(args));
      assert.match(denied.value.reason, pattern);
      assert.deepEqual(denied.value.changedFiles, []);
    }

    // 工具执行异常也回给模型（不抛、不关轮次），文档保持原样。
    const originalLock = store.withArchiveLock;
    store.withArchiveLock = async () => { throw new Error('lock boom'); };
    try {
      const failed = await callTool(edit, { type: 'name', action: 'write', text: '不该生效' });
      assert.equal(failed.value.ok, false);
      assert.match(failed.value.content, /lock boom/u);
      assert.equal(JSON.parse(failed.value.content).ok, false);
    } finally {
      store.withArchiveLock = originalLock;
    }
    assert.equal(host.titles.get('sess-edit'), '蓝安安');

    // 删名（name delete）⇒ 会话标题回落档案初始名，同样同步。
    const cleared = await callTool(edit, { type: 'name', action: 'delete' });
    assert.equal(cleared.value.ok, true, cleared.value.content);
    assert.equal(readJson(paths.cognitionPath).slots.self.some((row) => row.id.startsWith('name:')), false);
    assert.equal(host.titles.get('sess-edit'), '小云');
    assert.equal(host.renameCalls.at(-1).title, '小云');
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('memory_recall 工具：只读命中与如实空、空白关键词、3000 字预算超了明说、坏文件失败回模型不崩', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-mem-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    recordTurnMemory({
      runtimeDir: archive.runtimeDir,
      archiveId: archive.archiveId,
      sessionId: 'sess-mem',
      messageId: 'msg-mem-1',
      userMessage: '我叫小明',
      at: 1790000000,
    });
    await host.startAgent({ sessionId: 'sess-mem', cwd: archive.workspacePath });
    const recall = toolOf(host, 'sess-mem', 'memory_recall');

    const before = readBytes(paths.memoryPath);
    const hit = await callTool(recall, { keyword: '我叫什么' });
    assert.equal(hit.value.empty, false);
    assert.equal(hit.value.hits.length, 1);
    assert.equal(hit.value.hits[0].text, '我叫小明');
    assert.equal(typeof hit.value.hits[0].id, 'string');
    assert.equal(typeof hit.value.hits[0].meta, 'object');
    assert.equal(hit.value.emptyReason, null);
    assert.equal(hit.value.code, null);
    assert.equal(hit.value.content.includes('我叫小明'), true);
    assert.equal(hit.rendered[0].text, hit.value.content);
    assert.equal(readBytes(paths.memoryPath), before, 'memory_recall 只读');

    const miss = await callTool(recall, { keyword: '你喜欢什么颜色' });
    assert.equal(miss.value.empty, true);
    assert.deepEqual(miss.value.hits, []);
    assert.equal(typeof miss.value.emptyReason, 'string');
    assert.equal(miss.value.code, 'no-hits');
    assert.match(miss.value.content, /没有相关内容/u);
    assert.equal(readBytes(paths.memoryPath), before, '0 命中也不写盘、不补位');

    const blank = await callTool(recall, { keyword: '   ' });
    assert.equal(blank.value.empty, true);
    assert.equal(blank.value.code, 'query-empty');
    assert.match(blank.value.content, /没有相关内容/u);

    // 预算：5 条长文本命中，回执 ≤3000 字并明说还有几条没展开。
    const longText = `我叫小明${'啊'.repeat(700)}`;
    writeFileSync(paths.memoryPath, `${JSON.stringify({
      schema: 'memory-library/v1',
      entries: Array.from({ length: 5 }, (_, i) => ({ id: `m-${String(i + 1)}`, text: longText })),
      atoms: [],
    }, null, 2)}\n`, 'utf8');
    const bounded = await callTool(recall, { keyword: '我叫什么' });
    assert.equal(bounded.value.empty, false);
    assert.equal(bounded.value.hits.length, 5);
    assert.equal([...bounded.value.content].length <= 3000, true, `回执超预算：${[...bounded.value.content].length}`);
    assert.equal(bounded.value.truncated, true);
    assert.match(bounded.value.content, /还有 \d+ 条这次没展开/u);

    // 坏记忆库：失败回给模型（不抛）。
    writeFileSync(paths.memoryPath, '{bad json', 'utf8');
    const broken = await callTool(recall, { keyword: '我叫什么' });
    assert.equal(broken.value.empty, true);
    assert.deepEqual(broken.value.hits, []);
    assert.equal(broken.value.code, 'retrieval-error');
    assert.match(broken.value.emptyReason, /记忆检索失败/u);
    assert.match(broken.value.content, /没有相关内容/u);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('cognition_read 工具：读 cognition.json + notes、多值/省略/非法 part、如实空、不含 work、只读', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-cog-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    await host.startAgent({ sessionId: 'sess-cog', cwd: archive.workspacePath });
    const readCog = toolOf(host, 'sess-cog', 'cognition_read');
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.cognitionPath, `${JSON.stringify({
      schema: 'cognition-store/v1',
      slots: {
        self: [{ id: 's1', text: '我温柔' }, { id: 's2', text: '我喜欢雨' }],
        user: [{ id: 'u1', text: '他喜欢下雨' }],
        world: [{ id: 'w1', text: '世界很美' }],
      },
    }, null, 2)}\n`, 'utf8');
    writeFileSync(paths.cognitionSidePath, `${JSON.stringify({
      version: 'cognition-side/v3',
      notes: [
        { id: 'n1', at: 11, text: '便签一', about: '', pinned: false },
        { id: 'n2', at: 12, text: '置顶便签', about: '', pinned: true },
      ],
    }, null, 2)}\n`, 'utf8');
    const cogBefore = readBytes(paths.cognitionPath);
    const sideBefore = readBytes(paths.cognitionSidePath);

    const all = await callTool(readCog, {});
    assert.equal(all.value.empty, false);
    assert.equal(all.value.part, '全部');
    assert.equal(all.value.view.self, '我温柔；我喜欢雨');
    assert.equal(all.value.view.aboutHim, '他喜欢下雨');
    assert.equal(all.value.view.notes.length, 2);
    assert.equal(all.value.view.notes[0].id, 'n2', '置顶在前');
    assert.equal(all.value.view.notes[0].pinned, true);
    assert.equal('work' in all.value.view, false, '不含 work 字段');
    assert.equal(JSON.parse(all.value.content).work, undefined);

    const notesOnly = await callTool(readCog, { part: 'notes' });
    assert.equal(notesOnly.value.empty, false);
    assert.deepEqual(Object.keys(notesOnly.value.view).sort(), ['notes']);
    assert.equal(notesOnly.value.view.notes.length, 2);

    const multi = await callTool(readCog, { part: ['self', 'about-him'] });
    assert.equal(multi.value.empty, false);
    assert.deepEqual(Object.keys(multi.value.view).sort(), ['aboutHim', 'self']);
    assert.equal(multi.value.view.self, '我温柔；我喜欢雨');
    assert.equal(multi.value.view.aboutHim, '他喜欢下雨');
    assert.equal('work' in multi.value.view, false);

    const worldOnly = await callTool(readCog, { part: 'world' });
    assert.equal(worldOnly.value.empty, false);
    assert.equal(worldOnly.value.view.world, '世界很美');

    const badPart = await callTool(readCog, { part: 'bogus' });
    assert.equal(badPart.value.empty, true);
    assert.match(badPart.value.content, /part 只认/u);

    assert.equal(readBytes(paths.cognitionPath), cogBefore, 'cognition_read 只读');
    assert.equal(readBytes(paths.cognitionSidePath), sideBefore, 'cognition_read 只读');

    // 如实空：空认知槽 + 缺便签文件 ⇒ 空，不编一句，不含 work。
    writeFileSync(paths.cognitionPath, `${JSON.stringify({ schema: 'cognition-store/v1', slots: {} }, null, 2)}\n`, 'utf8');
    rmSync(paths.cognitionSidePath, { force: true });
    const empty = await callTool(readCog, {});
    assert.equal(empty.value.empty, true);
    assert.equal(empty.value.view.self, null);
    assert.equal(empty.value.view.aboutHim, null);
    assert.deepEqual(empty.value.view.notes, []);
    assert.match(empty.value.emptyReason, /如实空/u);
    assert.equal('work' in empty.value.view, false);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('diary_read 工具：缺目录诚实空；有文件时按 from/to/keyword 只读返回且不吐内部路径', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-diary-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    await host.startAgent({ sessionId: 'sess-diary', cwd: archive.workspacePath });
    const readDiary = toolOf(host, 'sess-diary', 'diary_read');
    const runtimeDir = store.runtimeDirOf(archive.archiveId);
    assert.equal(ROLE_TOOL_GAPS.some((gap) => gap.includes('diary')), false, '日记链已接入，不再登记缺口');

    const missing = await callTool(readDiary, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(missing.value.empty, true);
    assert.deepEqual(missing.value.entries, []);
    assert.deepEqual(missing.value.hits, []);
    assert.equal(missing.value.code, 'library-empty');
    assert.match(missing.value.emptyReason, /日记本还是空的/u);
    assert.match(missing.value.content, /没找到/u);
    assert.equal(missing.value.truncated, false);
    assert.equal(existsSync(join(runtimeDir, 'diary')), false, '只读不伪造日记目录/文件');

    const badDate = await callTool(readDiary, { from: '2026/12/01' });
    assert.equal(badDate.value.empty, true);
    assert.equal(badDate.value.code, 'query-invalid');
    const noQuery = await callTool(readDiary, {});
    assert.equal(noQuery.value.empty, true);
    assert.equal(noQuery.value.code, 'query-empty');

    // 预置文件（只读）：存在时诚实读取，不改写，回执不含内部路径。
    const diaryDir = join(runtimeDir, 'diary');
    mkdirSync(diaryDir, { recursive: true });
    const diaryFile = join(diaryDir, '2026-12-05.md');
    writeFileSync(diaryFile, '# 2026-12-05\n\n## 09:30\n今天下雨了。\n', 'utf8');
    const before = readBytes(diaryFile);
    const hit = await callTool(readDiary, { keyword: '下雨' });
    assert.equal(hit.value.empty, false);
    assert.deepEqual(hit.value.entries, [{ date: '2026-12-05', text: '## 09:30\n今天下雨了。' }]);
    assert.equal(hit.value.hits.length, 1);
    assert.equal(hit.value.content.includes(runtimeDir), false, '回执不得含内部路径');
    assert.equal(hit.value.emptyReason, null);
    assert.equal(readBytes(diaryFile), before, 'diary_read 只读');
    const range = await callTool(readDiary, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(range.value.empty, false);
    assert.equal(range.value.entries.length, 1);
    const miss = await callTool(readDiary, { from: '2027-01-01', to: '2027-12-31' });
    assert.equal(miss.value.empty, true);
    assert.equal(miss.value.code, 'no-hits');
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('tools 服务缺席/注册失败：不抛、记 gap、提示词保持 toolsEnabled:false，已注册工具回滚清理', async () => {
  {
    const { t, store, archive } = await setupSealed('xinyun-role-tools-missing-');
    const host = makeRoleToolHost();
    const bridge = makeBridge(host, store);
    try {
      await host.startAgent({ sessionId: 'sess-no-tools', cwd: archive.workspacePath, withTools: false });
      const inspected = bridge.inspect('sess-no-tools');
      assert.equal(inspected.bound, true, 'tools 缺席不阻断 agent/created');
      assert.equal(inspected.tools.registered, false);
      assert.deepEqual(inspected.tools.names, []);
      assert.equal(inspected.tools.gaps.some((gap) => gap.includes('tools 服务缺席')), true);
      assert.equal(inspected.stableText.includes('七件工具'), false);
      assert.equal(inspected.stableText.includes('memory_recall'), false);
      assert.equal(inspected.stableText.includes('生理性别：女'), true);
      assert.equal(host.registerCalls.length, 0);
    } finally {
      bridge.dispose();
      t.cleanup();
    }
  }
  {
    const { t, store, archive } = await setupSealed('xinyun-role-tools-regfail-');
    const host = makeRoleToolHost();
    const bridge = makeBridge(host, store);
    try {
      await host.startAgent({ sessionId: 'sess-reg-fail', cwd: archive.workspacePath, failRegisterOn: 'cognition_read' });
      const inspected = bridge.inspect('sess-reg-fail');
      assert.equal(inspected.bound, true, '注册中途失败不阻断 agent/created');
      assert.equal(inspected.tools.registered, false);
      assert.deepEqual(inspected.tools.names, []);
      assert.equal(inspected.tools.gaps.some((gap) => gap.includes('注册角色工具 cognition_read 失败')), true);
      assert.equal(inspected.stableText.includes('七件工具'), false);
      assert.equal(host.toolScopes.get('sess-reg-fail').size, 0, '已注册的工具被回滚清理');
      assert.deepEqual(host.disposeCalls.map((item) => item.name).sort(), ['edit_cognition', 'memory_recall']);
    } finally {
      bridge.dispose();
      t.cleanup();
    }
  }
});

test('request_sleep 工具：当前绑定下调 requestSleep 进入 asleep、已 asleep 幂等、参数校验脱敏截断、不改快照', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-sleep-');
  const host = makeRoleToolHost();
  const bridge = makeBridge(host, store);
  try {
    await host.startAgent({ sessionId: 'sess-sleep', cwd: archive.workspacePath });
    const tool = toolOf(host, 'sess-sleep', TOOL_REQUEST_SLEEP);
    const runtimeDir = archive.runtimeDir;
    const paths = xinyunPaths(runtimeDir);
    const snapshotBefore = readBytes(paths.snapshotPath);
    const sleepFile = sleepWakePath(runtimeDir);
    assert.equal(tool.parameters.properties.reason.maxLength, REQUEST_SLEEP_REASON_MAX_CHARS);
    assert.equal(tool.parameters.required, undefined);

    // 非法参数：结构化失败、不创建睡眠状态文件。
    for (const bad of [123, true, ['困'], { text: '困' }, '', '   ']) {
      const rejected = await callTool(tool, { reason: bad });
      assert.equal(rejected.value.ok, false, JSON.stringify(bad));
      assert.equal(rejected.value.status, 'error');
      assert.equal(rejected.value.code, 'INVALID_REASON');
      assert.equal(rejected.value.changed, false);
      assert.equal(existsSync(sleepFile), false, '非法参数不得写盘');
      assert.equal(rejected.rendered[0].text, rejected.value.content);
    }

    // 首次调用：长文本 + 内部路径/密钥样式 ⇒ 截断并脱敏后进入 asleep。
    const longReason = `困了 C:\\Users\\secret\\profile.json ${'啊'.repeat(160)} api_key=sk-supersecret123`;
    const first = await callTool(tool, { reason: longReason });
    assert.equal(first.value.ok, true, first.value.content);
    assert.equal(first.value.tool, 'request_sleep');
    assert.equal(first.value.status, 'asleep');
    assert.equal(first.value.phase, 'asleep');
    assert.equal(first.value.sleeping, true);
    assert.equal(first.value.duplicate, false);
    assert.equal(first.value.duplicateReason, null);
    assert.equal(first.value.changed, true);
    assert.equal(first.value.written, true);
    assert.equal(first.value.requestedBy, 'character');
    assert.equal(first.value.reason, null);
    assert.equal(first.value.code, null);
    assert.equal(typeof first.value.requestReason, 'string');
    assert.equal([...first.value.requestReason].length <= REQUEST_SLEEP_REASON_MAX_CHARS, true);
    assert.equal(first.value.requestReason.includes('内部路径'), true);
    assert.equal(first.value.requestReason.includes('C:\\\\Users'), false);
    assert.equal(first.value.requestReason.includes('secret'), false);
    assert.equal(first.value.requestReason.includes('sk-supersecret'), false);
    assert.equal(first.value.content.includes(runtimeDir), false);
    assert.equal(first.value.content.includes(t.dir), false);
    assert.equal(first.rendered[0].text, first.value.content);
    assert.match(first.value.content, /睡着/u);

    assert.equal(existsSync(sleepFile), true);
    const loaded = loadSleepWakeState({ runtimeDir });
    assert.equal(loaded.state.phase, 'asleep');
    assert.equal(loaded.state.sleeping, true);
    assert.equal(loaded.state.events.length, 1);
    assert.equal(loaded.state.events[0].type, 'sleep');
    assert.equal(loaded.state.events[0].requestedBy, 'character');
    assert.equal(loaded.state.events[0].reason, first.value.requestReason);
    assert.equal(loaded.state.events[0].at, 1790000000);
    assert.equal(readBytes(paths.snapshotPath), snapshotBefore, '工具不得改 snapshot');

    // 已 asleep 再请求：幂等、不重复事件/不重写文件。
    const sleepBytes = readBytes(sleepFile);
    const second = await callTool(tool, { reason: '再睡一下' });
    assert.equal(second.value.ok, true);
    assert.equal(second.value.status, 'already-asleep');
    assert.equal(second.value.phase, 'asleep');
    assert.equal(second.value.sleeping, true);
    assert.equal(second.value.duplicate, true);
    assert.equal(second.value.duplicateReason, 'already-asleep');
    assert.equal(second.value.changed, false);
    assert.equal(second.value.written, false);
    assert.equal(second.value.requestReason, '再睡一下');
    assert.equal(second.value.requestedBy, 'character');
    assert.match(second.value.content, /已经睡着/u);
    assert.equal(readBytes(sleepFile), sleepBytes, '幂等不重写状态文件');
    assert.equal(loadSleepWakeState({ runtimeDir }).state.events.length, 1);
    assert.equal(readBytes(paths.snapshotPath), snapshotBefore, '幂等请求也不得改 snapshot');

    // 省略 reason 也合法（已 asleep 仍幂等）。
    const noReason = await callTool(tool, {});
    assert.equal(noReason.value.ok, true);
    assert.equal(noReason.value.status, 'already-asleep');
    assert.equal(noReason.value.requestReason, null);
    assert.equal(noReason.value.duplicate, true);

    // 坏睡眠文件：结构化失败、不覆盖、不泄漏内部路径。
    const corruptBytes = '{"schema": broken';
    writeFileSync(sleepFile, corruptBytes, 'utf8');
    const corrupt = await callTool(tool, { reason: '困' });
    assert.equal(corrupt.value.ok, false);
    assert.equal(corrupt.value.status, 'error');
    assert.equal(corrupt.value.code, 'FILE_CORRUPT');
    assert.equal(corrupt.value.changed, false);
    assert.equal(corrupt.value.written, false);
    assert.match(corrupt.value.content, /没能入睡/u);
    assert.equal(corrupt.value.content.includes(runtimeDir), false);
    assert.equal(corrupt.value.content.includes(t.dir), false);
    assert.equal(readBytes(sleepFile), corruptBytes, '坏文件不被覆盖');
    assert.equal(readBytes(paths.snapshotPath), snapshotBefore);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('request_sleep 工具：无绑定/无 runtimeDir/已释放状态结构化失败且不写盘', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-sleep-unbound-');
  const runtimeDir = archive.runtimeDir;
  const sleepFile = sleepWakePath(runtimeDir);
  const make = (extra = {}) => createRoleToolDefinitions({
    store,
    archiveId: archive.archiveId,
    sessionId: 'sess-unbound',
    dataDir,
    nowSeconds: () => 1790000000,
    ...extra,
  }).find((def) => def.name === TOOL_REQUEST_SLEEP);
  try {
    const noGetter = make();
    const noGetterResult = await callTool(noGetter, { reason: '困' });
    assert.equal(noGetterResult.value.ok, false);
    assert.equal(noGetterResult.value.status, 'error');
    assert.equal(noGetterResult.value.code, 'STATE_UNBOUND');
    assert.match(noGetterResult.value.content, /没能入睡/u);

    const nullState = make({ getBoundState: () => null });
    assert.equal((await callTool(nullState, {})).value.code, 'STATE_UNBOUND');

    const noBinding = make({ getBoundState: () => ({ archiveId: archive.archiveId, sessionId: 'sess-unbound', runtimeDir, binding: null }) });
    const noBindingResult = await callTool(noBinding, {});
    assert.equal(noBindingResult.value.ok, false);
    assert.equal(noBindingResult.value.code, 'STATE_UNBOUND');

    const noRuntimeDir = make({ getBoundState: () => ({ archiveId: archive.archiveId, sessionId: 'sess-unbound', runtimeDir: '   ', binding: {} }) });
    const noRuntimeDirResult = await callTool(noRuntimeDir, {});
    assert.equal(noRuntimeDirResult.value.ok, false);
    assert.equal(noRuntimeDirResult.value.code, 'RUNTIME_DIR_MISSING');
    assert.match(noRuntimeDirResult.value.content, /runtimeDir/u);

    const released = make({ getBoundState: () => ({ archiveId: archive.archiveId, sessionId: 'sess-unbound', runtimeDir, binding: {}, released: true }) });
    const releasedResult = await callTool(released, {});
    assert.equal(releasedResult.value.ok, false);
    assert.equal(releasedResult.value.code, 'STATE_UNBOUND');

    const wrongArchive = make({ getBoundState: () => ({ archiveId: 'other-archive', sessionId: 'sess-unbound', runtimeDir, binding: {} }) });
    const wrongArchiveResult = await callTool(wrongArchive, {});
    assert.equal(wrongArchiveResult.value.ok, false);
    assert.equal(wrongArchiveResult.value.code, 'STATE_UNBOUND');

    assert.equal(existsSync(sleepFile), false, '结构化失败不得创建睡眠状态文件');
    for (const result of [noGetterResult, noBindingResult, noRuntimeDirResult, releasedResult, wrongArchiveResult]) {
      assert.equal(result.value.content.includes(runtimeDir), false);
      assert.equal(result.value.content.includes(t.dir), false);
    }
  } finally {
    t.cleanup();
  }
});

test('role-tools 定义构造失败/非法 args 由工具回给模型不抛（纯定义自检）', async () => {
  const { t, store, archive } = await setupSealed('xinyun-role-tools-pure-');
  try {
    const defs = createRoleToolDefinitions({
      store,
      archiveId: archive.archiveId,
      sessionId: 'sess-pure',
      dataDir,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    assert.deepEqual(defs.map((def) => def.name), [...ROLE_TOOL_NAMES]);
    const [edit, recall, cog, diary, lexiconQuery, lexiconRemember, requestSleep] = defs;
    for (const [def, args] of [[edit, undefined], [recall, undefined], [cog, undefined], [diary, undefined], [lexiconQuery, undefined], [lexiconRemember, undefined], [requestSleep, undefined]]) {
      const value = await def.execute(args);
      assert.equal(typeof value.content, 'string');
      assert.equal(def.output.render(args, value)[0].text, value.content);
    }
    assert.deepEqual(lexiconQuery.parameters.required, ['说法']);
    assert.deepEqual(lexiconRemember.parameters.required, ['说法', '读法', '强弱']);
    assert.deepEqual(lexiconRemember.parameters.properties.强弱.enum, ['strong', 'weak']);
    assert.match(lexiconQuery.description, /查说法/u);
    assert.match(lexiconRemember.description, /同一个说法再记一次/u);
    assert.equal(TOOL_REQUEST_SLEEP, 'request_sleep');
    assert.match(requestSleep.description, /请求入睡/u);
    assert.equal(requestSleep.parameters.type, 'object');
    assert.deepEqual(Object.keys(requestSleep.parameters.properties), ['reason']);
    assert.equal(requestSleep.parameters.required, undefined, 'reason 是可选参数');
    assert.equal(requestSleep.parameters.properties.reason.type, 'string');
    assert.equal(requestSleep.parameters.properties.reason.maxLength, REQUEST_SLEEP_REASON_MAX_CHARS);
    const noState = await requestSleep.execute(undefined);
    assert.equal(noState.ok, false);
    assert.equal(noState.status, 'error');
    assert.equal(noState.code, 'STATE_UNBOUND');
    assert.equal(typeof noState.content, 'string');
    const [editDef, , , ] = defs;
    assert.match(editDef.description, /同意并接受/u, 'edit_cognition 描述应表达同意并接受');
    assert.match(editDef.description, /接不接受由你决定/u);
    assert.equal(editDef.description.includes('重命名'), false, '描述不得是机械重命名口吻');
    const typeDesc = editDef.parameters.properties.type.description;
    const actionDesc = editDef.parameters.properties.action.description;
    const textDesc = editDef.parameters.properties.text.description;
    assert.equal(editDef.parameters.properties.type.enum.includes('user_name'), true, 'schema enum 应有 user_name');
    assert.match(editDef.description, /user_name/u);
    assert.match(editDef.description, /名字不是命令/u);
    assert.match(typeDesc, /你对自己的看法/u);
    assert.match(typeDesc, /你对自己名字的看法/u);
    assert.match(typeDesc, /他名字/u);
    assert.match(typeDesc, /名字不是命令/u);
    assert.match(textDesc, /接受下来/u);
    assert.match(textDesc, /属于自己的名字/u);
    assert.match(textDesc, /user_name/u);
    assert.match(textDesc, /他告诉你的名字/u);
    assert.equal(actionDesc.includes('动作'), false, 'action 描述不能只有机械的「动作」');
    assert.match(actionDesc, /写下你接受的看法/u);
    assert.throws(() => createRoleToolDefinitions({ store, archiveId: '', dataDir }), /archiveId/u);
    assert.throws(() => createRoleToolDefinitions({ archiveId: 'a', dataDir }), /ArchiveStore/u);
  } finally {
    t.cleanup();
  }
});
