import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createRoleToolDefinitions, ROLE_TOOL_NAMES, TOOL_REQUEST_SLEEP } from '../lib/role-tools.js';
import {
  COGNITION_KINDS,
  LEXICON_QUERY_TOOL,
  LEXICON_REMEMBER_TOOL,
  queryArchiveLexicon,
  rememberArchiveLexicon,
} from '../lib/lexicon-tools.js';
import { buildSpeechPrompt } from '../lib/speech-prompt.js';
import { tempRoot, dataDir as realDataDir } from './_fixtures.mjs';

const readBytes = (file) => readFileSync(file, 'utf8');

function makeFixture({ seedEntries = [], writeSeed = true } = {}) {
  const t = tempRoot('xinyun-lexicon-');
  const runtimeDir = join(t.dir, 'runtime');
  const dataDir = join(t.dir, 'data');
  mkdirSync(runtimeDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  const seedFile = join(dataDir, 'cognition-seed.json');
  if (writeSeed) {
    writeFileSync(seedFile, `${JSON.stringify({ schema: 'cognition-seed/v1', entries: seedEntries }, null, 2)}\n`, 'utf8');
  }
  const tableFile = join(runtimeDir, 'cognition-lexicon.json');
  const store = { runtimeDirOf: () => runtimeDir };
  let now = 1790000000;
  const definitions = createRoleToolDefinitions({
    store,
    archiveId: 'arc-lex',
    sessionId: 'sess-lex',
    dataDir,
    nowSeconds: () => now,
  });
  const query = definitions.find((def) => def.name === LEXICON_QUERY_TOOL);
  const remember = definitions.find((def) => def.name === LEXICON_REMEMBER_TOOL);
  return {
    t,
    runtimeDir,
    dataDir,
    seedFile,
    tableFile,
    definitions,
    query,
    remember,
    setNow: (value) => { now = value; },
    readTable: () => JSON.parse(readFileSync(tableFile, 'utf8')),
  };
}

async function callTool(definition, args = {}) {
  const value = await definition.execute(args, { signal: new AbortController().signal });
  const rendered = definition.output.render(args, value);
  assert.equal(rendered[0].text, value.content, 'render 只输出人话回执');
  return { value, rendered };
}

const seedExample = Object.freeze({
  id: 'lex|yyds',
  kind: '热梗',
  read: '永远的神',
  tags: [],
  triggers: [{ form: 'yyds', strength: 'strong' }],
  effect: { style: '永远的神' },
  source: 'owner',
  writtenAt: 1,
});

test('lexicon 两件工具：DSH ASCII 名与 schema 形状（原入参：说法/读法/强弱/类别/audience）', () => {
  const fx = makeFixture();
  try {
    assert.equal(ROLE_TOOL_NAMES.length, 7);
    assert.deepEqual([...ROLE_TOOL_NAMES], [
      'edit_cognition', 'memory_recall', 'cognition_read', 'diary_read',
      LEXICON_QUERY_TOOL, LEXICON_REMEMBER_TOOL, TOOL_REQUEST_SLEEP,
    ]);
    for (const name of ROLE_TOOL_NAMES) {
      assert.match(name, /^[a-zA-Z0-9_-]+$/u, `DSH 工具名不合法：${name}`);
      assert.equal(name.includes('.'), false, `DSH 工具名不得带点号：${name}`);
    }
    assert.deepEqual(fx.definitions.map((def) => def.name), [...ROLE_TOOL_NAMES]);
    for (const def of [fx.query, fx.remember]) {
      assert.equal(typeof def.description, 'string');
      assert.equal(def.description.length > 0, true);
      assert.equal(def.parameters.type, 'object');
      assert.equal(typeof def.execute, 'function');
      assert.equal(typeof def.output.render, 'function');
      assert.equal(typeof def.output.schema, 'object');
    }

    assert.deepEqual(fx.query.parameters.required, ['说法']);
    assert.deepEqual(Object.keys(fx.query.parameters.properties).sort(), ['audience', '说法'].sort());
    assert.equal(fx.query.parameters.properties.说法.type, 'string');
    assert.equal(fx.query.parameters.properties.audience.type, 'string');

    assert.deepEqual(fx.remember.parameters.required, ['说法', '读法', '强弱']);
    assert.deepEqual(Object.keys(fx.remember.parameters.properties).sort(), ['audience', '强弱', '类别', '说法', '读法'].sort());
    assert.deepEqual(fx.remember.parameters.properties.强弱.enum, ['strong', 'weak']);
    assert.deepEqual(fx.remember.parameters.properties.类别.enum, [...COGNITION_KINDS]);
    for (const key of ['说法', '读法', '强弱', '类别', 'audience']) {
      assert.equal(typeof fx.remember.parameters.properties[key].description, 'string');
      assert.ok(fx.remember.parameters.properties[key].description.length > 0);
    }
    assert.match(fx.query.description, /查说法/u);
    assert.match(fx.remember.description, /同一个说法再记一次/u);
  } finally {
    fx.t.cleanup();
  }
});

test('查说法/记说法：未命中如实空；记住新增命中、同说法覆盖、写回读与唯一表；JSON 回执人话无路径', async () => {
  const fx = makeFixture();
  try {
    const missBefore = await callTool(fx.query, { 说法: '今晚月色真美' });
    assert.equal(missBefore.value.ok, true);
    assert.equal(missBefore.value.empty, true);
    assert.deepEqual(missBefore.value.hits, []);
    assert.match(missBefore.value.emptyReason, /三级检索全不中/u);
    assert.match(missBefore.value.content, /查不到/u);
    assert.match(missBefore.value.content, /今晚月色真美/u);
    assert.equal(existsSync(fx.tableFile), false, '只查不建表、不写盘');

    const created = await callTool(fx.remember, {
      说法: '今晚月色真美',
      读法: '想你了',
      强弱: 'strong',
      类别: '典故/文学',
    });
    assert.equal(created.value.ok, true, created.value.content);
    assert.equal(created.value.id, 'lex|今晚月色真美');
    assert.equal(created.value.overwritten, false);
    assert.equal(created.value.reason, null);
    assert.match(created.value.content, /记下了「今晚月色真美」/u);
    assert.match(created.value.content, /读法是「想你了」/u);
    assert.equal(created.value.content.includes(fx.runtimeDir), false, '回执不得含内部路径');
    assert.equal(created.value.content.includes(fx.dataDir), false, '回执不得含内部路径');
    assert.match(created.value.content, /典故\/文学/u);

    assert.equal(existsSync(fx.tableFile), true);
    const table1 = fx.readTable();
    assert.equal(table1.schema, 'cognition-lexicon/v1');
    assert.equal(table1.entries.length, 1);
    assert.equal(table1.entries[0].id, 'lex|今晚月色真美');
    assert.equal(table1.entries[0].kind, '典故/文学');
    assert.equal(table1.entries[0].read, '想你了');
    assert.equal(table1.entries[0].effect.style, '想你了');
    assert.equal(table1.entries[0].writtenAt, 1790000000);
    assert.deepEqual(readdirSync(fx.runtimeDir).sort(), ['cognition-lexicon.json', 'memory.json'], '只写说法表与动作留痕');
    const lexiconMemory = JSON.parse(readFileSync(join(fx.runtimeDir, 'memory.json'), 'utf8'));
    assert.equal(lexiconMemory.entries.some((entry) => entry.id === 'act-lexicon-1790000000' && entry.text === '记下了一个说法。'), true);
    assert.equal(JSON.stringify(lexiconMemory).includes('今晚月色真美'), false, '说法内容不进记忆');
    assert.equal(readBytes(fx.seedFile).includes('"entries": []'), true, 'seed 只读不改');

    const hit = await callTool(fx.query, { 说法: '今晚月色真美' });
    assert.equal(hit.value.ok, true);
    assert.equal(hit.value.empty, false);
    assert.equal(hit.value.hits.length, 1);
    assert.equal(hit.value.hits[0].kind, '典故/文学');
    assert.equal(hit.value.hits[0].read, '想你了');
    assert.equal(hit.value.hits[0].strength, 'strong');
    assert.equal(hit.value.hits[0].form, '今晚月色真美');
    assert.equal(hit.value.hits[0].validity, 'none');
    assert.equal(hit.value.hits[0].validUntil, null);
    assert.match(hit.value.content, /「今晚月色真美」你认得/u);
    assert.match(hit.value.content, /强/u);
    assert.match(hit.value.content, /读法是「想你了」/u);
    assert.equal(hit.value.content.includes(fx.runtimeDir), false);

    // 同说法再记一次（省略类别 ⇒ 沿用旧条目类别），覆盖旧条目且不并存；时间用注入时钟。
    fx.setNow(1790000010);
    const overwritten = await callTool(fx.remember, {
      说法: '今晚月色真美',
      读法: '其实是想你了',
      强弱: 'weak',
    });
    assert.equal(overwritten.value.ok, true, overwritten.value.content);
    assert.equal(overwritten.value.id, 'lex|今晚月色真美');
    assert.equal(overwritten.value.overwritten, true);
    assert.match(overwritten.value.content, /改好了「今晚月色真美」/u);
    assert.match(overwritten.value.content, /弱/u);
    const table2 = fx.readTable();
    assert.equal(table2.entries.length, 1, '同 key 覆盖，不并存');
    assert.equal(table2.entries[0].kind, '典故/文学', '省略类别沿用原条目');
    assert.equal(table2.entries[0].read, '其实是想你了');
    assert.equal(table2.entries[0].triggers[0].strength, 'weak');
    assert.equal(table2.entries[0].writtenAt, 1790000010);
    assert.equal(overwritten.value.id, table2.entries[0].id);
  } finally {
    fx.t.cleanup();
  }
});

test('记说法校验拒绝：非法类别/非法强弱/空字段/私密约定；拒绝不建表不写盘', async () => {
  const fx = makeFixture();
  try {
    const cases = [
      [{ 说法: '不存在的说法', 读法: '随便', 强弱: 'strong', 类别: '不存在类' }, 'kind-unknown', /不在八类里/u],
      [{ 说法: '太强了', 读法: '随便', 强弱: 'medium', 类别: '热梗' }, 'strength-invalid', /strong.*weak/u],
      [{ 说法: '新说法', 读法: '随便', 强弱: 'strong' }, 'kind-required', /哪一类/u],
      [{ 说法: '暗号', 读法: '去吃饭', 强弱: 'strong', 类别: '私人约定' }, 'audience-required', /audience/u],
      [{ 说法: '普通说法', 读法: '随便', 强弱: 'strong', 类别: '热梗', audience: '他' }, 'audience-not-allowed', /不是私人约定/u],
      [{ 说法: '   ', 读法: '随便', 强弱: 'strong', 类别: '热梗' }, 'target-empty', /说法是空的/u],
      [{ 说法: '空读法', 读法: '  ', 强弱: 'strong', 类别: '热梗' }, 'read-empty', /读法是空的/u],
    ];
    for (const [args, reason, pattern] of cases) {
      const rejected = await callTool(fx.remember, args);
      assert.equal(rejected.value.ok, false, JSON.stringify(args));
      assert.equal(rejected.value.reason, reason, JSON.stringify(args));
      assert.equal(rejected.value.id, null);
      assert.equal(rejected.value.overwritten, false);
      assert.match(rejected.value.content, pattern);
      assert.equal(rejected.value.content.includes(fx.runtimeDir), false);
      assert.equal(existsSync(fx.tableFile), false, `拒绝不写盘：${reason}`);
    }

    // 表已在时被拒绝也不动盘。
    const okWrite = await callTool(fx.remember, {
      说法: '暗号', 读法: '去吃饭', 强弱: 'strong', 类别: '私人约定', audience: '他',
    });
    assert.equal(okWrite.value.ok, true, okWrite.value.content);
    const bytesBefore = readBytes(fx.tableFile);
    const rejectedAfter = await callTool(fx.remember, {
      说法: '暗号', 读法: '换一个', 强弱: 'strong', 类别: '私人约定',
    });
    assert.equal(rejectedAfter.value.ok, false);
    assert.equal(rejectedAfter.value.reason, 'audience-required');
    assert.equal(readBytes(fx.tableFile), bytesBefore, '拒绝不改已有表');
  } finally {
    fx.t.cleanup();
  }
});

test('私人约定 audience：不匹配/不给 audience 查不到，匹配才命中；回执不吐内部条目 id', async () => {
  const fx = makeFixture();
  try {
    const write = await callTool(fx.remember, {
      说法: '咱俩暗号',
      读法: '该去吃饭了',
      强弱: 'strong',
      类别: '私人约定',
      audience: '他',
    });
    assert.equal(write.value.ok, true, write.value.content);
    assert.match(write.value.content, /私人约定/u);
    assert.match(write.value.content, /只对「他」成立/u);
    assert.equal(fx.readTable().entries[0].privateWith, '他');

    const noAudience = await callTool(fx.query, { 说法: '咱俩暗号' });
    assert.equal(noAudience.value.ok, true);
    assert.equal(noAudience.value.empty, true);
    assert.deepEqual(noAudience.value.hits, []);
    assert.match(noAudience.value.emptyReason, /私人约定/u);
    assert.equal(noAudience.value.emptyReason.includes('lex|'), false, '不暴露内部条目 id');
    assert.equal(noAudience.value.content.includes('lex|'), false);

    const wrongAudience = await callTool(fx.query, { 说法: '咱俩暗号', audience: '别人' });
    assert.equal(wrongAudience.value.empty, true);
    assert.deepEqual(wrongAudience.value.hits, []);
    assert.match(wrongAudience.value.emptyReason, /私人约定/u);

    const matched = await callTool(fx.query, { 说法: '咱俩暗号', audience: '他' });
    assert.equal(matched.value.empty, false);
    assert.equal(matched.value.hits.length, 1);
    assert.equal(matched.value.hits[0].kind, '私人约定');
    assert.equal(matched.value.hits[0].privateWith, '他');
    assert.equal(matched.value.hits[0].read, '该去吃饭了');
    assert.match(matched.value.content, /私人约定/u);
    assert.match(matched.value.content, /只对「他」成立/u);
  } finally {
    fx.t.cleanup();
  }
});

test('seed：表不在时读 dataDir/cognition-seed.json；首次记说法把 seed 与新条目一并落唯一表', async () => {
  const fx = makeFixture({ seedEntries: [seedExample] });
  try {
    const fromSeed = await callTool(fx.query, { 说法: 'yyds' });
    assert.equal(fromSeed.value.empty, false, fromSeed.value.content);
    assert.equal(fromSeed.value.hits[0].kind, '热梗');
    assert.equal(fromSeed.value.hits[0].read, '永远的神');
    assert.equal(existsSync(fx.tableFile), false, '只读 seed 不建表');

    const write = await callTool(fx.remember, {
      说法: '破防了', 读法: '有点绷不住', 强弱: 'weak', 类别: '热梗',
    });
    assert.equal(write.value.ok, true, write.value.content);
    const table = fx.readTable();
    assert.equal(table.entries.length, 2, 'seed 条目与新条目同层落表');
    assert.deepEqual(table.entries.map((entry) => entry.id).sort(), ['lex|yyds', 'lex|破防了']);
    const afterSeed = await callTool(fx.query, { 说法: 'yyds' });
    assert.equal(afterSeed.value.empty, false);
    assert.equal(afterSeed.value.hits[0].read, '永远的神');
    const afterNew = await callTool(fx.query, { 说法: '破防了' });
    assert.equal(afterNew.value.empty, false);
    assert.equal(afterNew.value.hits[0].read, '有点绷不住');
  } finally {
    fx.t.cleanup();
  }
});

test('失败可见：缺 seed/坏 seed/坏表/坏条目 fail-visible，坏表不被覆盖；表在时缺 seed 仍可用', async () => {
  // 缺 seed 且无表
  {
    const fx = makeFixture({ writeSeed: false });
    try {
      const q = await callTool(fx.query, { 说法: '随便' });
      assert.equal(q.value.ok, false);
      assert.equal(q.value.empty, true);
      assert.deepEqual(q.value.hits, []);
      assert.match(q.value.emptyReason, /出生自带的语言经验|seed/u);
      assert.equal(q.value.content.includes(fx.runtimeDir), false);
      assert.equal(q.value.content.includes(fx.dataDir), false);

      const r = await callTool(fx.remember, { 说法: '随便', 读法: '随便', 强弱: 'weak', 类别: '热梗' });
      assert.equal(r.value.ok, false);
      assert.equal(r.value.reason, 'store-error');
      assert.match(r.value.content, /没记下/u);
      assert.match(r.value.content, /出生自带的语言经验|seed/u);
      assert.equal(r.value.content.includes(fx.dataDir), false);
      assert.equal(existsSync(fx.tableFile), false, '缺 seed 不建表');
    } finally {
      fx.t.cleanup();
    }
  }
  // 坏 seed 且无表
  {
    const fx = makeFixture({ writeSeed: false });
    try {
      writeFileSync(fx.seedFile, '{bad json', 'utf8');
      const q = await callTool(fx.query, { 说法: '随便' });
      assert.equal(q.value.ok, false);
      assert.match(q.value.emptyReason, /解析不了|读不到/u);
      assert.equal(q.value.content.includes(fx.dataDir), false);
      const r = await callTool(fx.remember, { 说法: '随便', 读法: '随便', 强弱: 'weak', 类别: '热梗' });
      assert.equal(r.value.ok, false);
      assert.match(r.value.content, /解析不了|读不到/u);
      assert.equal(existsSync(fx.tableFile), false, '坏 seed 不建表');
    } finally {
      fx.t.cleanup();
    }
  }
  // 坏表（JSON 坏 / 条目校验失败）：查失败、记失败且原字节保持
  for (const badContent of [
    '{bad json',
    JSON.stringify({
      schema: 'cognition-lexicon/v1',
      entries: [{
        id: 'lex|坏', kind: '热梗', read: '坏', tags: [],
        triggers: [{ form: '坏', strength: 'medium' }],
        effect: { style: '坏' }, source: 'model', writtenAt: 1,
      }],
    }, null, 2),
  ]) {
    const fx = makeFixture();
    try {
      writeFileSync(fx.tableFile, badContent, 'utf8');
      const before = readBytes(fx.tableFile);
      const q = await callTool(fx.query, { 说法: '坏' });
      assert.equal(q.value.ok, false);
      assert.equal(q.value.empty, true);
      assert.equal(q.value.content.includes(fx.runtimeDir), false);
      const r = await callTool(fx.remember, { 说法: '新说法', 读法: '新读法', 强弱: 'strong', 类别: '热梗' });
      assert.equal(r.value.ok, false);
      assert.equal(r.value.reason, 'store-error');
      assert.match(r.value.content, /没记下/u);
      assert.equal(r.value.content.includes(fx.runtimeDir), false);
      assert.equal(readBytes(fx.tableFile), before, '坏表不得被覆盖/改写');
    } finally {
      fx.t.cleanup();
    }
  }
  // 表在时缺 seed：读/写均以表为唯一真值
  {
    const fx = makeFixture();
    try {
      const ok = await callTool(fx.remember, { 说法: '先记', 读法: '先写', 强弱: 'strong', 类别: '热梗' });
      assert.equal(ok.value.ok, true);
      rmSync(fx.seedFile, { force: true });
      const hit = await callTool(fx.query, { 说法: '先记' });
      assert.equal(hit.value.ok, true);
      assert.equal(hit.value.empty, false);
      const again = await callTool(fx.remember, { 说法: '先记', 读法: '再改', 强弱: 'weak' });
      assert.equal(again.value.ok, true, again.value.content);
      assert.equal(again.value.overwritten, true);
      assert.equal(fx.readTable().entries.length, 1);
    } finally {
      fx.t.cleanup();
    }
  }
});

test('存储薄适配显式路径：queryArchiveLexicon/rememberArchiveLexicon 需显式 runtimeDir/dataDir/now', async () => {
  const fx = makeFixture();
  try {
    assert.throws(() => queryArchiveLexicon({ dataDir: fx.dataDir, 说法: 'x' }), /runtimeDir/u);
    assert.throws(() => queryArchiveLexicon({ runtimeDir: fx.runtimeDir, 说法: 'x' }), /dataDir/u);
    assert.throws(() => rememberArchiveLexicon({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, 说法: 'x' }), /now/u);
    assert.equal(existsSync(fx.tableFile), false);
  } finally {
    fx.t.cleanup();
  }
});

test('提示词自然包含两件说法工具，不泄漏旧工具块/参数 JSON/带点工具名', async () => {
  const t = tempRoot('xinyun-lexicon-prompt-');
  try {
    const runtimeDir = join(t.dir, 'runtime');
    mkdirSync(runtimeDir, { recursive: true });
    const prompt = await buildSpeechPrompt({ runtimeDir, dataDir: realDataDir, nowSeconds: 1790000000 });
    const text = prompt.stableSystem;
    assert.match(text, /七件工具/u);
    assert.match(text, /查说法（lexicon_query）/u);
    assert.match(text, /记说法（lexicon_remember）/u);
    assert.match(text, /请求入睡（request_sleep）/u);
    assert.match(text, /查不到就是没有/u);
    assert.match(text, /同一个说法再记一次/u);
    for (const leaked of ['[[tool]]', '{"', 'lexicon.query', 'lexicon.remember', 'lexiconQuery', 'lexiconRemember', 'request.sleep']) {
      assert.equal(text.includes(leaked), false, `提示词不得泄漏：${leaked}`);
    }
    assert.equal(text.includes('四件工具'), false);
  } finally {
    t.cleanup();
  }
});
