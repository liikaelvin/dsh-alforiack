/**
 * lib/lexicon-tools.js —— 「查说法／记说法」两件角色工具的档案存储薄适配
 *
 * 复用原软件已编译实现（不复制检索/校验/覆盖规则，不建第二张表）：
 *  - `app/dist/adapters/lexicon-store.ts:queryLexicon` / `rememberLexicon`；
 *  - `app/dist/core/cognition-store.ts`（八类/强弱清单、lookup/patch/validateState 由 compiled 内部调）。
 *
 * 落点（全部显式注入，不读 cwd）：
 *  - 唯一表：`<runtimeDir>/cognition-lexicon.json`（`cognition-lexicon/v1`，原链原子写）；
 *  - seed：`<dataDir>/cognition-seed.json`（表文件不在时＝表的初始内容；只读）。
 *
 * 纪律：
 *  - 同说法覆盖（原 `patch`）、写后回读校验都在 compiled `rememberLexicon` 里；
 *  - 源表/seed 缺失、坏 JSON、形状不对、装载期校验失败一律抛（fail-visible，不静默当空库、不覆盖坏表）；
 *  - 抛出的错误先脱敏（去掉内部路径/内部前缀），工具回执只给人话与原因；
 *  - `now` 显式传入（由角色工具注入时钟），本件不读时钟。
 */
import { join } from 'node:path';

import { queryLexicon, rememberLexicon } from '../../../app/dist/adapters/lexicon-store.js';
import { COGNITION_KINDS, TRIGGER_STRENGTHS } from '../../../app/dist/core/cognition-store.js';

export const LEXICON_TABLE_BASENAME = 'cognition-lexicon.json';
export const LEXICON_SEED_BASENAME = 'cognition-seed.json';

/** DSH 工具名（必须匹配 ^[a-zA-Z0-9_-]+$，不带点号/中文）。 */
export const LEXICON_QUERY_TOOL = 'lexicon_query';
export const LEXICON_REMEMBER_TOOL = 'lexicon_remember';

export { COGNITION_KINDS, TRIGGER_STRENGTHS };

const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

/** 显式路径集合：表落在档案 runtimeDir 内，seed 取注入的 dataDir。 */
export function lexiconPaths(runtimeDir, dataDir) {
  if (!isNonEmptyText(runtimeDir)) {
    throw new Error('语言经验表需要显式 runtimeDir（不允许依赖 cwd）');
  }
  if (!isNonEmptyText(dataDir)) {
    throw new Error('语言经验表需要显式 dataDir（用来定位出生自带的 seed）');
  }
  const runtime = runtimeDir.trim();
  const data = dataDir.trim();
  return Object.freeze({
    tableFile: join(runtime, LEXICON_TABLE_BASENAME),
    seedFile: join(data, LEXICON_SEED_BASENAME),
  });
}

/** 把 compiled 抛出的错误变成不含内部路径的人话原因。 */
export function publicLexiconError(error, paths = {}) {
  let text = error instanceof Error ? error.message : String(error);
  const substitutions = [
    [paths.tableFile, '语言经验表'],
    [paths.seedFile, '出生自带的语言经验'],
  ];
  for (const [target, label] of substitutions) {
    if (typeof target !== 'string' || target === '') continue;
    for (const variant of new Set([target, target.replaceAll('\\', '/'), target.replaceAll('/', '\\')])) {
      text = text.split(variant).join(label);
    }
  }
  return text
    .replace(/\[lexicon\]\s*/gu, '')
    .replace(/语言经验表（语言经验表）/gu, '语言经验表')
    .replace(/语言经验表（出生自带的语言经验）/gu, '出生自带的语言经验')
    .replace(/（写 语言经验表 前）/gu, '')
    .replace(/不在：(语言经验表|出生自带的语言经验)（/gu, '不在（')
    .replace(/\s*：\s*：/gu, '：')
    .replace(/：\s*（/gu, '：（')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

/** 查说法：表在 ⇒ 读表；不在 ⇒ 读 seed；查不到如实空（原 `queryLexeme` 口径）。 */
export function queryArchiveLexicon(input = {}) {
  const paths = lexiconPaths(input.runtimeDir, input.dataDir);
  const args = { 说法: typeof input.说法 === 'string' ? input.说法 : '' };
  if (typeof input.audience === 'string' && input.audience.trim() !== '') {
    args.audience = input.audience.trim();
  }
  try {
    return queryLexicon(args, paths);
  } catch (error) {
    throw new Error(publicLexiconError(error, paths));
  }
}

/** 记说法：校验不过由 compiled 回拒收回执；通过则 patch → 原子写 → 回读校验。 */
export function rememberArchiveLexicon(input = {}) {
  const paths = lexiconPaths(input.runtimeDir, input.dataDir);
  if (typeof input.now !== 'number' || !Number.isFinite(input.now)) {
    throw new Error('记说法需要显式 now（epoch 秒；不隐式读钟）');
  }
  const args = {};
  for (const key of ['说法', '读法', '强弱', '类别', 'audience']) {
    if (typeof input[key] === 'string') args[key] = input[key];
  }
  try {
    return rememberLexicon(args, { ...paths, now: input.now });
  } catch (error) {
    throw new Error(publicLexiconError(error, paths));
  }
}

export default {
  LEXICON_TABLE_BASENAME,
  LEXICON_SEED_BASENAME,
  LEXICON_QUERY_TOOL,
  LEXICON_REMEMBER_TOOL,
  lexiconPaths,
  publicLexiconError,
  queryArchiveLexicon,
  rememberArchiveLexicon,
};
