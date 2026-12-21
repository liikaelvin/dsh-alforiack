/**
 * lib/diary-store.js —— 日记存储薄适配（档案内 `<runtimeDir>/diary/<YYYY-MM-DD>.md`）
 *
 * 口径（原软件）：
 *  - 写：`app/dist/adapters/diary-port.js:createDiaryPort(at, dir)` —— 只追加；
 *    当天文件首写 `# YYYY-MM-DD`，每次写追加 `## HH:MM` 段（上海时区 UTC+8，`at` 由调用方注入）；
 *  - 读：`app/dist/adapters/diary-read.js:readDiarySource(dir)` —— 缺目录空库，坏文件如实抛；
 *  - 取：`app/dist/core/retrieval-tools.js:searchDiary` + `app/dist/core/diary/library.js:searchableEntries`
 *    —— 不重写匹配/格式/时区算法。
 *
 * 本件只做薄壳：显式接收 `runtimeDir`（不依赖 cwd、不读默认 `'app/runtime/diary'`），
 * 落点固定为 `xinyunPaths(runtimeDir).diaryDir`（档案内，不写外部路径），
 * 并把错误信息里的绝对路径抹掉（工具回执不吐内部路径）。
 */

import { existsSync, mkdtempSync, copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { xinyunPaths } from './archive-store.js';
import { loadSync } from './lazy-load.js';
import { ensureVaultFromSnapshot, diaryBackupOf } from './diary-vault.js';

// 启动惰性：compiled diary 模块只在首次真正读写日记时加载（import/apply 期不加载 token-index 等重模块）。
const diaryPortModule = () => loadSync('../../../app/dist/adapters/diary-port.js');
const diaryReadModule = () => loadSync('../../../app/dist/adapters/diary-read.js');
const retrievalToolsModule = () => loadSync('../../../app/dist/core/retrieval-tools.js');
const diaryLibraryModule = () => loadSync('../../../app/dist/core/diary/library.js');

export const DIARY_DIR_NAME = 'diary';
const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/u;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

/** 档案日记目录（显式 runtimeDir；由 xinyunPaths 校验非空）。 */
export function diaryDirOf(runtimeDir) {
  return xinyunPaths(runtimeDir).diaryDir;
}

/** 抹掉错误文本里的档案/日记目录绝对路径（工具回执不含内部路径）。 */
function safeDiaryErrorOf(error, dirs) {
  let raw = error instanceof Error ? error.message : String(error);
  for (const dir of dirs) {
    if (typeof dir !== 'string' || dir === '') continue;
    raw = raw.split(dir).join('（日记目录）');
  }
  // 兜底：任何盘符绝对路径或 POSIX 绝对路径都替换成占位。
  raw = raw.replace(/[A-Za-z]:[\\/][^\s'"）)]*/gu, '（内部路径）').replace(/(^|[\s'"（(])\/[^\s'"）)]+/gu, '$1（内部路径）');
  const cleaned = raw.trim();
  return cleaned === '' ? '读取异常' : cleaned;
}

/**
 * 写一篇日记（只追加；`at` 为 epoch 秒，由调用方注入）。
 * @returns {{ ok: boolean, reason?: string, date?: string, relFile?: string }}
 */
export function writeDiaryEntry(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const at = input.at;
  const text = typeof input.text === 'string' ? input.text : '';
  if (text.trim() === '') return { ok: false, reason: '日记内容不能是空串' };
  if (typeof at !== 'number' || !Number.isFinite(at)) {
    return { ok: false, reason: '写日记缺 at（写入时刻由调用方注入）' };
  }
  let dir;
  try {
    dir = diaryDirOf(runtimeDir);
  } catch (error) {
    return { ok: false, reason: `写日记失败：${safeDiaryErrorOf(error, [runtimeDir])}` };
  }
  // 〔H37〕先留痕后动活体：用原 diary-port 在临时副本上算出「这次写后的当天全文」，
  // 追加一条加密 write 备份记录后再真正写日记；备份失败不写活体、不降级明文。
  let backup;
  try {
    const snapshotPath = join(runtimeDir, 'snapshot.json');
    ensureVaultFromSnapshot({ runtimeDir, snapshotPath, nowSeconds: at });
    backup = diaryBackupOf({ runtimeDir, at });
  } catch (error) {
    return { ok: false, reason: `写日记失败：备份不可用（${error instanceof Error ? error.message : String(error)}）` };
  }
  const dayKey = diaryLibraryModule().dayKey(at, 8, 0); // 与 compiled diary-port 的上海时区口径一致
  const tempDir = mkdtempSync(join(tmpdir(), 'xinyun-diary-backup-'));
  let expectedContent;
  try {
    const currentFile = join(dir, `${dayKey}.md`);
    if (existsSync(currentFile)) copyFileSync(currentFile, join(tempDir, `${dayKey}.md`));
    const dry = diaryPortModule().createDiaryPort(at, tempDir).write(text);
    if (dry?.ok !== true) return { ok: false, reason: dry?.reason ?? '写日记失败' };
    expectedContent = readFileSync(join(tempDir, `${dayKey}.md`), 'utf8');
  } finally {
    try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* 临时目录清理失败不影响主写 */ }
  }
  try {
    backup.port.append({ at, event: 'write', dayKey, content: expectedContent, actor: 'system' });
  } catch (error) {
    return { ok: false, reason: `写日记失败：备份写入失败（${error instanceof Error ? error.message : String(error)}）` };
  }
  const port = diaryPortModule().createDiaryPort(at, dir);
  const done = port.write(text);
  if (done?.ok !== true) return { ok: false, reason: done?.reason ?? '写日记失败' };
  const fileName = typeof done.file === 'string' ? basename(done.file) : '';
  const date = fileName.endsWith('.md') ? fileName.slice(0, -3) : '';
  return {
    ok: true,
    ...(date === '' ? {} : { date }),
    ...(fileName === '' ? {} : { relFile: `${DIARY_DIR_NAME}/${fileName}` }),
  };
}

function inRange(entry, from, to) {
  return (from === '' || entry.date >= from) && (to === '' || entry.date <= to);
}

function rangeLabel(from, to) {
  if (from !== '' && to !== '') return `${from} 到 ${to}`;
  if (from !== '') return `${from} 起`;
  if (to !== '') return `到 ${to}`;
  return '（没给区间）';
}

const emptyResult = (reason, code) => ({ entries: [], hits: [], empty: true, emptyReason: reason, code });

/**
 * 查日记：复用 `readDiarySource` 取料 + `searchDiary` 关键词匹配；只给 from/to 时按日期列出。
 * 返回 { entries, hits, empty, emptyReason, code }（不含回执文案/预算，由调用方按 3000 字封装）。
 */
export function queryDiary(runtimeDir, query = {}) {
  const from = textOf(query.from);
  const to = textOf(query.to);
  const keyword = textOf(query.keyword);
  for (const [label, value] of [['from', from], ['to', to]]) {
    if (value !== '' && !DATE_FORM.test(value)) {
      return emptyResult(`${label}「${value}」不是 YYYY-MM-DD`, 'query-invalid');
    }
  }
  if (from === '' && to === '' && keyword === '') {
    return emptyResult('from／to／keyword 一个都没给 ⇒ 不知道翻哪一段', 'query-empty');
  }
  let dir;
  try {
    dir = diaryDirOf(runtimeDir);
  } catch (error) {
    return emptyResult(`读取日记失败：${safeDiaryErrorOf(error, [runtimeDir])} ⇒ 如实空，不编内容`, 'retrieval-error');
  }
  if (!existsSync(dir)) {
    return emptyResult('日记本还是空的（还没有写过日记）⇒ 如实空，不编内容', 'library-empty');
  }
  let source;
  try {
    source = diaryReadModule().readDiarySource(dir);
  } catch (error) {
    return emptyResult(`读取日记失败：${safeDiaryErrorOf(error, [dir, runtimeDir])} ⇒ 如实空，不编内容`, 'retrieval-error');
  }
  const entries = Array.isArray(source?.entries) ? source.entries : [];
  const sealed = Array.isArray(source?.sealedDates) ? source.sealedDates : [];
  const inWindow = entries.filter((entry) => isRecord(entry) && inRange(entry, from, to));

  let result;
  if (keyword !== '') {
    result = retrievalToolsModule().searchDiary(keyword, inWindow, sealed);
    if (result.empty) {
      result = { ...result, emptyReason: `${result.emptyReason ?? '没有命中'}（范围：${rangeLabel(from, to)}）` };
    }
  } else if (from !== '' || to !== '') {
    const rows = diaryLibraryModule().searchableEntries(inWindow, sealed).flatMap((entry) => (
      textOf(entry.text) === '' ? [] : [{
        id: entry.date,
        text: entry.text,
        meta: { date: entry.date, state: entry.state, author: entry.author },
      }]
    ));
    result = rows.length === 0
      ? { tool: 'diary', query: rangeLabel(from, to), hits: [], empty: true, emptyReason: `日记里 ${rangeLabel(from, to)} 没有可读的篇目`, code: 'no-hits' }
      : { tool: 'diary', query: rangeLabel(from, to), hits: rows, empty: false, emptyReason: null, code: null };
  } else {
    return emptyResult('from／to／keyword 一个都没给 ⇒ 不知道翻哪一段', 'query-empty');
  }

  const hits = Array.isArray(result.hits) ? result.hits : [];
  const matched = hits.map((hit) => ({ date: hit.id, text: hit.text }));
  return {
    entries: matched,
    hits,
    empty: result.empty === true,
    emptyReason: result.empty === true ? (result.emptyReason ?? '没有命中') : null,
    code: result.code ?? null,
  };
}

export default { DIARY_DIR_NAME, diaryDirOf, writeDiaryEntry, queryDiary };
