/**
 * lib/attachment-store.js —— 把用户消息里的图片/文件复制进档案，并维护带窗口的附件索引。
 *
 * 目录：<runtimeDir>/xinyun/attachments/
 *  - index.json：每条附件记录（绝对 copyPath、originalPath、时间、消息/轮次）
 *  - files/<shortId>.<ext>：档案内副本
 *
 * 窗口策略：副本按 lastSeenAt 计算保留期（默认 30 天，由 LoopBridge 注入）。过期只删副本、
 * 保留条目与路径字符串（copyDeletedAt 记时间），所以她的记忆仍知道“当时有一张图/一个文件、路径在哪”。
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, resolve } from 'node:path';

import { NODE_IO, readJsonFile, writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { shortAttachmentIdOf } from './content-projection.js';

export const ATTACHMENT_INDEX_SCHEMA = 'xinyun-attachment-index/v1';
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

export function attachmentDirOf(runtimeDir) {
  return join(runtimeDir, 'xinyun', 'attachments');
}

export function attachmentIndexPathOf(runtimeDir) {
  return join(attachmentDirOf(runtimeDir), 'index.json');
}

function filesDirOf(runtimeDir) {
  return join(attachmentDirOf(runtimeDir), 'files');
}

export function readAttachmentIndex(runtimeDir, io = NODE_IO) {
  const raw = readJsonFile(attachmentIndexPathOf(runtimeDir), io);
  if (raw === null) return { schema: ATTACHMENT_INDEX_SCHEMA, entries: [] };
  if (!isRecord(raw) || !Array.isArray(raw.entries)) {
    throw new Error('附件索引损坏（缺 entries 数组）');
  }
  return { schema: ATTACHMENT_INDEX_SCHEMA, entries: raw.entries.filter(isRecord) };
}

function writeAttachmentIndex(runtimeDir, index, io = NODE_IO) {
  mkdirSync(attachmentDirOf(runtimeDir), { recursive: true });
  writeJsonAtomic(attachmentIndexPathOf(runtimeDir), { schema: ATTACHMENT_INDEX_SCHEMA, entries: index.entries }, io);
}

export function hasArchiveAttachments(runtimeDir, io = NODE_IO) {
  try {
    return readAttachmentIndex(runtimeDir, io).entries.length > 0;
  } catch {
    return false;
  }
}

function fullAttachmentIdOf(block) {
  const ref = isRecord(block.attachment) ? block.attachment : block;
  if (isNonEmptyText(ref.attachmentId)) return ref.attachmentId.trim();
  return `sha256:${createHash('sha256').update(JSON.stringify(ref)).digest('hex')}`;
}

function extensionOf(block) {
  const ref = isRecord(block.attachment) ? block.attachment : block;
  if (block.type === 'image') {
    switch (ref.mediaType) {
      case 'image/png': return '.png';
      case 'image/jpeg': return '.jpg';
      case 'image/webp': return '.webp';
      case 'image/gif': return '.gif';
      default: return '.img';
    }
  }
  const name = typeof ref.name === 'string' ? ref.name : '';
  const ext = extname(name).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/u.test(ext) ? ext : '.bin';
}

function hostPathOf(attachments, block) {
  if (attachments === null || attachments === undefined) return null;
  const ref = isRecord(block.attachment) ? block.attachment : block;
  try {
    const path = block.type === 'image'
      ? (typeof attachments.imageHostPath === 'function' ? attachments.imageHostPath(ref) : undefined)
      : (typeof attachments.fileHostPath === 'function' ? attachments.fileHostPath(ref) : undefined);
    return isNonEmptyText(path) ? resolve(path) : null;
  } catch {
    return null;
  }
}

function safeAbsolute(path) {
  return isNonEmptyText(path) && isAbsolute(path) ? resolve(path) : null;
}

/**
 * 归档一条用户消息里的所有 image/file 块。返回 {entries, paths}；paths 为 shortId -> 绝对副本路径。
 * 不抛会吞掉可恢复的复制失败，但索引损坏会抛（由调用方记录 gap）。
 */
export function archiveAttachmentBlocks(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') throw new Error('archiveAttachmentBlocks 需要 runtimeDir');
  const io = input.io ?? NODE_IO;
  const content = Array.isArray(input.content) ? input.content : [];
  const blocks = content.filter((block) => isRecord(block) && (block.type === 'image' || block.type === 'file'));
  const index = readAttachmentIndex(runtimeDir, io);
  const now = Number.isFinite(input.at) ? Math.floor(input.at) : Math.floor(Date.now() / 1000);
  const paths = new Map();
  if (blocks.length === 0) return { entries: [], paths };

  mkdirSync(filesDirOf(runtimeDir), { recursive: true });
  const byId = new Map(index.entries.map((entry) => [entry.id, entry]));
  const touched = [];
  for (const block of blocks) {
    const ref = isRecord(block.attachment) ? block.attachment : block;
    const id = fullAttachmentIdOf(block);
    const shortId = shortAttachmentIdOf(id);
    const existing = byId.get(id) ?? null;
    const copyPath = existing && isNonEmptyText(existing.copyPath)
      ? resolve(existing.copyPath)
      : resolve(join(filesDirOf(runtimeDir), `${shortId}${extensionOf(block)}`));
    const originalPath = hostPathOf(input.attachments, block) ?? safeAbsolute(ref.path) ?? null;

    let copied = existsSync(copyPath);
    if (!copied && originalPath !== null && existsSync(originalPath)) {
      try {
        copyFileSync(originalPath, copyPath);
        copied = true;
      } catch { copied = false; }
    }

    const entry = existing ?? {
      id,
      shortId,
      kind: block.type,
      name: isNonEmptyText(ref.name) ? ref.name.trim() : (block.type === 'image' ? '图片' : '文件'),
      mediaType: isNonEmptyText(ref.mediaType) ? ref.mediaType.trim() : '',
      bytes: Number.isFinite(ref.bytes) ? ref.bytes : null,
      width: Number.isFinite(ref.width) ? ref.width : null,
      height: Number.isFinite(ref.height) ? ref.height : null,
      firstAt: now,
      lastAt: now,
      messageId: isNonEmptyText(input.messageId) ? input.messageId.trim() : null,
      turn: Number.isInteger(input.turn) ? input.turn : null,
      originalPath,
      copyPath,
      copyStoredAt: copied ? now : null,
      copyDeletedAt: null,
    };
    entry.lastAt = now;
    if (isNonEmptyText(input.messageId)) entry.messageId = input.messageId.trim();
    if (Number.isInteger(input.turn)) entry.turn = input.turn;
    if (originalPath !== null && entry.originalPath !== originalPath) entry.originalPath = originalPath;
    if (copyPath !== entry.copyPath) entry.copyPath = copyPath;
    if (copied && entry.copyStoredAt === null) entry.copyStoredAt = now;
    if (copied && entry.copyDeletedAt !== null) entry.copyDeletedAt = null;
    byId.set(id, entry);
    touched.push(entry);
    // 记忆里只附“真实存在”的绝对路径；副本没复制成功又没有原路径时不写假路径。
    if (copied && existsSync(copyPath)) paths.set(shortId, copyPath);
    else if (originalPath !== null && existsSync(originalPath)) paths.set(shortId, originalPath);
  }
  const entries = [...byId.values()].sort((a, b) => (Number(b.lastAt) || 0) - (Number(a.lastAt) || 0));
  writeAttachmentIndex(runtimeDir, { schema: ATTACHMENT_INDEX_SCHEMA, entries }, io);
  return { entries: touched, paths };
}

/**
 * 删除超过窗口的副本，保留条目和路径字符串。
 * @returns {{deleted:number, entries:Array<object>}}
 */
export function pruneArchiveAttachments(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') return { deleted: 0, entries: [] };
  const io = input.io ?? NODE_IO;
  const now = Number.isFinite(input.nowSeconds) ? Math.floor(input.nowSeconds) : Math.floor(Date.now() / 1000);
  const retentionDays = Number.isFinite(input.retentionDays) && input.retentionDays >= 0 ? input.retentionDays : 30;
  const cutoff = retentionDays === 0 ? Number.POSITIVE_INFINITY : now - retentionDays * 86400;
  const index = readAttachmentIndex(runtimeDir, io);
  let deleted = 0;
  let changed = false;
  for (const entry of index.entries) {
    if (!isRecord(entry) || entry.copyDeletedAt !== null && entry.copyDeletedAt !== undefined) continue;
    const lastAt = Number.isFinite(entry.lastAt) ? entry.lastAt : (Number.isFinite(entry.firstAt) ? entry.firstAt : null);
    if (lastAt === null || lastAt > cutoff) continue;
    const copyPath = safeAbsolute(entry.copyPath);
    if (copyPath !== null) {
      try { rmSync(copyPath, { force: true }); } catch { /* 删除失败下轮再试 */ }
    }
    const stillThere = copyPath !== null && existsSync(copyPath);
    if (!stillThere) {
      entry.copyDeletedAt = now;
      changed = true;
      deleted += 1;
    }
  }
  if (changed) writeAttachmentIndex(runtimeDir, index, io);
  return { deleted, entries: index.entries };
}

/** 查询附件；不传 query 时返回最近 limit 条。 */
export function findArchiveAttachments(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') return [];
  const io = input.io ?? NODE_IO;
  const index = readAttachmentIndex(runtimeDir, io);
  const idNeedle = isNonEmptyText(input.id)
    ? input.id.trim().replace(/^#/u, '').replace(/^att-/u, '').replace(/^sha256:/u, '').toLowerCase()
    : '';
  const nameNeedle = isNonEmptyText(input.name) ? input.name.trim().toLowerCase() : '';
  const matches = index.entries.filter((entry) => {
    if (idNeedle !== '') {
      const candidates = [entry.id, entry.shortId].filter(isNonEmptyText).map((value) => String(value).toLowerCase());
      if (!candidates.some((value) => value === idNeedle || value.startsWith(idNeedle) || value.includes(idNeedle))) return false;
    }
    if (nameNeedle !== '') {
      if (String(entry.name ?? '').toLowerCase() !== nameNeedle) return false;
    }
    return true;
  });
  const limit = Number.isInteger(input.limit) && input.limit > 0 ? input.limit : 20;
  return matches.slice(0, limit).map((entry) => ({
    ...entry,
    copyPath: safeAbsolute(entry.copyPath),
    originalPath: safeAbsolute(entry.originalPath),
    copyExists: safeAbsolute(entry.copyPath) !== null && existsSync(resolve(entry.copyPath)),
  }));
}

export function readAttachmentBytes(entry) {
  const path = safeAbsolute(entry?.copyPath) ?? safeAbsolute(entry?.originalPath);
  if (path === null || !existsSync(path)) return null;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null;
    return { path, data: readFileSync(path) };
  } catch {
    return null;
  }
}

export default {
  ATTACHMENT_INDEX_SCHEMA,
  attachmentDirOf,
  attachmentIndexPathOf,
  readAttachmentIndex,
  hasArchiveAttachments,
  archiveAttachmentBlocks,
  pruneArchiveAttachments,
  findArchiveAttachments,
  readAttachmentBytes,
};
