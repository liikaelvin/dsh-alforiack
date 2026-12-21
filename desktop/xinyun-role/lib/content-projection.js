/**
 * lib/content-projection.js —— 把 DSH 用户消息里的多模态 content block 投影成插件自己的文本账本。
 *
 * DSH 的 LLM 请求装配已经负责“图片原生多模态 / 文件 handle 文本”；这里只解决插件内部
 * 的纯文本记账（turn/chat-log/memory/mirror）：
 *  - 图片块 {type:'image', attachment} → “用户发来一张图片 …”占位；
 *  - 文件块 {type:'file', attachment}  → “用户发来一个文件 …”占位；
 *  - 纯文本保持原样。
 * 原始 message.content 一个字节都不改；模型仍然拿到 DSH 给的图片/文件内容。
 *
 * 占位里带 #att-<shortId>；有附件绝对路径时再附上路径。shortId 与附件索引同一口径。
 */

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function textOfValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function refOfBlock(block) {
  return isRecord(block.attachment) ? block.attachment : block;
}

/** 附件短 id：优先取 sha256 前 8 位；否则对 id 做稳定短哈希。 */
export function shortAttachmentIdOf(attachmentId) {
  const text = typeof attachmentId === 'string' ? attachmentId.trim() : '';
  if (text === '') return '';
  const match = /^sha256:([0-9a-f]{8,})/iu.exec(text);
  if (match !== null) return match[1].slice(0, 8).toLowerCase();
  // 非 sha256 形态（测试/未来提供方）：用 FNV-1a 32bit 得到稳定 8 位。
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * 一个图片/文件块的人类可读占位文本。
 * @param {unknown} block
 * @param {{ paths?: ReadonlyMap<string, string> | Record<string, string> }} [options]
 * @returns {string}
 */
export function attachmentPlaceholderOf(block, options = {}) {
  if (!isRecord(block)) return '';
  const ref = refOfBlock(block);
  const shortId = shortAttachmentIdOf(ref.attachmentId);
  const idSuffix = shortId === '' ? '' : ` #att-${shortId}`;
  const path = (() => {
    const paths = options.paths;
    if (paths === null || paths === undefined || shortId === '') return '';
    if (typeof paths.get === 'function') return textOfValue(paths.get(shortId));
    if (isRecord(paths)) return textOfValue(paths[shortId]);
    return '';
  })();
  const pathSuffix = path === '' ? '' : `，绝对路径：${path}`;
  if (block.type === 'image') {
    const name = textOfValue(ref.name) || '图片';
    const details = [];
    const mediaType = textOfValue(ref.mediaType);
    if (mediaType !== '') details.push(mediaType);
    if (Number.isFinite(ref.width) && Number.isFinite(ref.height)) {
      details.push(`${String(ref.width)}×${String(ref.height)}`);
    }
    return `[图片：${name}${details.length > 0 ? `（${details.join('，')}）` : ''}${idSuffix}${pathSuffix}]`;
  }
  if (block.type === 'file') {
    const name = textOfValue(ref.name) || '文件';
    const details = [];
    if (Number.isFinite(ref.bytes)) details.push(`${String(ref.bytes)} 字节`);
    const mediaType = textOfValue(ref.mediaType);
    if (mediaType !== '') details.push(mediaType);
    return `[文件：${name}${details.length > 0 ? `（${details.join('，')}）` : ''}${idSuffix}${pathSuffix}]`;
  }
  return '';
}

/**
 * 用户消息 content 的文本投影：文本块 + 图片/文件占位。只用于插件账本，不用于改写请求。
 * @param {unknown} content string | content block[]
 * @param {{ paths?: ReadonlyMap<string, string> | Record<string, string> }} [options]
 * @returns {string}
 */
export function userContentTextOf(content, options = {}) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (typeof block === 'string') {
      if (block.trim() !== '') parts.push(block);
      continue;
    }
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      if (block.text.trim() !== '') parts.push(block.text);
      continue;
    }
    if (block.type === 'image' || block.type === 'file') {
      const placeholder = attachmentPlaceholderOf(block, options);
      if (placeholder !== '') parts.push(placeholder);
    }
  }
  return parts.join('\n').trim();
}

/** 只取文本块（assistant 台词/查询用；多模态占位不应混进她的台词）。 */
export function textContentTextOf(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => isRecord(block) && block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '')
    .map((block) => block.text)
    .join('\n')
    .trim();
}

export default { shortAttachmentIdOf, attachmentPlaceholderOf, userContentTextOf, textContentTextOf };
