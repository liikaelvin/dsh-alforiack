import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createDecipheriv } from 'node:crypto';

import { executeArchiveSelfEdit } from '../lib/self-edit-store.js';
import { createRoleToolDefinitions, TOOL_DIARY_READ } from '../lib/role-tools.js';
import { writeDiaryEntry, queryDiary } from '../lib/diary-store.js';
import { tempRoot, makeStore, makeMachine, runThrough, dataDir } from './_fixtures.mjs';

async function setupSealed(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'arc-diary', name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive, runtimeDir: store.runtimeDirOf(archive.archiveId) };
}

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

const callDiary = (text) => ({ tool: 'edit_cognition', args: { type: 'diary', action: 'write', text } });

test('日记写入：只追加到 <runtimeDir>/diary/<YYYY-MM-DD>.md（上海时区），当天多次追加成多段、无第二存储', async () => {
  const { t, store, archive, runtimeDir } = await setupSealed('xinyun-diary-write-');
  try {
    // UTC 2026-12-16 16:05 = 上海 2026-12-17 00:05（日键跨日按上海时区）
    const at1 = Date.UTC(2026, 11, 16, 16, 5, 0) / 1000;
    const at2 = Date.UTC(2026, 11, 16, 17, 30, 0) / 1000;
    const first = await executeArchiveSelfEdit(store, archive.archiveId, callDiary('第一段\n第二行'), { at: at1 });
    assert.equal(first.ok, true, first.reason);
    assert.equal(first.changed.diary, true);
    assert.equal(first.result.type, 'diary');
    assert.equal(first.result.action, 'write');
    assert.equal(first.result.date, '2026-12-17');
    assert.deepEqual(first.changedFiles, ['diary/2026-12-17.md']);

    const diaryDir = join(runtimeDir, 'diary');
    const file = join(diaryDir, '2026-12-17.md');
    assert.equal(existsSync(file), true);
    const afterFirst = readFileSync(file, 'utf8');
    assert.match(afterFirst, /^# 2026-12-17\n/u);
    assert.equal(afterFirst.includes('## 00:05'), true);
    assert.equal(afterFirst.includes('第一段\n第二行'), true);

    const second = await executeArchiveSelfEdit(store, archive.archiveId, callDiary('第二段'), { at: at2 });
    assert.equal(second.ok, true, second.reason);
    assert.equal(second.result.date, '2026-12-17');
    const afterSecond = readFileSync(file, 'utf8');
    assert.equal(afterSecond.startsWith(afterFirst), true, '只追加：已有内容一字不改');
    assert.equal((afterSecond.match(/^# 2026-12-17$/gmu) ?? []).length, 1, '当天只有一个日期标题');
    assert.equal(afterSecond.includes('## 01:30'), true);
    assert.equal(afterSecond.includes('第二段'), true);
    assert.equal(afterSecond.indexOf('## 00:05') < afterSecond.indexOf('## 01:30'), true);

    // 空文本拒且不写盘；纯写口同样拒空、缺 at、缺显式 runtimeDir。
    const beforeEmpty = readFileSync(file, 'utf8');
    for (const text of ['', '   \n\t']) {
      const denied = await executeArchiveSelfEdit(store, archive.archiveId, callDiary(text), { at: at2 });
      assert.equal(denied.ok, false);
      assert.match(denied.reason, /空|缺 text/u);
      assert.deepEqual(denied.changedFiles, []);
    }
    assert.equal(readFileSync(file, 'utf8'), beforeEmpty);
    assert.equal(writeDiaryEntry({ runtimeDir, text: '  ', at: at1 }).ok, false);
    assert.equal(writeDiaryEntry({ runtimeDir, text: '有字', at: undefined }).ok, false);
    assert.equal(writeDiaryEntry({ runtimeDir: '', text: '有字', at: at1 }).ok, false);

    // 过去日记不可改/删：权限表 diary 只有 write；edit/delete/pin/list 一律拒，正文原样。
    for (const action of ['edit', 'delete']) {
      const denied = await executeArchiveSelfEdit(store, archive.archiveId, {
        tool: 'edit_cognition',
        args: { type: 'diary', action, id: '2026-12-17', text: '篡改过去' },
      }, { at: at2 });
      assert.equal(denied.ok, false);
      assert.match(denied.reason, /不允许/u);
      assert.deepEqual(denied.changedFiles, []);
    }
    assert.equal(readFileSync(file, 'utf8'), beforeEmpty);

    // 越权类型仍拒（记忆不在可改范围）。
    const memoryDenied = await executeArchiveSelfEdit(store, archive.archiveId, {
      tool: 'edit_cognition', args: { type: 'memory', action: 'write', text: '改记忆' },
    }, { at: at2 });
    assert.equal(memoryDenied.ok, false);

    // 不写第二存储：临时根里只有档案内这一篇日记，未在 cwd 建 app/runtime/diary。
    const mdFiles = listFiles(t.dir).filter((rel) => rel.endsWith('.md'));
    assert.deepEqual(mdFiles, ['archives/arc-diary/app/runtime/diary/2026-12-17.md']);
    assert.equal(existsSync(join(t.dir, 'app', 'runtime', 'diary')), false);
  } finally {
    t.cleanup();
  }
});

test('diary_read 工具：真实读取复用 searchDiary；from/to/keyword、无目录/无命中诚实空、预算截断、不含内部路径', async () => {
  const { t, store, archive, runtimeDir } = await setupSealed('xinyun-diary-read-');
  try {
    const dayAt = (y, m, d, hh) => Date.UTC(y, m - 1, d, hh - 8, 0, 0) / 1000;
    const tool = createRoleToolDefinitions({
      store,
      archiveId: archive.archiveId,
      runtimeDir,
      dataDir,
      nowSeconds: () => dayAt(2026, 12, 17, 12),
    }).find((def) => def.name === TOOL_DIARY_READ);
    assert.ok(tool, '应有 diary_read 工具');

    // 无目录：诚实空 + 原因，不创建目录。
    const noDir = await tool.execute({ from: '2026-12-01', to: '2026-12-31' });
    assert.equal(noDir.empty, true);
    assert.deepEqual(noDir.entries, []);
    assert.equal(noDir.code, 'library-empty');
    assert.match(noDir.emptyReason, /日记本还是空的/u);
    assert.match(noDir.content, /没找到/u);
    assert.equal(existsSync(join(runtimeDir, 'diary')), false);

    // 写入三天。
    await executeArchiveSelfEdit(store, archive.archiveId, callDiary('今天看了海。'), { at: dayAt(2026, 12, 15, 10) });
    await executeArchiveSelfEdit(store, archive.archiveId, callDiary('海风很大，想他。'), { at: dayAt(2026, 12, 16, 11) });
    await executeArchiveSelfEdit(store, archive.archiveId, callDiary('普通的一天。'), { at: dayAt(2026, 12, 17, 12) });

    const before = listFiles(t.dir).map((rel) => [rel, readFileSync(join(t.dir, rel), 'utf8')]);

    // keyword：复用 searchDiary 折叠子串匹配。
    const kw = await tool.execute({ keyword: '海' });
    assert.equal(kw.empty, false);
    assert.deepEqual(kw.entries.map((entry) => entry.date), ['2026-12-15', '2026-12-16']);
    assert.equal(kw.hits.length, 2);
    assert.equal(kw.code, null);
    assert.equal(kw.truncated, false);
    assert.equal(kw.content.includes('今天看了海'), true);
    assert.equal(kw.content.includes(runtimeDir), false, '回执不含内部路径');
    assert.equal(kw.content.includes('diary/'), false, '回执不含内部存储路径');

    // from/to 区间。
    const range = await tool.execute({ from: '2026-12-16', to: '2026-12-17' });
    assert.equal(range.empty, false);
    assert.deepEqual(range.entries.map((entry) => entry.date), ['2026-12-16', '2026-12-17']);
    assert.equal(range.content.includes(runtimeDir), false);

    // from + keyword 组合。
    const combo = await tool.execute({ from: '2026-12-16', keyword: '海' });
    assert.deepEqual(combo.entries.map((entry) => entry.date), ['2026-12-16']);

    // 无命中 / 空条件 / 非法日期。
    const miss = await tool.execute({ keyword: '不存在的事' });
    assert.equal(miss.empty, true);
    assert.equal(miss.code, 'no-hits');
    assert.match(miss.content, /没找到/u);
    assert.equal(miss.emptyReason.includes(runtimeDir), false);
    const noQuery = await tool.execute({});
    assert.equal(noQuery.empty, true);
    assert.equal(noQuery.code, 'query-empty');
    const badDate = await tool.execute({ from: '2026/12/01' });
    assert.equal(badDate.empty, true);
    assert.equal(badDate.code, 'query-invalid');

    // 只读：全部查询不改变档案任何文件。
    const after = listFiles(t.dir).map((rel) => [rel, readFileSync(join(t.dir, rel), 'utf8')]);
    assert.deepEqual(after, before, 'diary_read 只读');

    // 预算/截断：5 篇长日记命中，回执 ≤3000 字且明说还有几条没展开。
    const longText = `长${'啊'.repeat(900)}`;
    for (let i = 1; i <= 5; i += 1) {
      const written = await executeArchiveSelfEdit(store, archive.archiveId, callDiary(longText), {
        at: dayAt(2026, 12, 1 + i, 9),
      });
      assert.equal(written.ok, true, written.reason);
    }
    const bounded = await tool.execute({ keyword: '长' });
    assert.equal(bounded.empty, false);
    assert.equal(bounded.hits.length, 5);
    assert.equal(bounded.truncated, true);
    assert.equal([...bounded.content].length <= 3000, true, `回执超预算：${[...bounded.content].length}`);
    assert.match(bounded.content, /还有 \d+ 条这次没展开/u);
  } finally {
    t.cleanup();
  }
});

test('手动日记写前备份：每次写入追加一条加密 write 全文快照，vault.log 无明文', async () => {
  const { t, runtimeDir } = await setupSealed('xinyun-diary-vault-');
  try {
    const at1 = Date.UTC(2026, 11, 16, 16, 5, 0) / 1000;
    const at2 = Date.UTC(2026, 11, 16, 17, 30, 0) / 1000;
    const first = writeDiaryEntry({ runtimeDir, text: '第一段', at: at1 });
    assert.equal(first.ok, true, first.reason);
    const afterFirst = readFileSync(join(runtimeDir, 'diary', '2026-12-17.md'), 'utf8');
    const second = writeDiaryEntry({ runtimeDir, text: '第二段', at: at2 });
    assert.equal(second.ok, true, second.reason);
    const afterSecond = readFileSync(join(runtimeDir, 'diary', '2026-12-17.md'), 'utf8');

    const vaultDir = join(runtimeDir, '.vault');
    const init = JSON.parse(readFileSync(join(vaultDir, 'vault-init.log'), 'utf8'));
    const key = Buffer.from(init.keyHex, 'hex');
    const rawVault = readFileSync(join(vaultDir, 'vault.log'), 'utf8');
    assert.equal(rawVault.includes('第一段') || rawVault.includes('第二段'), false, '备份文件不得含明文');
    const records = rawVault.trim().split('\n').filter(Boolean).map((line) => {
      const row = JSON.parse(line);
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(row.n, 'hex'));
      decipher.setAuthTag(Buffer.from(row.t, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(row.c, 'base64')), decipher.final()]).toString('utf8');
      return JSON.parse(plain);
    });
    assert.equal(records.length, 2);
    assert.equal(records[0].event, 'write');
    assert.equal(records[0].dayKey, '2026-12-17');
    assert.equal(records[0].actor, 'system');
    assert.equal(records[0].content, afterFirst);
    assert.equal(records[1].content, afterSecond);
    assert.equal(records[1].content.startsWith(afterFirst), true, '第二次备份是写后的当天全文');
  } finally {
    t.cleanup();
  }
});

test('日记坏存储 fail-visible：读口错误如实返回 retrieval-error，原因不回吐内部路径', async () => {
  const { t, runtimeDir } = await setupSealed('xinyun-diary-bad-');
  try {
    // 把 diary 落点占成普通文件（坏存储），readDiarySource 的 readdir 会抛 ⇒ 如实失败回执。
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(join(runtimeDir, 'diary'), 'not a directory', 'utf8');
    const outcome = queryDiary(runtimeDir, { keyword: '海' });
    assert.equal(outcome.empty, true);
    assert.equal(outcome.code, 'retrieval-error');
    assert.match(outcome.emptyReason, /读取日记失败/u);
    assert.equal(outcome.emptyReason.includes(runtimeDir), false, '错误原因不吐内部路径');
  } finally {
    t.cleanup();
  }
});
