/**
 * lib/human-init.js —— 人类建档适配（设置页「新建档案」的人话字段 → 内部六步输入）
 *
 * 目标：前端只收人类能理解的字段（名字/性别/种族/年龄/称呼/世界/15 根轴/外貌/习惯/初始记忆），
 * 这里统一做人类级校验，并按原 `product/ui/app.js` 的 archiveBlocksOf / deadArchiveOf /
 * classBits / backendAxes / poleTexts 语义生成六步状态机所需的内部输入：
 *   profile → render → renderConfirm → archive → compile → confirm
 *
 * 生成物：
 *  - blocks（identity / trait / notice_whitelist / address_terms / user / relation_anchor）
 *  - deadArchive 六字段表单（name / self_claim / birthday / user_*）
 *  - draft（classId / preset / prose / archive）
 *  - identity.fields（稳定身份：sex / race / bornAt / ageAtBirth / appearance）
 *  - personaBlocks.blocks（trait / notice_whitelist / address_terms / relation_anchor / desired_addresses）
 *  - render 条目最小策略（不做模型整理）：
 *      初始记忆按行生成 memory 条目（去重，每行截到 80 字）；
 *      种族外貌生成一条 cognition（如「生理外貌：…」）；
 *      「你把她当成什么人」生成一条 cognition（「他认为我是…」）；
 *      三者都没有时 items 为空，仍可正常通过状态机。
 *
 * preset/classId：
 *  - 优先动态加载已编译核心 `product/app/dist/adapters/init-preset.js:presetPreview(bits, {})`；
 *    该模块经 preset-gen 读 cwd 相对的 `app/data/preset-axis.json`，在插件工作目录下可能不可用，
 *    因此保留一份等价的最小纯函数回退（按插件相对定位的 dataDir 读 preset-axis.json，
 *    只复用 core/compile/param-ranges.js 的区间表），产出同样形状 {classId, version, values, pending}。
 *
 * 不写盘、不调用宿主、不依赖进程 cwd。
 */

import { ensureCompiledDataPaths } from './compiled-data-paths.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

import { XinyunError } from './errors.js';

const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../app/data/', import.meta.url));

export const HUMAN_AXES = Object.freeze([
  Object.freeze({ id: 'S1', group: 'rel', q: '被丢下的时候，TA怕不怕？', left: '一点也不怕被丢下', right: '很怕被丢下' }),
  Object.freeze({ id: 'S2', group: 'rel', q: '难受的时候，TA是往你这边靠，还是自己扛？', left: '很难自己扛，先找你', right: '很能自己扛，不找你' }),
  Object.freeze({ id: 'S3', group: 'rel', q: 'TA想不想跟你更近？', left: '离得很远', right: '离得很近' }),
  Object.freeze({ id: 'S4', group: 'rel', q: 'TA认不认这段关系要长期走下去？', left: '完全没想过长期', right: '很确定要长期走下去' }),
  Object.freeze({ id: 'S5', group: 'rel', q: 'TA信不信你？', left: '很不信', right: '很信' }),
  Object.freeze({ id: 'S6', group: 'rel', q: 'TA想不想你？', left: '很不想', right: '很想' }),
  Object.freeze({ id: 'S7', group: 'base', q: '平时TA的心情是亮的还是暗的？', left: '平时心情偏淡', right: '平时心情偏亮' }),
  Object.freeze({ id: 'S8', group: 'base', q: '平时TA心里沉不沉？', left: '心里很少沉下去', right: '心里常常沉下去' }),
  Object.freeze({ id: 'P1', group: 'per', q: '一点风吹草动，TA心里会不会立刻翻起来？', left: '很钝，天塌下来也不慌', right: '很薄，一点风吹草动就翻起来' }),
  Object.freeze({ id: 'P2', group: 'per', q: '生气之后，TA多久能缓过来？', left: '很快就缓过来：气过一阵自己就散，不隔夜', right: '很久都缓不过来：嘴上说没事，那口气一直拖着' }),
  Object.freeze({ id: 'P3', group: 'per', q: '新东西TA接不接？', left: '很抗拒新的：菜单换一道先皱眉', right: '很愿意试新的：没想法也先上手再说' }),
  Object.freeze({ id: 'P4', group: 'per', q: 'TA按不按计划来？', left: '很随性：说好的时间能拖就拖', right: '很刻板：行程表精确到分钟' }),
  Object.freeze({ id: 'P5', group: 'per', q: '有人凑近你，TA会不会受不了？', left: '很大度：谁来凑近都无所谓', right: '很爱吃醋：多看你一眼都要问到底' }),
  Object.freeze({ id: 'P6', group: 'per', q: 'TA平时精力足不足、耐不耐累？', left: '很容易累，需要多休息', right: '很能撑，不容易累' }),
  Object.freeze({ id: 'P7', group: 'per', q: 'TA容不容易被身边的环境带动？', left: '不太受外界影响', right: '很容易被环境带动' }),
]);

export const HUMAN_AXIS_IDS = Object.freeze(HUMAN_AXES.map((axis) => axis.id));

/** 档案来源认知条目的确定性 id（M3-SOT；编辑同步/查看对比共用，勿改字面）。 */
export const USER_NAME_COGNITION_ID = 'cog-archive-user-name';
export const RACE_APPEARANCE_COGNITION_ID = 'cog-archive-race-appearance';
export const IAM_WHO_COGNITION_ID_PREFIX = 'cog-r56-iam-who-';

export const HUMAN_RACE_SYSTEMS = Object.freeze([
  Object.freeze({
    key: 'arknights',
    label: '明日方舟',
    races: Object.freeze(['阿戈尔', '萨卡兹', '萨科塔', '菲林', '鲁珀', '佩洛', '沃尔珀', '卡普里尼', '埃拉菲亚', '杜林', '阿斯兰', '乌萨斯', '库兰塔', '黎博利', '卡特斯', '瓦伊凡', '萨弗拉', '曼提柯', '鬼', '龙', '扎拉克', '匹特拉姆', '安努拉', '阿纳缇', '阿达克利斯', '伊特拉', '瑞柏巴', '奇美拉', '机器人', '塞拉托']),
  }),
]);

export const HUMAN_RACE_NOTES = Object.freeze({
  '明日方舟-阿戈尔': '人形，体表没有明显的动物或非人特征；耐得住水压，能在水下呼吸与交谈。',
  '明日方舟-萨卡兹': '人形，长着尖耳与形状奇特的角。',
  '明日方舟-萨科塔': '人形，头顶有悬浮的光环，背后有晶体状的光翼；光环与光翼都没有实体。',
  '明日方舟-菲林': '人形，头顶长着猫科的耳朵。',
  '明日方舟-卡特斯': '人形，头顶有一对长耳，身后有短小的尾巴。',
  '明日方舟-鲁珀': '人形，长着灰狼的耳朵与尾巴。',
  '明日方舟-沃尔珀': '人形，长着较尖的狐狸耳朵与蓬松的尾巴。',
  '明日方舟-佩洛': '人形，长着家犬的耳朵与尾巴。',
  '明日方舟-卡普里尼': '人形，头顶有较长的角，身后有较短的尾巴。',
  '明日方舟-埃拉菲亚': '人形，长着鹿的耳朵。',
  '明日方舟-杜林': '人形，身材极其矮小，长着尖耳。',
  '明日方舟-阿斯兰': '人形，长着狮子的耳朵与尾巴，尾巴末端带鬃毛。',
  '明日方舟-乌萨斯': '人形，头顶有较圆的熊耳，身后有短尾。',
  '明日方舟-库兰塔': '人形，长着类似马的较长耳朵与多毛的尾巴。',
  '明日方舟-黎博利': '人形，头发里混着类似鸟的羽毛。',
  '明日方舟-瓦伊凡': '人形，长着异形的角与尾巴。',
  '明日方舟-萨弗拉': '人形，长着尖耳，身后有覆鳞的尾巴。',
  '明日方舟-曼提柯': '人形，长着尖耳与巨大的蝎尾，头顶有膜状的翅。',
  '明日方舟-鬼': '人形，头顶长着肉质的角。',
  '明日方舟-龙': '人形，头顶有角，身后有覆鳞带鬃毛的尾巴。',
  '明日方舟-扎拉克': '人形，长着圆耳与一条尾巴，体型偏小。',
  '明日方舟-匹特拉姆': '人形，没有尾巴、角、鳞片等明显特征。',
  '明日方舟-安努拉': '人形，瞳孔类似蛙类。',
  '明日方舟-阿纳缇': '人形，长着鼬类的耳朵与尾巴。',
  '明日方舟-阿达克利斯': '人形，身后长着覆硬鳞的粗大尾巴。',
  '明日方舟-伊特拉': '人形，不长角；外形与马、鹿、羊的种族相近。',
  '明日方舟-瑞柏巴': '人形，长着较大的、带绒毛的耳朵与尾巴。',
  '明日方舟-奇美拉': '人形，同时带有多个种族的特征。',
  '明日方舟-塞拉托': '人形，头部长着肉质的角，体格坚韧、身材高大。',
});

export const HUMAN_WORLD_NATURES = Object.freeze(['山地', '内陆平原', '海洋性', '高纬']);
export const HUMAN_WORLD_CULTURES = Object.freeze(['孤居', '乡镇', '城市', '府邸']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

/** 工作区位置（可选）：留空走默认 <archivesRoot>/<archiveId>；填了必须是绝对路径。 */
function normalizeWorkspaceLocation(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '工作区位置必须是文字形式的绝对路径', {
      stage: 'human-init', retryable: false, detail: { field: 'workspacePath' },
      fix: '填写完整绝对路径（例如 D:\心云\小云），或使用「选择目录」',
    });
  }
  const raw = value.trim();
  if (raw === '') return null;
  if (!isAbsolute(raw)) {
    throw new XinyunError('ARCHIVE_PATH_INVALID', `工作区位置必须是绝对路径：${raw}`, {
      stage: 'human-init', retryable: false, detail: { field: 'workspacePath', workspacePath: raw },
      fix: '填写完整绝对路径（例如 D:\心云\小云），不要用相对路径；留空则使用默认位置',
    });
  }
  return resolve(raw);
}

function fail(message, field, fix) {
  throw new XinyunError('INVALID_INPUT', message, {
    stage: 'human-init',
    retryable: false,
    ...(field === undefined ? {} : { detail: { field } }),
    ...(fix === undefined ? {} : { fix }),
  });
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function multilineOf(value) {
  return typeof value === 'string' ? value : '';
}

function listOf(value, field) {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < value.length; i += 1) {
      if (typeof value[i] !== 'string') fail('列表字段只能包含文字', field);
      const item = value[i].trim();
      if (item !== '') out.push(item);
    }
    return out;
  }
  if (typeof value === 'string') {
    return value.split(/[\n,，、]/u).map((item) => item.trim()).filter((item) => item !== '');
  }
  fail('列表字段应为文字（逗号/换行分隔）或字符串数组', field);
  return [];
}

function assertCleanRelationText(list, label) {
  for (const item of list) {
    if (/[0-9０-９]/u.test(item) || /emo_|d_/u.test(item)) {
      fail(`${label}里不能包含数字或内部代号`, label);
    }
  }
}

function sha12(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
}

function charCount(text) {
  return Array.from(text).length;
}

function truncateChars(text, max) {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('') : text;
}

/**
 * 人类级校验 + 归一化（不写盘、不生成内部输入）。
 * 只读结构化入参，兼容两类调用：
 *  - 设置页 payload：`{ name, sex, age, race:{mode,system,name,custom}, callTas, user:{...}, taIsWho, iAmWho,
 *    world:{mode,nature,culture}, axes:{...}, appearance, habit, memory }`
 *  - 原六步表单平铺字段：`{ name, sex, raceMode/raceSystem/raceName/raceCustom, age,
 *    userName/userSex/userBirth/callYous, world:{sync,nature,culture/civ}, axes, pros/... }`
 */
export function normalizeHumanInput(raw, options = {}) {
  if (!isRecord(raw)) fail('建档输入必须是对象', 'input');
  const form = isRecord(raw.form) ? raw.form : raw;
  const allowAnyName = options.allowAnyName === true;
  const workspacePath = normalizeWorkspaceLocation(
    form.workspacePath ?? form.location ?? raw.workspacePath ?? raw.location,
  );

  // 名字：留空允许（内部显示名「未命名」）；填了必须 2–12 字。
  const typedName = textOf(form.name ?? raw.name);
  if (typedName !== '') {
    const len = charCount(typedName);
    if (allowAnyName) {
      if (len > 40) fail(`迁移名字最长 40 字（现在 ${len} 字）`, 'name');
    } else if (len < 2 || len > 12) {
      fail(`名字要么留空，要么 2–12 字（现在 ${len} 字）`, 'name');
    }
  }

  const sex = textOf(form.sex ?? form.gender ?? raw.sex ?? raw.gender);
  if (sex === '') fail('还缺生理性别', 'sex');
  if (charCount(sex) > 16) fail('生理性别写法太长', 'sex');

  const rawAge = form.age ?? form.ageAtBirth ?? raw.age ?? raw.ageAtBirth;
  if (rawAge === undefined || rawAge === null || (typeof rawAge === 'string' && rawAge.trim() === '')) {
    fail('还缺创生年龄', 'age');
  }
  const age = typeof rawAge === 'number' ? rawAge : Number(String(rawAge).trim());
  if (!Number.isFinite(age) || age < 0 || !Number.isInteger(age)) {
    fail('创生年龄要填 0 或正整数', 'age');
  }

  // 种族：从体系里选 / 自己填 / 不选。
  const raceObj = isRecord(raw.race) ? raw.race : null;
  const raceModeRaw = raceObj?.mode ?? form.raceMode ?? raw.raceMode ?? '';
  const raceMode = typeof raceModeRaw === 'string' ? raceModeRaw.trim() : '';
  let race = '';
  if (typeof raw.race === 'string' && raw.race.trim() !== '' && raceMode === '') {
    race = raw.race.trim();
  } else if (raceMode === 'system') {
    const systemKey = textOf(raceObj?.system ?? form.raceSystem ?? raw.raceSystem) || HUMAN_RACE_SYSTEMS[0].key;
    const system = HUMAN_RACE_SYSTEMS.find((item) => item.key === systemKey);
    if (!system) fail('未知的种族体系', 'race');
    const raceName = textOf(raceObj?.name ?? form.raceName ?? raw.raceName);
    if (raceName !== '') {
      if (!system.races.includes(raceName)) fail('种族不在所选体系里', 'race');
      race = `${system.label}-${raceName}`;
    }
  } else if (raceMode === 'custom') {
    race = textOf(raceObj?.custom ?? form.raceCustom ?? raw.raceCustom);
  } else if (raceMode !== '') {
    fail('种族方式只能选「从体系里选」或「自己填」', 'race');
  }

  const callTas = listOf(form.callTas ?? raw.callTas, 'callTas');

  const userSrc = isRecord(raw.user) ? raw.user : {};
  const userName = textOf(userSrc.name ?? form.userName ?? raw.userName);
  const userSex = textOf(userSrc.sex ?? form.userSex ?? raw.userSex);
  const userBirthday = textOf(userSrc.birthday ?? userSrc.birth ?? form.userBirth ?? raw.userBirth ?? raw.userBirthday);
  if (userBirthday !== '' && !/^\d{4}-\d{2}-\d{2}$/u.test(userBirthday)) {
    fail('你的生日格式应为 YYYY-MM-DD', 'user.birthday');
  }
  const callYous = listOf(userSrc.callYou ?? userSrc.callYous ?? form.callYous ?? raw.callYous, 'user.callYou');

  const taIsWho = listOf(form.taIsWho ?? raw.taIsWho, 'taIsWho');
  const iAmWho = listOf(form.iAmWho ?? raw.iAmWho, 'iAmWho');
  assertCleanRelationText(taIsWho, '她把你当成什么人');
  assertCleanRelationText(iAmWho, '你把她当成什么人');

  // 世界：手动世界或现实同步都需自然 + 人文（现实同步还要联网抓取城市级 IP 定位与天气）；
  // 种子/种子来源若显式给了就原样保留（不丢 seed/seedSource），缺省由 confirm 的 init-snapshot 按原口径补。
  const worldSrc = isRecord(raw.world) ? raw.world : {};
  const worldSync = raw.worldSync === true || worldSrc.sync === true || worldSrc.mode === 'sync';
  const nature = textOf(worldSrc.nature ?? raw.worldNature);
  const culture = textOf(worldSrc.culture ?? worldSrc.civ ?? raw.worldCulture ?? raw.worldCiv);
  if (nature === '' || culture === '') fail('请选择世界设置：自然与人文都要选', 'world');
  if (!HUMAN_WORLD_NATURES.includes(nature)) {
    fail(`世界设置的自然只能从：${HUMAN_WORLD_NATURES.join('、')}`, 'world.nature');
  }
  if (!HUMAN_WORLD_CULTURES.includes(culture)) {
    fail(`世界设置的人文只能从：${HUMAN_WORLD_CULTURES.join('、')}`, 'world.culture');
  }
  const worldSeed = textOf(worldSrc.seed ?? raw.seed);
  const worldSeedSource = textOf(worldSrc.seedSource ?? raw.seedSource);

  // 15 根轴：全部必填、-3..3 的有限数值（可小数、可为 0＝不偏）；给 axesTouched 时也必须全部为 true。
  const touchedSrc = raw.axesTouched;
  if (isRecord(touchedSrc)) {
    const untouched = HUMAN_AXIS_IDS.filter((id) => touchedSrc[id] !== true);
    if (untouched.length > 0) {
      fail(`还有 ${untouched.length} 根轴没有拖（每根轴都要拖一下）`, 'axes', '把 15 根轴都拖一遍');
    }
  } else if (Array.isArray(touchedSrc)) {
    const untouchedCount = HUMAN_AXES.filter((_, index) => touchedSrc[index] !== true).length;
    if (untouchedCount > 0) fail(`还有 ${untouchedCount} 根轴没有拖（每根轴都要拖一下）`, 'axes');
  }
  const rawAxes = raw.axes ?? form.axes;
  let axesSource = rawAxes;
  if (Array.isArray(rawAxes)) {
    if (rawAxes.length !== HUMAN_AXES.length) {
      fail(`15 根轴都要拖一下（现在只有 ${rawAxes.length} 根）`, 'axes');
    }
    axesSource = Object.fromEntries(HUMAN_AXIS_IDS.map((id, index) => [id, rawAxes[index]]));
  }
  if (!isRecord(axesSource)) fail('15 根轴还没有填写（每根轴都要拖一下）', 'axes');
  const axes = {};
  const missingAxes = [];
  const invalidAxes = [];
  for (const axis of HUMAN_AXES) {
    const rawValue = axesSource[axis.id];
    if (rawValue === undefined || rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '')) {
      missingAxes.push(axis.id);
      continue;
    }
    const value = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
    if (!Number.isFinite(value) || value < -3 || value > 3) {
      invalidAxes.push(axis.id);
      continue;
    }
    axes[axis.id] = value === 0 ? 0 : value;
  }
  if (missingAxes.length > 0) {
    fail(`还有 ${missingAxes.length} 根轴没有拖（每根轴都要拖一下）`, 'axes', '把 15 根轴都拖一遍');
  }
  if (invalidAxes.length > 0) {
    fail('15 根轴的取值必须是 -3 到 3 的有限数值', 'axes');
  }

  const appearance = textOf(raw.appearance ?? form.appearance);
  const habit = textOf(raw.habit ?? form.habit);
  const rawMemory = raw.memory ?? raw.prose ?? raw.initialMemory ?? form.memory ?? form.prose;
  if (rawMemory !== undefined && rawMemory !== null && typeof rawMemory !== 'string') {
    fail('初始记忆必须是文字', 'memory');
  }
  const memory = multilineOf(rawMemory);

  const displayName = typedName === '' ? '未命名' : typedName;
  return {
    typedName,
    displayName,
    sex,
    age,
    race,
    raceNote: HUMAN_RACE_NOTES[race] || '',
    callTas,
    user: { name: userName, sex: userSex, birthday: userBirthday, callYou: callYous },
    taIsWho,
    iAmWho,
    iAmWhoJoined: iAmWho.join('、'),
    world: {
      nature,
      culture,
      sync: worldSync,
      ...(worldSeed === '' ? {} : { seed: worldSeed }),
      ...(worldSeedSource === '' ? {} : { seedSource: worldSeedSource }),
    },
    axes,
    appearance,
    habit,
    memory,
    workspacePath,
  };
}

/** 极性串（8 位 L/R）＋带符号增益生成；优先复用已编译 init-preset。 */
async function presetOfBits(bits, gains, dataDir) {
  try {
    ensureCompiledDataPaths(dataDir);
    const mod = await import('../../../app/dist/adapters/init-preset.js');
    if (mod && typeof mod.presetPreview === 'function') {
      const preview = mod.presetPreview(bits, gains);
      return {
        classId: preview.classId,
        version: preview.version,
        values: preview.values,
        pending: preview.pending,
      };
    }
  } catch {
    // init-preset → preset-gen 在模块加载期按 cwd 读 app/data/preset-axis.json；
    // 插件运行目录不一定是产品根目录，失败时走下面的等价本地回退。
  }
  return buildPresetLocal(bits, gains, dataDir);
}

/** 与 core/init/preset-gen.js:presetOf/applyGain 同口径的最小纯函数回退（只读显式 dataDir 的数据件）。 */
async function buildPresetLocal(bits, gains, dataDir) {
  const presetAxisPath = join(dataDir, 'preset-axis.json');
  let axisData;
  try {
    axisData = JSON.parse(readFileSync(presetAxisPath, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw new XinyunError('INVALID_INPUT', `读不到预设轴数据件（${presetAxisPath}）：${error instanceof Error ? error.message : String(error)}`, {
      stage: 'human-init',
      retryable: false,
    });
  }
  const { PARAM_RANGE_BANDS } = await import('../../../app/dist/core/compile/param-ranges.js');
  const ranges = new Map(PARAM_RANGE_BANDS.map((band) => [band.id, { low: band.low, high: band.high }]));
  const rangeOf = (paramId) => {
    const range = ranges.get(paramId);
    if (!range) throw new Error(`预设参数缺少取值范围：${paramId}`);
    return range;
  };
  if (!Array.isArray(axisData.axes) || axisData.axes.length !== bits.length) {
    throw new Error(`预设轴数 ${Array.isArray(axisData.axes) ? axisData.axes.length : 0} ≠ 极性位数 ${bits.length}`);
  }
  const norm = {};
  axisData.axes.forEach((axis, index) => {
    const bit = bits[index];
    if (bit !== 'L' && bit !== 'R') throw new Error(`极性非法：${String(bit)}`);
    const pole = bit === 'R' ? axis.poles.right : axis.poles.left;
    const base = pole.endpoint === 'max' ? 1 : 0;
    const outward = pole.endpoint === 'max' ? 1 : -1;
    const gain = gains?.[axis.id] ?? 0;
    if (!Number.isFinite(gain)) throw new Error(`轴「${axis.id}」增益非有限数：${String(gain)}`);
    if (gain * outward < 0) {
      throw new Error(`轴「${axis.id}」增益 ${String(gain)} 越零：预设侧 ${bit} 只能朝退回中点方向偏移`);
    }
    if ((bit === 'R' && base < 0.5) || (bit === 'L' && base > 0.5)) {
      throw new Error(`轴「${axis.id}」输入值不在预设 ${bit} 侧（归一化轴位 ${String(base)}）`);
    }
    norm[axis.id] = 0.5 + (base - 0.5) * Math.min(1, Math.abs(gain));
  });
  const values = {};
  for (const axis of axisData.axes) {
    const t = norm[axis.id];
    for (const paramId of axis.paramIds) {
      const range = rangeOf(paramId);
      values[paramId] = range.low + t * (range.high - range.low);
    }
  }
  for (const formula of axisData.formulas ?? []) {
    const sources = typeof formula.fromAxis === 'string' ? [formula.fromAxis] : formula.fromAxis;
    if (!Array.isArray(sources) || sources.length === 0) throw new Error(`式子 ${formula.paramId} 缺少来源轴`);
    const ends = sources.map((axisId) => {
      const t = norm[axisId];
      if (t === undefined) throw new Error(`式子 ${formula.paramId} 来源轴未知：${axisId}`);
      let moved = formula.orientation === 'maxToMin' ? 1 - t : t;
      if (formula.curve !== undefined) {
        if (formula.curve.kind !== 'pow') throw new Error(`式子 ${formula.paramId} 曲线类型未知`);
        moved **= formula.curve.exp;
      }
      return moved;
    });
    const weights = Array.isArray(formula.weight) ? formula.weight : ends.map(() => 1);
    if (weights.length !== ends.length) throw new Error(`式子 ${formula.paramId} 权重数不匹配`);
    const total = weights.reduce((acc, weight) => acc + weight, 0);
    if (!(total > 0)) throw new Error(`式子 ${formula.paramId} 权重和不可归一`);
    const s = ends.reduce((acc, end, index) => acc + weights[index] * end, 0) / total;
    if (formula.form === 'band') {
      const cuts = axisData?._band?.cutpoints;
      if (!Array.isArray(cuts) || cuts.length < 2) throw new Error(`档位 ${formula.paramId} 缺少切点`);
      values[formula.paramId] = s < cuts[0] ? 'high' : s < cuts[1] ? 'mid' : 'low';
    } else {
      const scale = formula.scale ?? 1;
      const range = rangeOf(formula.paramId);
      const clamped = Math.min(1, Math.max(0, scale * s));
      values[formula.paramId] = range.low + clamped * (range.high - range.low);
    }
  }
  return {
    classId: bits.join(''),
    version: 'preset-gen/v8',
    values,
    pending: [...(axisData.pending ?? [])],
  };
}

/**
 * 人类字段 → 六步建档内部输入（异步：可能动态加载已编译 init-preset）。
 * @param {object} raw 人类字段
 * @param {{ nowIso?: () => string, bornAt?: string, dataDir?: string }} [options]
 */
export async function buildHumanArchiveInputs(raw, options = {}) {
  const human = normalizeHumanInput(raw, { ...(options.allowAnyName === true ? { allowAnyName: true } : {}) });
  const nowIso = typeof options.nowIso === 'function' ? options.nowIso() : new Date().toISOString();
  const bornAt = typeof options.bornAt === 'string' && options.bornAt.trim() !== ''
    ? options.bornAt.trim()
    : String(nowIso).slice(0, 10);
  const dataDir = isNonEmptyText(options.dataDir) ? options.dataDir.trim() : DEFAULT_DATA_DIR;

  // S1–S8 极性位：= 0 约定取 R（gain=0 时 applyGain 退到区间中点，不翻极性）；符号只定侧。
  const bits = HUMAN_AXES.slice(0, 8).map((axis) => (human.axes[axis.id] < 0 ? 'L' : 'R'));
  // 带符号增益 t = value/3 ∈ [-1, +1]：正⇒R/正增益，负⇒L/负增益，0⇒gain=0（不偏）。
  const gains = Object.fromEntries(
    HUMAN_AXES.slice(0, 8).map((axis) => [axis.id, human.axes[axis.id] / 3]),
  );
  const preset = await presetOfBits(bits, gains, dataDir);
  const classId = typeof preset.classId === 'string' && preset.classId !== '' ? preset.classId : bits.join('');

  const poleTexts = HUMAN_AXES.map((axis) => {
    const value = human.axes[axis.id];
    if (value > 0) return `${axis.id}：${axis.right}`;
    if (value < 0) return `${axis.id}：${axis.left}`;
    return `${axis.id}：不偏（两端之间）`;
  });
  // 15 轴连续映射到后端 -100..100（保留两位小数，范围/0 均合法）；P1–P7 只进 profile 数值，不进 preset。
  const backendAxes = Object.fromEntries(
    HUMAN_AXES.map((axis) => [axis.id, Math.round(((human.axes[axis.id] * 100) / 3) * 100) / 100]),
  );

  const name = human.displayName;
  const user = human.user;
  const userGender = user.sex === '其他' ? '其它' : user.sex;

  const identityLines = [];
  identityLines.push('名字：' + name);
  if (human.sex) identityLines.push('生理性别：' + human.sex);
  if (human.race) identityLines.push('种族：' + human.race);
  identityLines.push('创生日期：' + bornAt);
  identityLines.push('创生年龄：' + String(human.age) + ' 岁');
  const appearanceText = [human.raceNote, human.appearance].filter((part) => part !== '').join('；');
  if (appearanceText) identityLines.push('生理外貌：' + appearanceText);
  if (human.callTas.length > 0) identityLines.push('你怎么称呼TA：' + human.callTas.join('、'));
  if (user.callYou.length > 0) identityLines.push('她怎么称呼你：' + user.callYou.join('、'));

  const blocks = {
    identity: identityLines.join('\n'),
    trait: [poleTexts.join('\n'), human.habit].filter((part) => part !== '').join('\n'),
    notice_whitelist: ['日常起居', '情绪起伏', '关系变化'],
    address_terms: [
      human.callTas[0] || name || '你',
      user.callYou[0] || name || '你',
      name || '你',
    ],
  };
  const userLines = [];
  if (user.name) userLines.push('名字：' + user.name);
  if (user.sex) userLines.push('生理性别：' + user.sex);
  if (user.birthday) userLines.push('生日：' + user.birthday);
  if (user.callYou.length > 0) userLines.push('TA怎么称呼你：' + user.callYou.join('、'));
  if (userLines.length > 0) blocks.user = userLines.join('\n');
  if (human.taIsWho.length > 0) blocks.relation_anchor = [...human.taIsWho];

  const deadArchive = {
    name,
    self_claim: name,
    birthday: bornAt,
    user_name: user.name,
    user_gender: userGender,
    user_birth_month: user.birthday ? user.birthday.slice(0, 7) : '',
  };

  const identityFields = {
    sex: human.sex,
    ...(human.race ? { race: human.race } : {}),
    bornAt,
    ageAtBirth: `${human.age} 岁`,
    ...(appearanceText ? { appearance: appearanceText } : {}),
  };
  const personaBlockMap = {
    trait: blocks.trait,
    notice_whitelist: [...blocks.notice_whitelist],
    address_terms: [...blocks.address_terms],
    ...(blocks.relation_anchor ? { relation_anchor: [...blocks.relation_anchor] } : {}),
    ...(user.callYou.length > 0 ? { desired_addresses: [...user.callYou] } : {}),
  };

  const worldPayload = {
    nature: human.world.nature,
    civ: human.world.culture,
    sync: human.world.sync === true,
    ...(human.world.seed === undefined ? {} : { seed: human.world.seed }),
    ...(human.world.seedSource === undefined ? {} : { seedSource: human.world.seedSource }),
  };

  // render 最小策略：初始记忆按行生成 memory；种族外貌、用户名字（非空时）&「你把她当成什么人」各生成一条 cognition。
  const items = [];
  if (human.raceNote) {
    items.push({
      id: RACE_APPEARANCE_COGNITION_ID,
      kind: 'cognition',
      about: 'self',
      text: `生理外貌：${human.raceNote}`,
      why: '种族外貌',
    });
  }
  if (user.name) {
    items.push({
      id: USER_NAME_COGNITION_ID,
      kind: 'cognition',
      about: 'user',
      text: `他的名字：${user.name}`,
      why: '用户名字',
    });
  }
  const memoryLines = [];
  const seenTexts = new Set();
  for (const rawLine of human.memory.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === '') continue;
    const text = truncateChars(line, 80);
    if (seenTexts.has(text)) continue;
    seenTexts.add(text);
    memoryLines.push(text);
    items.push({ kind: 'memory', about: 'self', text, why: '初始记忆' });
  }
  if (human.iAmWhoJoined) {
    items.push({
      id: `${IAM_WHO_COGNITION_ID_PREFIX}${sha12(human.iAmWhoJoined)}`,
      kind: 'cognition',
      about: 'user',
      text: `他认为我是${human.iAmWhoJoined}`,
      why: '你把她当成什么人',
    });
  }
  const freeText = human.memory.trim()
    || human.habit
    || human.appearance
    || `角色「${name}」的初始设定`;

  const renderInput = {
    freeText,
    promptVersion: 'r37-render/v4',
    model: 'settings-ui-human',
    items,
  };

  const draft = {
    classId,
    preset: { version: preset.version, values: preset.values, pending: preset.pending },
    prose: human.memory.trim(),
    archive: { ...deadArchive },
  };

  const archiveInput = {
    archive: { blocks },
    draft,
    deadArchive,
    identity: { schema: 'stable-identity/v1', source: 'init/archive blocks.identity', fields: identityFields },
    personaBlocks: { schema: 'persona-blocks/v1', blocks: personaBlockMap },
    world: worldPayload,
  };

  const profilePayload = {
    name,
    sex: human.sex,
    ageAtBirth: human.age,
    bornAt,
    race: human.race,
    axes: backendAxes,
    identityTags: [],
    callTags: human.callTas,
    user: { name: user.name, sex: user.sex, birthday: user.birthday, callYou: user.callYou[0] || '' },
    world: worldPayload,
    taIsWho: human.taIsWho,
    ...(human.iAmWhoJoined ? { iAmWho: human.iAmWhoJoined } : {}),
  };
  const profileInput = {
    ...profilePayload,
    result: { classId, ...profilePayload, race: human.race, bornAt, ageAtBirth: human.age },
  };

  // 写盘前先用同一套机械校验拦截（人类输入若含参数取值写法等，直接拒绝且不建空档案）。
  try {
    const { validateArchive } = await import('../../../app/dist/core/compile/chain.js');
    const check = validateArchive(archiveInput.archive);
    if (check.status !== 'pass') {
      throw new XinyunError('ARCHIVE_INVALID', `档案内容校验未通过：${check.findings.join('；')}`, {
        stage: 'human-init',
        retryable: false,
        detail: { findings: check.findings },
      });
    }
  } catch (error) {
    if (error instanceof XinyunError) throw error;
    throw new XinyunError('ARCHIVE_INVALID', `档案内容校验失败：${error instanceof Error ? error.message : String(error)}`, {
      stage: 'human-init',
      retryable: false,
    });
  }

  return {
    name,
    bornAt,
    ...(human.workspacePath === null ? {} : { workspacePath: human.workspacePath }),
    human,
    blocks,
    deadArchive,
    draft,
    identity: archiveInput.identity,
    personaBlocks: archiveInput.personaBlocks,
    world: worldPayload,
    profile: profileInput,
    render: renderInput,
    archive: archiveInput,
    preset: { classId, version: preset.version, values: preset.values, pending: preset.pending },
    plan: {
      renderStrategy: 'memory-lines',
      memoryLineCount: memoryLines.length,
      cognitionCount: items.filter((item) => item.kind === 'cognition').length,
      note: '不做模型整理：初始记忆按行生成 memory 条目；种族外貌、用户名字（填了才生成）与「你把她当成什么人」各生成一条 cognition；没有条目时允许空 items。',
      ...(human.workspacePath === null ? { workspacePathSource: 'default' } : { workspacePathSource: 'user', workspacePath: human.workspacePath }),
    },
  };
}

export default { buildHumanArchiveInputs, normalizeHumanInput, HUMAN_AXES, HUMAN_AXIS_IDS };
