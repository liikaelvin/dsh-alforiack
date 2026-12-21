import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  archiveAttachmentBlocks,
  findArchiveAttachments,
  pruneArchiveAttachments,
  readAttachmentIndex,
} from '../lib/attachment-store.js';
import { createAttachmentToolDefinition } from '../lib/attachment-tools.js';

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'xinyun-attachment-store-'));
}

test('附件归档：复制进档案、保存绝对路径、按短 id 查询', () => {
  const root = tempDir();
  try {
    const runtimeDir = join(root, 'runtime');
    const source = join(root, 'note.txt');
    writeFileSync(source, 'hello attachment', 'utf8');
    const block = {
      type: 'file',
      attachment: {
        attachmentId: `sha256:${'b'.repeat(64)}`,
        bytes: 16,
        name: 'note.txt',
      },
    };
    const saved = archiveAttachmentBlocks({
      runtimeDir,
      content: [block],
      attachments: { fileHostPath: () => source },
      at: 1000,
      messageId: 'm1',
      turn: 1,
    });
    const copyPath = join(runtimeDir, 'xinyun', 'attachments', 'files', 'bbbbbbbb.txt');
    assert.equal(saved.paths.get('bbbbbbbb'), copyPath);
    assert.equal(existsSync(copyPath), true);
    assert.equal(readFileSync(copyPath, 'utf8'), 'hello attachment');

    const index = readAttachmentIndex(runtimeDir);
    assert.equal(index.entries.length, 1);
    assert.equal(index.entries[0].id, `sha256:${'b'.repeat(64)}`);
    assert.equal(index.entries[0].copyPath, copyPath);
    assert.equal(index.entries[0].originalPath, source);
    assert.equal(index.entries[0].firstAt, 1000);

    const matches = findArchiveAttachments({ runtimeDir, id: '#att-bbbbbbbb' });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].copyExists, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('附件窗口：超过保留期只删副本，保留索引与路径字符串', () => {
  const root = tempDir();
  try {
    const runtimeDir = join(root, 'runtime');
    const source = join(root, 'note.txt');
    writeFileSync(source, 'hello attachment', 'utf8');
    archiveAttachmentBlocks({
      runtimeDir,
      content: [{
        type: 'file',
        attachment: { attachmentId: `sha256:${'b'.repeat(64)}`, bytes: 16, name: 'note.txt' },
      }],
      attachments: { fileHostPath: () => source },
      at: 1000,
    });
    const copyPath = join(runtimeDir, 'xinyun', 'attachments', 'files', 'bbbbbbbb.txt');
    assert.equal(existsSync(copyPath), true);

    const pruned = pruneArchiveAttachments({ runtimeDir, nowSeconds: 1000 + 31 * 86400, retentionDays: 30 });
    assert.equal(pruned.deleted, 1);
    assert.equal(existsSync(copyPath), false);
    const index = readAttachmentIndex(runtimeDir);
    assert.equal(index.entries.length, 1, '条目保留');
    assert.equal(index.entries[0].copyPath, copyPath, '路径字符串保留');
    assert.equal(Number.isFinite(index.entries[0].copyDeletedAt), true, '记录副本删除时间');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('attachment_read：文本文件可读节选，副本删除后仍返回路径与说明', async () => {
  const root = tempDir();
  try {
    const runtimeDir = join(root, 'runtime');
    const source = join(root, 'note.txt');
    writeFileSync(source, 'hello attachment', 'utf8');
    archiveAttachmentBlocks({
      runtimeDir,
      content: [{
        type: 'file',
        attachment: { attachmentId: `sha256:${'b'.repeat(64)}`, bytes: 16, name: 'note.txt' },
      }],
      attachments: { fileHostPath: () => source },
      at: 1000,
    });
    const tool = createAttachmentToolDefinition({ runtimeDir, ctx: { get: () => null } });
    const read = await tool.execute({ id: '#att-bbbbbbbb' });
    assert.equal(read.ok, true);
    assert.match(read.content, /hello attachment/u);
    assert.match(read.content, /副本路径：/u);

    pruneArchiveAttachments({ runtimeDir, nowSeconds: 1000 + 31 * 86400, retentionDays: 30 });
    const after = await tool.execute({ id: '#att-bbbbbbbb' });
    assert.equal(after.ok, true);
    assert.match(after.content, /副本已删除/u);
    assert.match(after.content, /原始路径：/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
