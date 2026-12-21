import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

import { tempRoot, makeStore, makeMachine, runThrough, dataDir, sampleArchiveInput } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';
import { buildSpeechPrompt, assertNoChatLogInSystem } from '../lib/speech-prompt.js';

async function sealed(input = sampleArchiveInput()) {
  const t = tempRoot('xinyun-prompt-');
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: 'x' });
  await runThrough(machine, archive.archiveId, 'confirm', input);
  return { t, store, archive };
}

test('提示词层稳定：同档案两次生成 stableSystem/stableHash 逐字相同', async () => {
  const { t, archive } = await sealed();
  try {
    const a = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const b = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(a.stableHash, b.stableHash);
    assert.equal(a.stableSystem, b.stableSystem);
    assert.ok(a.stableSystem.length > 0);
    assert.match(a.stableHash, /^[0-9a-f]{64}$/);
  } finally { t.cleanup(); }
});

test('提示词无重复日志：chat-log 变化不影响稳定层，也不进入 system/context', async () => {
  const { t, archive } = await sealed();
  try {
    const before = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const chatPath = xinyunPaths(archive.runtimeDir).chatLogPath;
    const secret = '这句只应出现在 DS H 会话日志里';
    writeFileSync(chatPath, `${JSON.stringify({ schema: 'chat-log/v1', lines: [{ at: 1790000100, who: 'user', text: secret }] })}\n`, 'utf8');
    const after = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });

    assert.equal(after.stableHash, before.stableHash, '稳定层不得随聊天记录变化');
    assert.equal(after.stableSystem, before.stableSystem);
    assert.equal(after.blocks.some((block) => block.id === 'action-log'), false, '不得产生 action-log 块');
    assert.equal(after.dynamicContext.includes(secret), false, '动态上下文不得包含聊天记录原文');
    assert.doesNotThrow(() => assertNoChatLogInSystem(after, [{ text: secret }]));
    assert.ok(after.gaps.some((g) => g.includes('首轮封闭材料')));
  } finally { t.cleanup(); }
});

test('折叠历史归入 memory 语义槽位 memory-log：不产生 action-log、不改变稳定层、只进动态层一次', async () => {
  const { t, archive } = await sealed();
  try {
    const baseline = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(baseline.blocks.some((block) => block.id === 'memory-log' || block.id === 'action-log'), false);
    const logText = '对话开始于 2026-12-20 10:00\n12月20日·上午 ｜ 聊天\n用户：你好\n角色：我在';
    const withLog = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir, logBlock: logText });
    const logs = withLog.blocks.filter((block) => block.id === 'memory-log');
    assert.equal(logs.length, 1, '只保留一个记忆日志块');
    assert.equal(withLog.blocks.some((block) => block.id === 'action-log'), false, '不得再产生 action-log 块');
    assert.equal(logs[0].layer, 'action', 'layered 路径由动作记忆层承载 memory.log');
    assert.equal(logs[0].title, '记忆记录');
    assert.equal(logs[0].text, logText);
    assert.equal(withLog.stableHash, baseline.stableHash, '折叠历史只进动态层，不改稳定前缀');
    assert.equal(withLog.stableSystem, baseline.stableSystem);
    assert.equal(withLog.dynamicContext.split(logText).length - 1, 1, '日志在动态上下文只出现一次');
    const firstRound = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir, firstRound: true, logBlock: logText });
    assert.equal(firstRound.blocks.filter((block) => block.id === 'memory-log').length, 1);
    assert.equal(firstRound.blocks.some((block) => block.id === 'action-log'), false);
  } finally { t.cleanup(); }
});

test('注入实现带出旧 action-log 时收口为单一 memory-log，不制造两套日志', async () => {
  const { t, archive } = await sealed();
  try {
    const prompt = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir }, {
      buildBlocks: async () => ({
        blocks: [
          { id: 'stable-rules', layer: 'stable', title: '行为准则', stability: 100, text: '规则' },
          { id: 'action-log', layer: 'action', title: '记忆记录', stability: 40, text: '旧日志' },
          { id: 'memory-log', layer: 'action', title: '记忆记录', stability: 40, text: '新日志' },
        ],
        gaps: [],
      }),
      buildTurnBase: (blocks) => ({ system: blocks.map((block) => block.text).join('\n'), stablePrefix: '', stableHash: 'hash' }),
    });
    const logs = prompt.blocks.filter((block) => block.id === 'memory-log');
    assert.equal(logs.length, 1);
    assert.equal(prompt.blocks.some((block) => block.id === 'action-log'), false);
  } finally { t.cleanup(); }
});

test('提示词路径纪律：runtimeDir/dataDir 缺省即抛 PROMPT_PATH_INVALID（不猜 cwd）', async () => {
  await assert.rejects(
    () => buildSpeechPrompt({ runtimeDir: '', dataDir }),
    (e) => e.code === 'PROMPT_PATH_INVALID' && e.stage === 'prompt',
  );
});

test('纯适配基线：默认档案 stableHash/dynamicHash 固定基线、dataDir 缺数据件抛 PROMPT_CORE_DATA_MISSING', async () => {
  const { t, archive } = await sealed();
  try {
    const prompt = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(prompt.stableHash, 'afaf8b96669ae10df2517a8e0dda7ce870ee8aa5d3f8b3fa5af0e8055ec8b9bf');
    assert.equal(prompt.dynamicHash, 'sha256:0fb1048551d15ff92aabfa0749f13054612142e1cf3ee2f1745e78ac4792afd9');
    const stateNow = prompt.blocks.find((block) => block.id === 'state-now');
    assert.ok(stateNow);
    assert.match(stateNow.text, /当前感受/u, '表达层应渲染人话「当前感受」');
    assert.equal(stateNow.text.includes('情绪读数（表达层未渲染'), false, '表达层可渲染时不得退回原始数值');
    await assert.rejects(
      () => buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir: t.dir }),
      (e) => e.code === 'PROMPT_CORE_DATA_MISSING' && e.stage === 'prompt',
    );
  } finally { t.cleanup(); }
});

test('M-5 / L-3：首轮无 tools 提示词不承诺「七件工具」，gaps 不重复涌现说明；普通模式工具名仍合法', async () => {
  const { t, archive } = await sealed();
  try {
    const first = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir, firstRound: true });
    assert.equal(first.blocks.some((block) => block.id === 'stable-tools'), false);
    assert.equal(first.stableSystem.includes('七件工具'), false);
    assert.equal(first.stableSystem.includes('你能用的东西'), false);
    assert.equal(first.stableSystem.includes('memory_recall'), false);
    assert.equal(first.stableSystem.includes('memory.recall'), false);
    assert.equal(first.gaps.filter((gap) => gap.includes('期待仅')).length, 0, '涌现是机制说明，不作为缺口噪音');

    const normal = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(normal.blocks.some((block) => block.id === 'stable-tools'), true);
    assert.match(normal.stableSystem, /七件工具/);
    for (const name of ['memory_recall', 'cognition_read', 'diary_read', 'lexicon_query', 'lexicon_remember', 'request_sleep']) {
      assert.equal(normal.stableSystem.includes(name), true, `提示词应含合法工具名 ${name}`);
    }
    for (const legacy of ['memory.recall', 'cognition.read', 'diary.read', 'lexicon.query', 'lexicon.remember', 'request.sleep']) {
      assert.equal(normal.stableSystem.includes(legacy), false, `提示词不得含带点工具名 ${legacy}`);
      assert.equal(normal.dynamicContext.includes(legacy), false, `动态上下文不得含带点工具名 ${legacy}`);
    }
    assert.equal(normal.stableSystem.includes('[[tool]]'), false, '提示词不得含旧 tool 文本块');
    assert.equal(normal.stableSystem.includes('{"'), false, '提示词不得含参数 JSON 示例');
    assert.match(normal.stableSystem, /查说法（lexicon_query）/u);
    assert.match(normal.stableSystem, /记说法（lexicon_remember）/u);

    // 存在提示（prompt-layer-extra）同样只用合法下划线工具名。
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.memoryPath, `${JSON.stringify({
      schema: 'memory-library/v1', entries: [{ id: 'm1', text: '一条记忆' }], atoms: [],
    })}\n`, 'utf8');
    writeFileSync(paths.cognitionSidePath, `${JSON.stringify({
      version: 'cognition-side/v3', notes: [{ id: 'n1', at: 1, text: '一张便签', about: '', pinned: false }],
    })}\n`, 'utf8');
    const hinted = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const hintedText = JSON.stringify(hinted.blocks);
    assert.equal(hintedText.includes('用 memory_recall 按关键词/时间/行为找'), true);
    assert.equal(hintedText.includes('before/after + limit=1'), true);
    assert.equal(hintedText.includes('用 cognition_read 查 notes'), true);
    for (const legacy of ['memory.recall', 'cognition.read', 'diary.read', 'lexicon.query', 'lexicon.remember']) {
      assert.equal(hintedText.includes(legacy), false, `存在提示不得含带点工具名 ${legacy}`);
    }
    assert.equal(normal.gaps.filter((gap) => gap.includes('期待仅')).length, 0, '涌现是机制说明，不作为缺口噪音');

    const explicit = await buildSpeechPrompt({
      runtimeDir: archive.runtimeDir, dataDir, firstRound: true, toolsEnabled: true,
    });
    assert.equal(explicit.blocks.some((block) => block.id === 'stable-tools'), true);
  } finally { t.cleanup(); }
});

test('工具说明走 DSH 原生函数调用：无旧文本块协议，调用无感，自改是同意并接受一种看法', async () => {
  const { t, archive } = await sealed();
  try {
    const normal = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const text = normal.stableSystem;
    const toolsBlock = normal.blocks.find((block) => block.id === 'stable-tools');
    assert.ok(toolsBlock, '普通模式应有 stable-tools 块');
    assert.equal(text.includes('[[tool]]'), false, '提示词不得含旧 [[tool]] 文本块协议');
    assert.equal(text.includes('工具块'), false, '提示词不得提旧工具块协议');
    assert.equal(text.includes('用法：在回复末尾'), false, '不得让模型在回复末尾附工具');
    assert.equal(text.includes('只有确实附上了'), false, '不得以附工具块作为修改生效条件');
    assert.match(text, /宿主以函数的形式提供/u);
    assert.match(text, /直接发起函数调用/u);
    assert.match(text, /不可见/u);
    assert.match(text, /无感/u);
    assert.match(text, /同意并接受/u);
    assert.match(text, /你有一本日记本，一直都在，由你自己管/u);
    assert.match(text, /接不接受由你决定/u);
    assert.match(text, /type=name/u);
    assert.match(text, /type=user_name/u);
    assert.match(text, /名字不是命令/u);
    assert.match(text, /你对自己的一条看法/u);
    assert.match(text, /只有函数调用成功，改变才算真的发生/u);
    for (const name of ['edit_cognition', 'memory_recall', 'cognition_read', 'diary_read', 'lexicon_query', 'lexicon_remember']) {
      assert.equal(text.includes(name), true, `提示词应含合法工具名 ${name}`);
    }
  } finally { t.cleanup(); }
});

test('提示词用户事实：当前有效用户名（cognition 覆盖档案初始值）优先进 state-user', async () => {
  const input = sampleArchiveInput({
    deadArchive: {
      schema: 'dead-archive/v1',
      persona: '名字：小云\n自称：我\n她的生日：2006-03-04\n你的名字：阿明',
      fields: {
        name: '小云', self_claim: '我', birthday: '2006-03-04',
        user_name: '阿明', user_gender: '男', user_birth_month: '2000-05',
      },
    },
  });
  const { t, store, archive } = await sealed(input);
  try {
    const before = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.match(before.blocks.find((block) => block.id === 'state-user').text, /^名字：阿明$/mu);

    const paths = xinyunPaths(archive.runtimeDir);
    const cognition = JSON.parse(readFileSync(paths.cognitionPath, 'utf8'));
    cognition.slots = cognition.slots || {};
    cognition.slots.user = Array.isArray(cognition.slots.user) ? cognition.slots.user : [];
    cognition.slots.user.push({
      id: 'cog-1797509229-0',
      text: '他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。',
      mutability: 'stance',
      basis: [],
    });
    writeFileSync(paths.cognitionPath, `${JSON.stringify(cognition, null, 2)}\n`, 'utf8');

    const after = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const stateUser = after.blocks.find((block) => block.id === 'state-user');
    assert.match(stateUser.text, /^名字：Kaelvin$/mu, '提示词应使用当前有效用户名');
    assert.equal(stateUser.text.includes('名字：阿明'), false);
    assert.match(after.dynamicContext, /名字：Kaelvin/u);
  } finally { t.cleanup(); }
});

test('整体感受已停用：正常提示词保留表达层当前状态，不输出 derived 旧兜底', async () => {
  const { t, archive } = await sealed();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshot = JSON.parse(readFileSync(paths.snapshotPath, 'utf8'));
    snapshot.character.derived = { valence: 0.987, ambivalence: 0.654, arousal: 0.321 };
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

    const prompt = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    const stateNow = prompt.blocks.find((block) => block.id === 'state-now');
    assert.ok(stateNow);
    assert.match(stateNow.text, /当前感受/u, '正常表达层路径仍输出当前感受');
    assert.equal(stateNow.text.includes('整体感受读数'), false, '正常提示词不得出现整体感受旧兜底');
    assert.equal(prompt.dynamicContext.includes('整体感受'), false);
    for (const value of ['0.987', '0.654', '0.321']) {
      assert.equal(prompt.dynamicContext.includes(value), false, `不得输出 derived 读数 ${value}`);
    }
  } finally { t.cleanup(); }
});

test('表达层缺失时不回退 derived：整体感受段不出现，也不发明读数', async () => {
  const { t, archive } = await sealed();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshot = JSON.parse(readFileSync(paths.snapshotPath, 'utf8'));
    delete snapshot.initParams.resting;
    if (snapshot.character !== undefined) delete snapshot.character.emotionResting;
    snapshot.character.derived = { valence: 0.987, ambivalence: 0.654, arousal: 0.321 };
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

    const prompt = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir });
    assert.ok(prompt.gaps.some((gap) => gap.includes('表达层未渲染')), '表达层缺失应如实记 gap');
    assert.equal(prompt.blocks.some((block) => block.text.includes('整体感受')), false, '整体感受段不得出现');
    for (const label of ['正负：', '矛盾：', '激活：']) {
      assert.equal(prompt.dynamicContext.includes(label), false, `不得输出整体感受读数项 ${label}`);
    }
    for (const value of ['0.987', '0.654', '0.321']) {
      assert.equal(prompt.dynamicContext.includes(value), false, `不得回退输出 derived 读数 ${value}`);
    }
  } finally { t.cleanup(); }
});

test('并发两个不同档案提示词生成互不干扰且无 process.chdir 副作用', async () => {
  const inputA = sampleArchiveInput({
    identity: { source: 'test/a', fields: { sex: '女', race: '人类' } },
  });
  const inputB = sampleArchiveInput({
    identity: { source: 'test/b', fields: { sex: '男', race: '精灵' } },
    archive: { blocks: { trait: '冷静寡言', identity: '名字：小雪\n生理性别：男', notice_whitelist: ['安静'], address_terms: ['你', '我', '她'] } },
    draft: {
      classId: 'RLRLRLRL',
      preset: { version: 'test/v1', values: { a: 1 }, pending: [] },
      deadArchive: {
        schema: 'dead-archive/v1',
        persona: '名字：小雪\n自称：我\n她的生日：2007-05-06',
        fields: { name: '小雪', self_claim: '我', birthday: '2007-05-06', user_name: '', user_gender: '', user_birth_month: '' },
      },
      prose: '她住在山里',
    },
  });
  const a = await sealed(inputA);
  const b = await sealed(inputB);
  const originalChdir = process.chdir;
  let chdirCalls = 0;
  const cwdBefore = process.cwd();
  process.chdir = (...args) => {
    chdirCalls += 1;
    return originalChdir.apply(process, args);
  };
  try {
    const [pa, pb, pa2, pb2] = await Promise.all([
      buildSpeechPrompt({ runtimeDir: a.archive.runtimeDir, dataDir }),
      buildSpeechPrompt({ runtimeDir: b.archive.runtimeDir, dataDir }),
      buildSpeechPrompt({ runtimeDir: a.archive.runtimeDir, dataDir }),
      buildSpeechPrompt({ runtimeDir: b.archive.runtimeDir, dataDir }),
    ]);
    assert.equal(chdirCalls, 0, '生成提示词不得调用 process.chdir');
    assert.equal(process.cwd(), cwdBefore, '进程 cwd 不得被改动');
    assert.equal(pa.stableHash, pa2.stableHash);
    assert.equal(pb.stableHash, pb2.stableHash);
    assert.notEqual(pa.stableHash, pb.stableHash, '两份不同档案的稳定层不应混同');
    assert.match(pa.stableSystem, /生理性别：女/);
    assert.match(pb.stableSystem, /生理性别：男/);
    assert.equal(pa.stableSystem.includes('生理性别：男'), false);
    assert.equal(pb.stableSystem.includes('生理性别：女'), false);
    assert.match(pa.stableSystem, /种族：人类/);
    assert.match(pb.stableSystem, /种族：精灵/);
  } finally {
    process.chdir = originalChdir;
    a.t.cleanup();
    b.t.cleanup();
  }
});
