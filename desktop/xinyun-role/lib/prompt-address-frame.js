/**
 * lib/prompt-address-frame.js —— 已编译核心 address-frame 的显式路径适配（M1-C1）
 *
 * 原 `app/dist/core/expression/address-frame.js` 在模块导入期按相对 cwd 路径
 * `app/data/address-frame.json` 装载；本插件不允许依赖 cwd，也不调用 process.chdir，
 * 因此把所需装载与档位计算复制为**按显式 dataDir 取件**的纯适配：
 *  - 校验口径与措辞模板沿用已编译核心（bandNames 与 BAND_LABELS 逐字对齐等）；
 *  - 同一 dataDir 只读一次（按解析后的绝对路径缓存），不同 dataDir 互不干扰；
 *  - 输出与核心 `intimacyBandNameOf` 保持同一档位结果。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { EMOTION10 } from '../../../app/dist/core/emotion10.js';
import { BAND_LABELS } from '../../../app/dist/core/expression/band-table.js';

export const ADDRESS_FRAME_SCHEMA = 'address-frame/v2';
const ADDRESS_FRAME_BASENAME = 'address-frame.json';
const cache = new Map();
const CACHE_MAX = 8;

/** 生命周期清理：清空 address-frame 数据件缓存（不传 dataDir 清全部）。 */
export function clearAddressFrameCache(dataDir) {
  if (typeof dataDir === 'string' && dataDir.trim() !== '') {
    const file = resolve(join(dataDir, ADDRESS_FRAME_BASENAME));
    cache.delete(file);
    return;
  }
  cache.clear();
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function fail(where, why) {
  throw new Error(`address-frame：${ADDRESS_FRAME_BASENAME} 的 ${where} ${why}（措辞与档位只许由数据件给）`);
}
const needText = (bag, key, where) => {
  const value = bag[key];
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${where}.${key}`, `必须是非空字符串，实得 ${JSON.stringify(value) ?? 'undefined'}`);
  }
  return value;
};

function load(dataDir) {
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    throw new Error('address-frame：dataDir 必须显式注入（不允许依赖 cwd）');
  }
  const file = resolve(join(dataDir, ADDRESS_FRAME_BASENAME));
  const cached = cache.get(file);
  if (cached !== undefined) return cached;

  const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  if (!isRecord(raw)) fail('根', '不是对象');
  if (raw['schema'] !== ADDRESS_FRAME_SCHEMA) {
    fail('schema', `不是 ${ADDRESS_FRAME_SCHEMA}（实得 ${JSON.stringify(raw['schema']) ?? 'undefined'}）`);
  }
  const cutsBag = raw['cuts'];
  if (!isRecord(cutsBag)) fail('cuts', '整段缺省');
  const values = cutsBag['values'];
  if (!Array.isArray(values) || values.length !== 8) {
    fail('cuts.values', `必须是长度 8 的切点数组（9 档 ⇒ 8 个切点），实得 ${JSON.stringify(values) ?? 'undefined'}`);
  }
  const cuts = values.map((value, index) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      fail(`cuts.values[${String(index)}]`, `必须是 [0,1] 内的有限数，实得 ${JSON.stringify(value) ?? 'undefined'}`);
    }
    return value;
  });
  for (let i = 1; i < cuts.length; i += 1) {
    if (cuts[i] < cuts[i - 1]) fail('cuts.values', `必须非递减，实得 ${JSON.stringify(cuts)}`);
  }
  const bandBag = raw['bandNames'];
  if (!isRecord(bandBag)) fail('bandNames', '整段缺省');
  const bandRaw = bandBag['values'];
  if (!Array.isArray(bandRaw) || bandRaw.length !== 9) {
    fail('bandNames.values', `必须是长度 9 的档名数组（严格用既有 9 档），实得 ${JSON.stringify(bandRaw) ?? 'undefined'}`);
  }
  const bandNames = bandRaw.map((value, index) => {
    if (typeof value !== 'string' || value.trim() === '') {
      fail(`bandNames.values[${String(index)}]`, `必须是非空字符串，实得 ${JSON.stringify(value) ?? 'undefined'}`);
    }
    return value;
  });
  if (new Set(bandNames).size !== bandNames.length) {
    fail('bandNames.values', `不许有重复档名，实得 ${JSON.stringify(bandNames)}`);
  }
  const existing = Object.values(BAND_LABELS);
  if (bandNames.length !== existing.length || bandNames.some((name, index) => name !== existing[index])) {
    fail('bandNames.values', `必须与 core/expression/band-table.ts:BAND_LABELS 逐字相同（既有 9 档名），实得 ${JSON.stringify(bandNames)}，既有 ${JSON.stringify(existing)}`);
  }
  const relation = raw['relation'];
  if (!isRecord(relation)) fail('relation', '整段缺省');
  const candidates = raw['candidates'];
  if (!isRecord(candidates)) fail('candidates', '整段缺省');
  const item = needText(candidates, 'item', 'candidates');
  if (!item.includes('{name}') || !item.includes('{tag}')) {
    fail('candidates.item', `必须同时含 {name} 与 {tag} 占位，实得 ${JSON.stringify(item)}`);
  }
  const caveat = needText(candidates, 'caveat', 'candidates');
  if (!caveat.includes('你也可以用别的')) {
    fail('candidates.caveat', `必须含「你也可以用别的」（所有者逐字：告诉模型这些是候选可以用别的），实得 ${JSON.stringify(caveat)}`);
  }
  const fixed = needText(raw, 'fixed', '根');
  if (!fixed.includes('【{X}】') || !fixed.includes('【{Y}】')) {
    fail('fixed', `固定句必须含【{X}】【{Y}】两个占位，实得 ${JSON.stringify(fixed)}`);
  }
  const intimacy = raw['intimacy'];
  if (!isRecord(intimacy)) fail('intimacy', '整段缺省');
  const range = intimacy['range'];
  if (!Array.isArray(range) || range.length !== 2 || range.some((bound) => typeof bound !== 'number' || !Number.isFinite(bound)) || range[0] >= range[1]) {
    fail('intimacy.range', `必须是长度 2 的递增有限数对（该维的声明区间），实得 ${JSON.stringify(range) ?? 'undefined'}`);
  }
  const emotion = raw['emotion'];
  if (!isRecord(emotion)) fail('emotion', '整段缺省');

  const loaded = Object.freeze({
    cuts: Object.freeze(cuts),
    bandNames: Object.freeze(bandNames),
    relation: Object.freeze({
      both: needText(relation, 'both', 'relation'),
      taOnly: needText(relation, 'taOnly', 'relation'),
      meOnly: needText(relation, 'meOnly', 'relation'),
      none: needText(relation, 'none', 'relation'),
      tagJoiner: needText(relation, 'tagJoiner', 'relation'),
    }),
    candidates: Object.freeze({
      label: needText(candidates, 'label', 'candidates'),
      nameTag: needText(candidates, 'nameTag', 'candidates'),
      nickTag: needText(candidates, 'nickTag', 'candidates'),
      item,
      joiner: needText(candidates, 'joiner', 'candidates'),
      caveat,
    }),
    fixed,
    intimacy: Object.freeze({
      dim: needText(intimacy, 'dim', 'intimacy'),
      range: Object.freeze([range[0], range[1]]),
      weightsNote: typeof intimacy['weightsNote'] === 'string' ? intimacy['weightsNote'] : '（数据件未写 weightsNote：按「只用亲密」读，加权缺权重）',
    }),
    emotion: Object.freeze({ deviationOf: needText(emotion, 'deviationOf', 'emotion') }),
  });
  cache.delete(file);
  cache.set(file, loaded);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return loaded;
}

function bandOfValue(frame, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`address-frame：档位算不出——值不是有限数：${JSON.stringify(value) ?? 'undefined'}`);
  }
  if (value < 0 || value > 1) {
    throw new Error(`address-frame：档位算不出——值越出 [0,1]：${value}`);
  }
  const cuts = frame.cuts;
  for (let i = cuts.length - 1; i >= 0; i -= 1) {
    if (value >= cuts[i]) return i + 2;
  }
  return 1;
}
function bandNameOf(frame, band) {
  if (!Number.isInteger(band) || band < 1 || band > frame.bandNames.length) {
    throw new Error(`address-frame：第 ${String(band)} 档没有档名（数据件只给 ${String(frame.bandNames.length)} 个）`);
  }
  return frame.bandNames[band - 1];
}
/** 亲密档名：`aff_intimacy` 按声明区间归一化 → 9 档 → 档名（按显式 dataDir 取数据件）。 */
export function intimacyBandNameOf(value, dataDir) {
  const frame = load(dataDir);
  const [low, high] = frame.intimacy.range;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) {
    throw new Error(`address-frame：亲密值不可用（读到 ${JSON.stringify(value) ?? 'undefined'}；声明区间 ${String(low)}–${String(high)}）`);
  }
  const band = bandOfValue(frame, (value - low) / (high - low));
  return { band, name: bandNameOf(frame, band) };
}
/** 情绪档名（保留核心口径，供后续封装或自检使用；同样显式取 dataDir）。 */
export function emotionBandNameOf(levels, restingLevels, dataDir) {
  if (levels === undefined || restingLevels === undefined) return null;
  const frame = load(dataDir);
  let best = null;
  for (const dim of EMOTION10) {
    const current = levels[dim];
    const resting = restingLevels[dim];
    if (typeof current !== 'number' || !Number.isFinite(current)) continue;
    if (typeof resting !== 'number' || !Number.isFinite(resting)) continue;
    const deviation = Math.abs(current - resting);
    if (best === null || deviation > best.deviation) best = { dim, deviation };
  }
  if (best === null) return null;
  const band = bandOfValue(frame, Math.min(1, best.deviation));
  return { band, name: bandNameOf(frame, band), dim: best.dim, deviation: best.deviation };
}
