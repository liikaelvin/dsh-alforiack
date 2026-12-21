/**
 * lib/attachment-tools.js —— 给角色的附件读取工具。
 *
 * 角色记忆里的图片/文件占位带 #att-<shortId>；这个工具按 shortId / 文件名查档案附件索引：
 *  - 图片：把副本（或原路径）重新交给宿主 attachments.saveImage，作为 image content 返回给模型；
 *  - 文件：返回绝对路径；文本类小文件附带内容节选；
 *  - 不传参数：列出最近的附件。
 * 副本过期被删后，仍返回记录与路径；若原路径还在，仍可尝试读取。
 */
import { extname } from 'node:path';

import { NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { readService } from './host-service.js';
import {
  findArchiveAttachments,
  readAttachmentBytes,
} from './attachment-store.js';

export const TOOL_ATTACHMENT_READ = 'attachment_read';

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.csv', '.tsv', '.yaml', '.yml', '.xml',
  '.html', '.htm', '.log', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css',
  '.ini', '.toml', '.sql', '.sh', '.bat', '.ps1', '.conf', '.env',
]);
const TEXT_LIMIT_BYTES = 20 * 1024;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function isoOf(seconds) {
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : '';
}

function entryTitle(entry) {
  return `${String(entry.kind) === 'image' ? '图片' : '文件'}：${String(entry.name ?? '未命名')}`;
}

function entryMetaText(entry) {
  const lines = [];
  lines.push(`${entryTitle(entry)}（#att-${String(entry.shortId)}）`);
  const details = [];
  if (isNonEmptyText(entry.mediaType)) details.push(entry.mediaType);
  if (Number.isFinite(entry.bytes)) details.push(`${entry.bytes} 字节`);
  if (Number.isFinite(entry.width) && Number.isFinite(entry.height)) details.push(`${entry.width}×${entry.height}`);
  if (details.length > 0) lines.push(`属性：${details.join('，')}`);
  if (Number.isFinite(entry.lastAt)) lines.push(`记录时间：${isoOf(entry.lastAt)}`);
  if (isNonEmptyText(entry.copyPath)) lines.push(`副本路径：${entry.copyPath}${entry.copyExists ? '' : '（副本已删除）'}`);
  if (isNonEmptyText(entry.originalPath)) lines.push(`原始路径：${entry.originalPath}`);
  return lines.join('\n');
}

function textLikeOf(entry) {
  const ext = extname(String(entry.name ?? '')).toLowerCase();
  return TEXT_EXTS.has(ext) || String(entry.mediaType ?? '').toLowerCase().startsWith('text/');
}

function textExcerptOf(bytes) {
  if (!bytes || bytes.length === 0 || bytes.length > TEXT_LIMIT_BYTES) return null;
  const text = bytes.toString('utf8');
  if (text.includes('\u0000')) return null;
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed.slice(0, 4000);
}

/**
 * @param {{ runtimeDir: string, ctx?: unknown, io?: unknown }} options
 */
export function createAttachmentToolDefinition(options = {}) {
  const runtimeDir = isNonEmptyText(options.runtimeDir) ? options.runtimeDir.trim() : '';
  const io = options.io ?? NODE_IO;
  const ctx = options.ctx ?? null;

  const definition = {
    name: TOOL_ATTACHMENT_READ,
    description: '读取之前保存的附件。用记忆里的 #att-xxxxxxxx 或文件名调用；不传参数则列出最近附件。图片会重新交给宿主展示/发送；文件会给出绝对路径，文本类小文件附带内容节选。副本过期删除后仍会返回记录与路径。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '附件短 id（#att-xxxxxxxx 或 xxxxxxxx）；也可传完整 attachmentId。' },
        name: { type: 'string', description: '文件名（完全匹配，用于不记得 id 时）。' },
        includeText: { type: 'boolean', description: '文件只返回路径，还是强制尝试读文本节选；默认只对文本类小文件读。' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: '不传 id/name 时最多列出多少条，默认 20。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => {
        const blocks = [{ type: 'text', text: typeof value?.content === 'string' ? value.content : '' }];
        for (const image of Array.isArray(value?.images) ? value.images : []) {
          if (isRecord(image)) blocks.push(image);
        }
        return blocks;
      },
    },
    async execute(rawArgs) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      const id = isNonEmptyText(args.id) ? args.id.trim() : '';
      const name = isNonEmptyText(args.name) ? args.name.trim() : '';
      let matches;
      try {
        matches = findArchiveAttachments({
          runtimeDir,
          id,
          name,
          limit: Number.isInteger(args.limit) ? args.limit : 20,
          io,
        });
      } catch (error) {
        return { ok: false, found: false, content: `读取附件索引失败：${error instanceof Error ? error.message : String(error)}`, images: [] };
      }
      if (matches.length === 0) {
        return {
          ok: false,
          found: false,
          content: id !== '' || name !== ''
            ? `没有找到附件${id !== '' ? ` id=${id}` : ''}${name !== '' ? ` name=${name}` : ''}。`
            : '这个档案里还没有保存过附件。',
          images: [],
        };
      }
      if (id === '' && name === '') {
        const list = matches.map((entry) => `- ${entryTitle(entry)} #att-${String(entry.shortId)}${entry.copyExists ? '' : '（副本已删除）'}`).join('\n');
        return { ok: true, found: true, content: `最近的附件：\n${list}\n\n用 attachment_read 传 id 或 name 读取具体内容。`, images: [] };
      }
      if (matches.length > 1) {
        const list = matches.map((entry) => `- ${entryTitle(entry)} #att-${String(entry.shortId)}（${isoOf(entry.lastAt)}）`).join('\n');
        return { ok: true, found: true, content: `匹配到多个附件：\n${list}\n\n请用 id 指定其中一个。`, images: [] };
      }

      const entry = matches[0];
      const lines = [entryMetaText(entry)];
      const images = [];
      if (entry.kind === 'image') {
        const bytes = readAttachmentBytes(entry);
        if (bytes === null) {
          lines.push('图片内容：不可读（副本已删除，且原路径不可读）。');
        } else {
          const attachments = readService(ctx, 'attachments');
          if (attachments !== null && typeof attachments.saveImage === 'function' && isNonEmptyText(entry.mediaType)) {
            try {
              const ref = await attachments.saveImage({
                data: bytes.data,
                mediaType: entry.mediaType,
                ...(isNonEmptyText(entry.name) ? { name: entry.name } : {}),
              });
              images.push({ type: 'image', attachment: ref });
              lines.push('图片内容：已附上，可直接查看。');
            } catch (error) {
              lines.push(`图片内容：宿主无法重新装填（${error instanceof Error ? error.message : String(error)}）；副本路径见上。`);
            }
          } else {
            lines.push('图片内容：当前宿主没有 attachments.saveImage，无法直接展示；请按副本路径读取。');
          }
        }
      } else {
        const bytes = readAttachmentBytes(entry);
        const force = args.includeText === true;
        if (bytes === null) {
          lines.push('文件内容：不可读（副本已删除，且原路径不可读）。');
        } else if (force || textLikeOf(entry)) {
          const excerpt = textExcerptOf(bytes.data);
          if (excerpt === null) {
            lines.push('文件内容：不是可读文本（或超过 20KB），请按路径用文件工具读取。');
          } else {
            lines.push(`文件内容节选：\n${excerpt}`);
          }
        } else {
          lines.push('文件内容：二进制/大文件，未直接展开；请按路径用文件工具读取。');
        }
      }
      return { ok: true, found: true, content: lines.join('\n'), images };
    },
  };
  return definition;
}

export default { TOOL_ATTACHMENT_READ, createAttachmentToolDefinition };
