/**
 * lib/archive-view.js —— M3-SOT：封存档案只读视图构建 + 档案来源认知派生/同步（纯函数，不直接写盘）
 *
 * 单一事实源口径（详见 docs/SOURCE-OF-TRUTH.md，**权限封存模型**）：
 *  - 档案建立时封存的是权限表（不是把值冻死）：每类事实各有自己的可写者与条件；
 *  - 档案身份/人设/世界/轴/初始记忆：来自封存产物（archive-draft / dead-archive / draft /
 *    identity / persona-blocks / init-state / render-draft / memory），这里只读；
 *  - 用户名字：档案初始值源＝dead-archive.fields.user_name（镜像 draft.archive.user_name /
 *    archive.blocks.user）；当前有效名＝cognition.user 槽 `cog-user-name` > `cog-archive-user-name` >
 *    现有 user 槽条目文本里安全解析出的名字（「他叫 X」/「名字：X」/「他的名字：X」）> 档案初始值；
 *  - 名字：档案初始名只读对照；当前有效名＝角色自改 self 槽 `name:<新名>` 优先，与提示词取名同口径；
 *  - 认知：cognition.json（cognition-store/v1）是唯一存储；角色可在权限表内自改写 stance；档案来源条目
 *    由本模块按档案字段重派生（固定 id 幂等更新；角色自写条目一律保留）。角色自改只落 cognition.json，
 *    不改写封存档案字段。
 *
 * 视图返回给人看的纯文本/中文标签，不含内部 JSON、路径、archiveId/workspaceId/sessionId 或条目 id。
 */

import { createHash } from 'node:crypto';

import { XinyunError } from './errors.js';
import {
  HUMAN_AXES,
  HUMAN_RACE_NOTES,
  USER_NAME_COGNITION_ID,
  RACE_APPEARANCE_COGNITION_ID,
  IAM_WHO_COGNITION_ID_PREFIX,
} from './human-init.js';
import { USER_NAME_SELF_COGNITION_ID, USER_GENDER_SELF_COGNITION_ID, USER_BIRTH_MONTH_SELF_COGNITION_ID } from './self-edit.js';

export {
  USER_NAME_COGNITION_ID,
  USER_NAME_SELF_COGNITION_ID,
  RACE_APPEARANCE_COGNITION_ID,
  IAM_WHO_COGNITION_ID_PREFIX,
};

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

function sha12Of(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
}

/** 渲染草稿里带「档案来源」why 的条目 id（旧档案用 cog-r37/cog-r56 等旧 id，需要一并识别）。 */
export const ARCHIVE_DERIVED_WHYS = Object.freeze(['种族外貌', '用户名字', '你把她当成什么人']);

export function legacyDerivedIdsOf(renderDraft) {
  const items = isRecord(renderDraft) && Array.isArray(renderDraft.items) ? renderDraft.items : [];
  const ids = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.kind !== 'cognition') continue;
    if (typeof item.id !== 'string' || item.id === '') continue;
    if (ARCHIVE_DERIVED_WHYS.includes(item.why)) ids.push(item.id);
  }
  return ids;
}

function lineValueOf(text, key) {
  if (typeof text !== 'string' || text === '') return '';
  const re = new RegExp(`^${key}：(.*)$`, 'mu');
  const match = re.exec(text);
  return match === null ? '' : (match[1] ?? '').trim();
}

function linesOfText(text) {
  if (typeof text !== 'string') return [];
  return text.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== '');
}

function splitList(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => item.trim());
  if (typeof value === 'string' && value.trim() !== '') {
    return value.split(/[、,，；;\n]/u).map((item) => item.trim()).filter((item) => item !== '');
  }
  return [];
}

function displayNameOf(value) {
  const text = textOf(value);
  return text === '' ? '未命名' : text;
}

/**
 * 角色当前有效名的唯一取名口径（导出供查看页、提示词与 DSH 会话标题同步共用；不得复制第二份）：
 *  - `self` 槽里 `id=name:<新名>` 优先，其次文本以「我叫…」开头；
 *  - 都没有 ⇒ 回落档案初始名（`dead-archive.fields.name` → `draft.archive.name` → `blocks.identity` 名字行）；
 *  - 仍为空 ⇒ `未命名`。
 */
export function resolveEffectiveRoleName(input = {}) {
  const dead = isRecord(input.deadArchive) ? input.deadArchive : {};
  const deadFields = isRecord(dead.fields) ? dead.fields : {};
  const draftObj = isRecord(input.draft) ? input.draft : {};
  const draftArchive = isRecord(draftObj.archive) ? draftObj.archive : {};
  const archiveDraftObj = isRecord(input.archiveDraft) ? input.archiveDraft : {};
  const archiveObj = isRecord(archiveDraftObj.archive) ? archiveDraftObj.archive : {};
  const blocks = isRecord(archiveObj.blocks) ? archiveObj.blocks : {};
  const identityText = typeof blocks.identity === 'string' ? blocks.identity : '';
  const rawName = textOf(deadFields.name) || textOf(draftArchive.name) || lineValueOf(identityText, '名字');
  const currentSlots = isRecord(input.cognition) && isRecord(input.cognition.slots) ? input.cognition.slots : {};
  const selfName = selfNameFromCognition(currentSlots);
  return {
    effectiveName: displayNameOf(selfName !== '' ? selfName : rawName),
    initialName: displayNameOf(rawName),
    fromCognition: selfName !== '',
    rawInitialName: rawName,
  };
}

/** 角色自改名字的取名逻辑——与 `lib/speech-prompt-core.js` 的 selfNameFromCognition 同口径：
 * `self` 槽里 `id=name:<新名>` 优先，其次文本以「我叫…」开头；都没有 ⇒ 空串（回落建档名）。
 */
export function selfNameFromCognition(slots) {
  if (!isRecord(slots) || !Array.isArray(slots.self)) return '';
  for (const row of slots.self) {
    if (!isRecord(row)) continue;
    const id = typeof row.id === 'string' ? row.id : '';
    if (id.startsWith('name:')) return id.slice('name:'.length);
    const match = /^我叫(.+)$/u.exec(textOf(row.text));
    if (match !== null && match[1] !== undefined) return match[1].trim();
  }
  return '';
}

const USER_NAME_CAPTURE = '([^，,。；;、\\n\\r（()）【】\\[\\]]+)';
const USER_NAME_TEXT_PATTERNS = Object.freeze([
  new RegExp(`他的名字\\s*[：:]\\s*${USER_NAME_CAPTURE}`, 'u'),
  new RegExp(`(?:^|[，,。；;\\s])名字\\s*[：:]\\s*${USER_NAME_CAPTURE}`, 'u'),
  new RegExp(`(?:^|[，,。；;\\s])用户名\\s*[：:]\\s*${USER_NAME_CAPTURE}`, 'u'),
  new RegExp(`(?:^|[，,。；;\\s])他叫\\s*${USER_NAME_CAPTURE}`, 'u'),
]);

/**
 * 从 user 槽条目文本里安全解析用户名（不把整句当名字；不猜没有名字标记的文本）。
 * 支持：「他的名字：X」「名字：X」「用户名：X」「他叫 X，…」；取首个候选，遇标点/括号即止。
 */
export function parseUserNameFromText(text) {
  const raw = textOf(text);
  if (raw === '') return '';
  for (const pattern of USER_NAME_TEXT_PATTERNS) {
    const match = pattern.exec(raw);
    if (match === null) continue;
    let candidate = (match[1] ?? '').trim();
    candidate = candidate.replace(/^[「『"“'']+|[」』"”'']+$/gu, '').trim();
    if (candidate === '') continue;
    if ([...candidate].length > 40) continue;
    if (/[，,。；;、]/u.test(candidate)) continue;
    return candidate;
  }
  return '';
}

function archiveUserNameOf(input = {}) {
  const dead = isRecord(input.deadArchive) ? input.deadArchive : {};
  const deadFields = isRecord(dead.fields) ? dead.fields : {};
  const draftObj = isRecord(input.draft) ? input.draft : {};
  const draftArchive = isRecord(draftObj.archive) ? draftObj.archive : {};
  const archiveDraftObj = isRecord(input.archiveDraft) ? input.archiveDraft : {};
  const archiveObj = isRecord(archiveDraftObj.archive) ? archiveDraftObj.archive : {};
  const archiveBlocks = isRecord(archiveObj.blocks) ? archiveObj.blocks : {};
  const deadHasUserName = isRecord(input.deadArchive) && isRecord(input.deadArchive.fields)
    && Object.prototype.hasOwnProperty.call(input.deadArchive.fields, 'user_name');
  const userNameRaw = deadHasUserName
    ? textOf(deadFields.user_name)
    : (textOf(draftArchive.user_name) || lineValueOf(textOf(archiveBlocks.user), '名字'));
  return { userNameRaw, hasUserName: userNameRaw !== '' };
}

/**
 * 用户当前有效名的唯一取名口径（查看页/提示词/客户端共用，不得复制第二份）：
 *  1) `user` 槽 `id=cog-user-name`（角色 type=user_name 写入）；
 *  2) `user` 槽 `id=cog-archive-user-name`（档案来源派生）；
 *  3) 现有 `user` 槽条目文本里安全解析（「他叫 X，…」/「名字：X」/「他的名字：X」），取首个候选；
 *  4) 档案初始 user_name（dead-archive.fields.user_name → draft.archive.user_name → archive.blocks.user 名字行）；
 *  5) 仍为空 ⇒ 显示「未命名」。
 */
export function resolveEffectiveUserName(input = {}) {
  const { userNameRaw, hasUserName } = archiveUserNameOf(input);
  const currentSlots = isRecord(input.cognition) && isRecord(input.cognition.slots) ? input.cognition.slots : {};
  const userRows = Array.isArray(currentSlots.user) ? currentSlots.user.filter(isRecord) : [];
  let effectiveRow = null;
  let effectiveName = '';
  for (const id of [USER_NAME_SELF_COGNITION_ID, USER_NAME_COGNITION_ID]) {
    const row = userRows.find((item) => (typeof item.id === 'string' ? item.id : '') === id);
    if (row === undefined) continue;
    const parsed = parseUserNameFromText(row.text);
    if (parsed !== '') {
      effectiveRow = row;
      effectiveName = parsed;
      break;
    }
  }
  if (effectiveRow === null) {
    for (const row of userRows) {
      const parsed = parseUserNameFromText(row.text);
      if (parsed !== '') {
        effectiveRow = row;
        effectiveName = parsed;
        break;
      }
    }
  }
  const initialDisplay = displayNameOf(userNameRaw);
  const fromCognition = effectiveRow !== null && effectiveName !== '';
  const effectiveDisplay = displayNameOf(fromCognition ? effectiveName : userNameRaw);
  const currentText = effectiveRow === null ? null : textOf(effectiveRow.text);
  return {
    effectiveName: fromCognition ? effectiveName : userNameRaw,
    displayName: effectiveDisplay,
    initialName: userNameRaw,
    initialDisplayName: initialDisplay,
    nameChanged: effectiveDisplay !== initialDisplay,
    fromCognition,
    currentText,
    initialText: hasUserName ? `他的名字：${userNameRaw}` : null,
    hasArchiveName: hasUserName,
  };
}

/**
 * 对方档案的其他可变事实（性别／生日月份）：与 user_name 同一投影口径。
 *  - `user` 槽确定性 id（角色通过 type=user_gender / user_birth_month 写入）优先；
 *  - 其次在 user 槽文本里安全解析「他的性别：X」「他的生日月份：YYYY-MM」；
 *  - 再退回档案初始字段（dead-archive.fields → draft.archive）；
 *  - 都没有 ⇒ 空串（不编造）。
 */
export function resolveEffectiveUserProfile(input = {}) {
  const dead = isRecord(input.deadArchive) ? input.deadArchive : {};
  const deadFields = isRecord(dead.fields) ? dead.fields : {};
  const draftObj = isRecord(input.draft) ? input.draft : {};
  const draftArchive = isRecord(draftObj.archive) ? draftObj.archive : {};
  const initialGender = textOf(deadFields.user_gender) || textOf(draftArchive.user_gender);
  const initialBirthMonth = textOf(deadFields.user_birth_month) || textOf(draftArchive.user_birth_month);
  const currentSlots = isRecord(input.cognition) && isRecord(input.cognition.slots) ? input.cognition.slots : {};
  const userRows = Array.isArray(currentSlots.user) ? currentSlots.user.filter(isRecord) : [];
  const rowsOf = (id) => userRows
    .filter((row) => (typeof row.id === 'string' ? row.id : '') === id)
    .map((row) => textOf(row.text))
    .filter((text) => text !== '');
  const pick = (id, pattern) => {
    for (const row of userRows) {
      if ((typeof row.id === 'string' ? row.id : '') !== id) continue;
      const m = pattern.exec(textOf(row.text));
      if (m !== null && (m[1] ?? '').trim() !== '') return m[1].trim();
    }
    for (const text of userRows.map((row) => textOf(row.text)).filter((t) => t !== '')) {
      const m = pattern.exec(text);
      if (m !== null && (m[1] ?? '').trim() !== '') return m[1].trim();
    }
    return '';
  };
  const fromCognitionGender = pick(USER_GENDER_SELF_COGNITION_ID, /(?:他的|她的|ta的|TA的)?(?:生理性别|性别)\s*[：:]\s*([^，,。；;\n\r]+)/u);
  const fromCognitionBirth = pick(USER_BIRTH_MONTH_SELF_COGNITION_ID, /(?:他的|她的|ta的|TA的)?(?:生日月份|生日|出生年月)\s*[：:]\s*([^，,。；;\n\r]+)/u);
  const gender = fromCognitionGender !== '' ? fromCognitionGender : initialGender;
  const birthMonth = fromCognitionBirth !== '' ? fromCognitionBirth : initialBirthMonth;
  return {
    gender,
    birthMonth,
    initialGender,
    initialBirthMonth,
    genderFromCognition: fromCognitionGender !== '',
    birthMonthFromCognition: fromCognitionBirth !== '',
    genderChanged: gender !== initialGender,
    birthMonthChanged: birthMonth !== initialBirthMonth,
  };
}

/**
 * 当前有效称呼词表（他叫你／你叫他／你自称）：单一取名口径。
 * 建档默认值（空／未命名／你／等于初始名）跟随当前有效名；自定义称呼原样保留。
 * 查看页与提示词必须共用本函数，避免名字改了、称呼还停在「未命名」。
 */
export function resolveEffectiveAddressTerms(input = {}) {
  const personaBlocks = isRecord(input.personaBlocks) ? input.personaBlocks : {};
  const persona = isRecord(personaBlocks.blocks) ? personaBlocks.blocks : {};
  const archiveDraftObj = isRecord(input.archiveDraft) ? input.archiveDraft : {};
  const archiveObj = isRecord(archiveDraftObj.archive) ? archiveDraftObj.archive : {};
  const archiveBlocks = isRecord(archiveObj.blocks) ? archiveObj.blocks : {};
  const rawPersona = Array.isArray(persona.address_terms) ? persona.address_terms : [];
  const rawArchive = Array.isArray(archiveBlocks.address_terms) ? archiveBlocks.address_terms : [];
  const raw = [0, 1, 2].map((index) => textOf(rawPersona[index] ?? rawArchive[index] ?? ''));
  const role = resolveEffectiveRoleName(input);
  const user = resolveEffectiveUserName(input);
  const initialName = role.initialName;
  const initialUser = user.initialDisplayName;
  const effectiveRole = role.effectiveName;
  const effectiveUser = user.fromCognition || user.hasArchiveName
    ? (user.effectiveName !== '未命名' ? user.effectiveName : '')
    : '';
  const isDefaultRole = (value) => value === '' || value === '未命名' || value === '你' || value === initialName;
  const isDefaultUser = (value) => value === '' || value === '未命名' || value === '你'
    || value === initialName || (initialUser !== '' && value === initialUser);
  const terms = [...raw];
  terms[0] = isDefaultRole(raw[0]) ? effectiveRole : raw[0];
  terms[1] = isDefaultUser(raw[1]) ? (effectiveUser !== '' ? effectiveUser : (raw[1] === '' ? '你' : raw[1])) : raw[1];
  terms[2] = isDefaultRole(raw[2]) ? effectiveRole : raw[2];
  return {
    terms,
    initialTerms: raw,
    roleName: effectiveRole,
    userName: effectiveUser,
    changed: terms.some((term, index) => term !== raw[index]),
  };
}

/** 某个认知槽的当前文本行（空行剔除；不改存储）。 */
export function effectiveSlotTextsOf(slots, slot) {
  if (!isRecord(slots) || !Array.isArray(slots[slot])) return [];
  return slots[slot]
    .filter(isRecord)
    .map((row) => textOf(row.text))
    .filter((text) => text !== '');
}

/** 认知槽文本 → 人读条目数组（支持一条里用分号/换行写多层关系）。 */
export function joinSlotList(rows) {
  return rows
    .flatMap((text) => text.split(/[；;\n\r]+/u))
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** 从档案字段派生「档案来源的认知条目」（不读/不改 cognition 存储本身）。 */
export function deriveArchiveCognitions({ deadArchive, draft, identity, archive, archiveDraft, initState, renderDraft }) {
  void renderDraft;
  const out = [];
  const deadFields = isRecord(deadArchive) && isRecord(deadArchive.fields) ? deadArchive.fields : {};
  const draftArchive = isRecord(draft) && isRecord(draft.archive) ? draft.archive : {};
  const identityFields = isRecord(identity) && isRecord(identity.fields) ? identity.fields : {};
  const archiveObj = isRecord(archive) ? archive : (isRecord(archiveDraft) && isRecord(archiveDraft.archive) ? archiveDraft.archive : {});
  const archiveBlocks = isRecord(archiveObj.blocks) ? archiveObj.blocks : {};

  // 1) 种族外貌（来自 identity.fields.race；与 human-init 最小策略同口径）
  const race = textOf(identityFields.race) || lineValueOf(archiveBlocks.identity, '种族');
  const raceNote = race === '' ? '' : (HUMAN_RACE_NOTES[race] || '');
  if (raceNote !== '') {
    out.push({
      id: RACE_APPEARANCE_COGNITION_ID,
      about: 'self',
      text: `生理外貌：${raceNote}`,
      why: '种族外貌',
    });
  }

  // 2) 用户名字（来自 dead-archive.fields.user_name；仅该字段缺失时才退回 draft.archive.user_name）；
  //    名字为空 ⇒ 不编造认知条目。
  const deadHasUserName = isRecord(deadArchive) && isRecord(deadArchive.fields)
    && Object.prototype.hasOwnProperty.call(deadArchive.fields, 'user_name');
  const userName = deadHasUserName ? textOf(deadFields.user_name) : textOf(draftArchive.user_name);
  if (userName !== '') {
    out.push({
      id: USER_NAME_COGNITION_ID,
      about: 'user',
      text: `他的名字：${userName}`,
      why: '用户名字',
    });
  }

  // 3) 「你把她当成什么人」（来自 profile 结果；建档后不可编辑，但编辑提交时保持幂等）
  const iAmWho = textOf(initState?.steps?.profile?.result?.iAmWho);
  if (iAmWho !== '') {
    out.push({
      id: `${IAM_WHO_COGNITION_ID_PREFIX}${sha12Of(iAmWho)}`,
      about: 'user',
      text: `他认为我是${iAmWho}`,
      why: '你把她当成什么人',
    });
  }
  return out;
}

/**
 * 把档案来源的认知条目同步进 cognition-store/v1 文档（纯函数，幂等）。
 * - 只新增/更新/删除「档案来源」的 id；其他（角色自写/运行期）条目原样保留；
 * - 目标条目已存在且文本一致 ⇒ 不改（changed:false，调用方不写盘）；
 * - currentDoc 为 null 且无目标条目 ⇒ changed:false，不创建空文件。
 */
export function syncArchiveCognition(currentDoc, desired, legacyIds = []) {
  if (currentDoc !== null && currentDoc !== undefined && !isRecord(currentDoc)) {
    throw new XinyunError('FILE_CORRUPT', '认知层文件不是 JSON 对象，拒绝同步（不静默清空）', {
      stage: 'archive-admin', retryable: false,
    });
  }
  if (currentDoc !== null && currentDoc !== undefined && currentDoc.slots !== undefined && !isRecord(currentDoc.slots)) {
    throw new XinyunError('FILE_CORRUPT', '认知层 slots 必须是对象，拒绝同步（不静默清空）', {
      stage: 'archive-admin', retryable: false,
    });
  }
  const hasCurrent = currentDoc !== null && currentDoc !== undefined;
  const next = hasCurrent
    ? structuredClone(currentDoc)
    : { schema: 'cognition-store/v1', slots: {} };
  if (typeof next.schema !== 'string' || next.schema === '') next.schema = 'cognition-store/v1';
  if (!isRecord(next.slots)) next.slots = {};

  const desiredList = Array.isArray(desired) ? desired.filter((item) => isRecord(item) && typeof item.id === 'string' && item.id !== '' && typeof item.about === 'string' && typeof item.text === 'string') : [];
  const desiredById = new Map(desiredList.map((item) => [item.id, item]));
  const managed = new Set([USER_NAME_COGNITION_ID, RACE_APPEARANCE_COGNITION_ID]);
  for (const id of Array.isArray(legacyIds) ? legacyIds : []) {
    if (typeof id === 'string' && id !== '') managed.add(id);
  }
  for (const id of desiredById.keys()) managed.add(id);
  for (const [slot, list] of Object.entries(next.slots)) {
    void slot;
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!isRecord(row) || typeof row.id !== 'string') continue;
      if (row.id.startsWith('cog-r56-iam-who-') || row.id.startsWith('cog-r56-user-name-') || row.id.startsWith('cog-archive-')) {
        managed.add(row.id);
      }
    }
  }
  const obsolete = new Set([...managed].filter((id) => !desiredById.has(id)));

  let changed = false;
  let added = 0;
  let updated = 0;
  let removed = 0;

  // 1) 删掉过期的档案来源条目（保留其他条目原样）
  for (const [slot, list] of Object.entries(next.slots)) {
    if (!Array.isArray(list)) continue;
    const filtered = list.filter((row) => !(isRecord(row) && typeof row.id === 'string' && obsolete.has(row.id)));
    if (filtered.length !== list.length) {
      removed += list.length - filtered.length;
      next.slots[slot] = filtered;
      changed = true;
    }
  }

  // 2) 逐条确保目标条目存在且文本一致
  for (const item of desiredList) {
    const slotName = item.about;
    let foundSlot = null;
    let foundIndex = -1;
    for (const [slot, list] of Object.entries(next.slots)) {
      if (!Array.isArray(list)) continue;
      const index = list.findIndex((row) => isRecord(row) && row.id === item.id);
      if (index >= 0) {
        foundSlot = slot;
        foundIndex = index;
        break;
      }
    }
    if (foundSlot !== null && foundIndex >= 0) {
      const row = next.slots[foundSlot][foundIndex];
      const currentText = typeof row.text === 'string' ? row.text : '';
      const sameSlot = foundSlot === slotName;
      const sameText = currentText === item.text;
      if (!sameSlot || !sameText) {
        if (!sameSlot) {
          next.slots[foundSlot] = next.slots[foundSlot].filter((_, index) => index !== foundIndex);
        }
        const baseRow = sameSlot ? { ...row } : { id: item.id, mutability: 'stance', basis: [] };
        const updatedRow = {
          ...baseRow,
          id: item.id,
          text: item.text,
          mutability: typeof baseRow.mutability === 'string' && baseRow.mutability !== '' ? baseRow.mutability : 'stance',
          basis: Array.isArray(baseRow.basis) ? baseRow.basis : [],
        };
        if (sameSlot) {
          next.slots[slotName][foundIndex] = updatedRow;
        } else {
          if (!Array.isArray(next.slots[slotName])) next.slots[slotName] = [];
          next.slots[slotName].push(updatedRow);
        }
        updated += 1;
        changed = true;
      }
      continue;
    }
    if (!Array.isArray(next.slots[slotName])) next.slots[slotName] = [];
    next.slots[slotName].push({
      id: item.id,
      text: item.text,
      mutability: 'stance',
      basis: [],
    });
    added += 1;
    changed = true;
  }

  if (!hasCurrent && !changed) {
    return { changed: false, doc: null, added: 0, updated: 0, removed: 0 };
  }
  return { changed, doc: next, added, updated, removed };
}

const EMOTION_LABELS = Object.freeze({
  emo_joy: '喜悦',
  emo_sadness: '悲伤',
  emo_acceptance: '接纳',
  emo_disgust: '厌恶',
  emo_fear: '恐惧',
  emo_anger: '愤怒',
  emo_surprise: '惊讶',
  emo_relief: '宽慰',
  emo_approach: '亲近',
  emo_distance: '疏远',
});

const AFFECTION_LABELS = Object.freeze({
  aff_intimacy: '亲密',
  aff_trust: '信任',
  aff_commitment: '承诺',
  aff_longing: '渴望',
  aff_attach_anx: '依恋焦虑',
  aff_attach_avo: '依恋回避',
});

const DERIVED_LABELS = Object.freeze({
  valence: '正负',
  ambivalence: '矛盾',
  arousal: '激活',
});

const SLOT_LABELS = Object.freeze({
  self: '她对自己的认知',
  user: '她对他的认知',
  world: '她对外部世界的认知',
  relation: '她认定的关系',
  self_preference: '她的喜好',
  self_habit: '她的习惯',
  user_preference: '他的喜好',
  user_habit: '他的习惯',
  appearance: '可改外貌',
});

const MUTABILITY_LABELS = Object.freeze({
  objective: '客观（只读）',
  belief: '信念（慢改）',
  stance: '主观（一念可改）',
});

function slotLabelOf(slot) {
  return SLOT_LABELS[slot] || '其他认知';
}

function parseAxisLevel(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const level = Math.abs(raw) <= 3 ? raw : (raw / 100) * 3;
  return Math.max(-3, Math.min(3, round2(level)));
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function buildStateSummary(snapshot) {
  const character = isRecord(snapshot) && isRecord(snapshot.character) ? snapshot.character : null;
  if (character === null) return null;
  const turn = isRecord(snapshot) && Number.isInteger(snapshot.turn) ? snapshot.turn : null;
  const emotion = isRecord(character.emotion) ? character.emotion : null;
  const affection = isRecord(character.affection) ? character.affection : null;
  const derived = isRecord(character.derived) ? character.derived : null;
  const emotions = emotion === null
    ? []
    : Object.entries(EMOTION_LABELS)
      .map(([id, label]) => (typeof emotion[id] === 'number' && Number.isFinite(emotion[id])
        ? { label, value: round2(emotion[id]) }
        : null))
      .filter((item) => item !== null)
      .sort((a, b) => b.value - a.value)
      .slice(0, 3);
  const affections = affection === null
    ? []
    : Object.entries(AFFECTION_LABELS)
      .map(([id, label]) => (typeof affection[id] === 'number' && Number.isFinite(affection[id])
        ? { label, value: round2(affection[id]) }
        : null))
      .filter((item) => item !== null);
  const derivedRows = derived === null
    ? []
    : Object.entries(DERIVED_LABELS)
      .map(([id, label]) => (typeof derived[id] === 'number' && Number.isFinite(derived[id])
        ? { label, value: round2(derived[id]) }
        : null))
      .filter((item) => item !== null);
  if (emotions.length === 0 && affections.length === 0 && derivedRows.length === 0 && turn === null) return null;
  return { turn, emotions, affections, derived: derivedRows };
}

/**
 * 构建只读档案视图（纯函数）。输入为已读取的盘上对象（缺文件传 null）。
 * 返回对象不含任何内部 id/路径/JSON 原文；空名字统一显示「未命名」。
 */
export function buildArchiveView(input = {}) {
  const {
    archive = null,
    deadArchive = null,
    draft = null,
    archiveDraft = null,
    identity: identityInput = null,
    personaBlocks: personaInput = null,
    renderDraft = null,
    initState = null,
    memory = null,
    cognition = null,
    snapshot = null,
  } = input;

  const archiveDraftObj = isRecord(archiveDraft) ? archiveDraft : {};
  const dead = isRecord(deadArchive) ? deadArchive : {};
  const deadFields = isRecord(dead.fields) ? dead.fields : {};
  const draftObj = isRecord(draft) ? draft : {};
  const draftArchive = isRecord(draftObj.archive) ? draftObj.archive : {};
  const archiveBlocks = isRecord(archiveDraftObj.archive) && isRecord(archiveDraftObj.archive.blocks)
    ? archiveDraftObj.archive.blocks
    : {};
  const identity = isRecord(identityInput) ? identityInput : (isRecord(archiveDraftObj.identity) ? archiveDraftObj.identity : {});
  const identityFields = isRecord(identity.fields) ? identity.fields : {};
  const personaBlocks = isRecord(personaInput) ? personaInput : (isRecord(archiveDraftObj.personaBlocks) ? archiveDraftObj.personaBlocks : {});
  const persona = isRecord(personaBlocks.blocks) ? personaBlocks.blocks : {};
  const identityText = typeof archiveBlocks.identity === 'string' ? archiveBlocks.identity : '';
  const currentSlots = isRecord(cognition) && isRecord(cognition.slots) ? cognition.slots : {};

  const rawName = textOf(deadFields.name) || textOf(draftArchive.name) || lineValueOf(identityText, '名字');
  const initialName = displayNameOf(rawName);
  const sex = textOf(identityFields.sex) || lineValueOf(identityText, '生理性别');
  const race = textOf(identityFields.race) || lineValueOf(identityText, '种族');
  const age = textOf(identityFields.ageAtBirth) || lineValueOf(identityText, '创生年龄');
  const initialAppearance = textOf(identityFields.appearance) || lineValueOf(identityText, '生理外貌');
  const traitText = textOf(persona.trait) || textOf(archiveBlocks.trait);
  const initialHabit = linesOfText(traitText).filter((line) => !/^[SP]\d+：/u.test(line)).join('\n');
  // 可改事实：角色自写的认知优先，档案初始值保留对照（与提示词读同一份槽位）。
  const appearanceSlot = effectiveSlotTextsOf(currentSlots, 'appearance');
  const appearance = appearanceSlot.length > 0 ? appearanceSlot.join('；') : initialAppearance;
  const habitSlot = effectiveSlotTextsOf(currentSlots, 'self_habit');
  const habit = habitSlot.length > 0 ? habitSlot.join('\n') : initialHabit;

  const profileResult = isRecord(initState?.steps?.profile?.result) ? initState.steps.profile.result : {};
  const axesSource = isRecord(profileResult.axes)
    ? profileResult.axes
    : (isRecord(snapshot?.initParams?.axes) ? snapshot.initParams.axes : (isRecord(snapshot?.initParams?.axisValues) ? snapshot.initParams.axisValues : null));
  const traitLines = linesOfText(traitText);
  const axes = HUMAN_AXES.map((axis) => {
    let level = axesSource === null ? null : parseAxisLevel(axesSource[axis.id]);
    if (level === null) {
      const prefix = `${axis.id}：`;
      const hit = traitLines.find((line) => line.startsWith(prefix));
      if (hit !== undefined) {
        const poleText = hit.slice(prefix.length).trim();
        if (poleText === axis.right) level = 1;
        else if (poleText === axis.left) level = -1;
      }
    }
    const pole = level === null
      ? '未设置'
      : level > 0 ? axis.right : level < 0 ? axis.left : '不偏（两端之间）';
    return { question: axis.q, pole, level: level === null ? 0 : Math.abs(level) };
  });

  const worldRaw = isRecord(archiveDraftObj.world)
    ? archiveDraftObj.world
    : (isRecord(snapshot?.world) ? snapshot.world : {});
  const world = {
    nature: textOf(worldRaw.nature) || '未设置',
    culture: textOf(worldRaw.civ ?? worldRaw.culture) || '未设置',
  };

  const resolvedUser = resolveEffectiveUserName({ deadArchive: dead, draft: draftObj, archiveDraft: archiveDraftObj, cognition });
  const userNameRaw = resolvedUser.initialName;
  const hasUserName = resolvedUser.hasArchiveName;
  const userName = resolvedUser.displayName;
  const userProfile = resolveEffectiveUserProfile({ deadArchive, draft, cognition });
  const userGender = userProfile.gender || lineValueOf(textOf(archiveBlocks.user), '生理性别');
  const userBirthMonth = userProfile.birthMonth || lineValueOf(textOf(archiveBlocks.user), '生日');
  const resolvedTerms = resolveEffectiveAddressTerms({
    deadArchive, draft, archiveDraft, cognition, personaBlocks,
  });
  const rawDesired = Array.isArray(persona.desired_addresses)
    ? splitList(persona.desired_addresses)
    : splitList(lineValueOf(identityText, '她怎么称呼你'));
  const desiredIsDefault = rawDesired.length === 0 || rawDesired.some((value) => (
    value === '未命名' || value === '你' || value === initialName || value === resolvedUser.initialDisplayName
  ));
  const desiredAddresses = desiredIsDefault ? splitList(resolvedTerms.terms[1]) : rawDesired;
  const initialDesiredAddresses = rawDesired;

  const relationSlot = effectiveSlotTextsOf(currentSlots, 'relation');
  const initialSheTreatsYouAs = Array.isArray(persona.relation_anchor)
    ? splitList(persona.relation_anchor)
    : (Array.isArray(archiveBlocks.relation_anchor) ? splitList(archiveBlocks.relation_anchor) : splitList(profileResult.taIsWho));
  const sheTreatsYouAs = relationSlot.length > 0
    ? joinSlotList(relationSlot)
    : initialSheTreatsYouAs;
  const youTreatHerAs = splitList(profileResult.iAmWho);

  const renderItems = isRecord(renderDraft) && Array.isArray(renderDraft.items) ? renderDraft.items.filter(isRecord) : [];
  const renderMemoryTexts = renderItems
    .filter((item) => item.kind === 'memory' && typeof item.text === 'string' && item.text.trim() !== '')
    .map((item) => item.text.trim());
  const memoryEntries = isRecord(memory) && Array.isArray(memory.entries) ? memory.entries.filter(isRecord) : [];
  const fallbackMemoryTexts = memoryEntries
    .filter((entry) => typeof entry.text === 'string' && entry.text.trim() !== '' && (entry.why === '初始记忆' || entry.source === undefined))
    .map((entry) => entry.text.trim());
  const initialMemories = renderMemoryTexts.length > 0 ? renderMemoryTexts : fallbackMemoryTexts;

  const desired = deriveArchiveCognitions({ deadArchive: dead, draft: draftObj, identity, archive: archiveDraftObj.archive, initState, renderDraft });
  const currentIds = new Set();
  for (const list of Object.values(currentSlots)) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (isRecord(row) && typeof row.id === 'string' && row.id !== '') currentIds.add(row.id);
    }
  }
  // 旧档案的种族外貌条目 id 可能是 cog-r37-…：若当前条目存在且渲染草稿 why 相同，用它来对齐。
  const resolvedDesired = desired.map((item) => {
    if (currentIds.has(item.id)) return item;
    const legacy = renderItems.find((row) => row.kind === 'cognition' && row.why === item.why && typeof row.id === 'string' && currentIds.has(row.id));
    return legacy === undefined ? item : { ...item, id: legacy.id };
  });
  const desiredById = new Map(resolvedDesired.map((item) => [item.id, item]));
  const renderCognitionById = new Map();
  for (const item of renderItems) {
    if (item.kind === 'cognition' && typeof item.id === 'string' && typeof item.text === 'string') {
      renderCognitionById.set(item.id, item);
    }
  }

  const slotOrder = ['self', 'user', 'world', 'relation', 'self_preference', 'self_habit'];
  const orderedSlots = [
    ...slotOrder.filter((slot) => Array.isArray(currentSlots[slot])),
    ...Object.keys(currentSlots).filter((slot) => !slotOrder.includes(slot) && Array.isArray(currentSlots[slot])),
  ];
  const cognitionEntries = [];
  const seenIds = new Set();
  for (const slot of orderedSlots) {
    for (const row of currentSlots[slot]) {
      if (!isRecord(row)) continue;
      const id = typeof row.id === 'string' ? row.id : '';
      const text = typeof row.text === 'string' ? row.text : '';
      const derivedItem = id !== '' ? desiredById.get(id) : undefined;
      const renderItem = id !== '' ? renderCognitionById.get(id) : undefined;
      const initialText = derivedItem !== undefined
        ? derivedItem.text
        : (renderItem !== undefined && typeof renderItem.text === 'string' ? renderItem.text : null);
      const changed = initialText !== null && text !== initialText;
      const sourceLabel = derivedItem !== undefined
        ? '档案来源'
        : (initialText !== null ? '建档初始认知' : '角色自写/运行期认知');
      cognitionEntries.push({
        slotLabel: slotLabelOf(slot),
        text,
        currentText: text,
        initialText,
        changed,
        removed: false,
        sourceLabel,
        mutabilityLabel: MUTABILITY_LABELS[row.mutability] || MUTABILITY_LABELS.stance,
      });
      if (id !== '') seenIds.add(id);
    }
  }
  for (const item of resolvedDesired) {
    if (seenIds.has(item.id)) continue;
    cognitionEntries.push({
      slotLabel: slotLabelOf(item.about),
      text: '',
      currentText: null,
      initialText: item.text,
      changed: true,
      removed: true,
      sourceLabel: '档案来源',
      mutabilityLabel: MUTABILITY_LABELS.stance,
    });
  }

  const expectedUserNameText = resolvedUser.initialText;
  const currentUserNameText = resolvedUser.currentText;
  const userNameChanged = resolvedUser.effectiveName !== userNameRaw
    || expectedUserNameText !== currentUserNameText;
  const userNameCognition = {
    displayName: userName,
    hasArchiveName: hasUserName,
    initialText: expectedUserNameText,
    currentText: currentUserNameText,
    effectiveText: currentUserNameText,
    changed: userNameChanged,
    removed: expectedUserNameText !== null && currentUserNameText === null,
    note: expectedUserNameText === null && currentUserNameText === null
      ? '档案未填用户名字：显示为「未命名」，不生成认知条目。'
      : (expectedUserNameText === null
        ? `角色已记下你的名字「${userName}」（当前有效认知）；档案初始值未填，封存档案未被改写。`
        : (expectedUserNameText === currentUserNameText && resolvedUser.effectiveName === userNameRaw
          ? '当前认知与档案一致。'
          : (currentUserNameText === null
            ? '当前认知中没有这条（可能被角色删除或旧档案未同步）；封存档案未被改写。'
            : '角色已修改该认知（stance）；下方同时展示档案初始值与当前有效值，封存档案未被改写。'))),
  };

  const stateSummary = buildStateSummary(snapshot);

  // 权限封存：角色可在权限表内改自己的名字（self 槽 name:<新名>）与认知；
  // 档案字段仍是初始值（只读对照），当前有效名 = 角色自改名优先，其次档案名（与 DSH 会话标题同源）。
  const resolvedName = resolveEffectiveRoleName({ deadArchive: dead, draft: draftObj, archiveDraft: archiveDraftObj, cognition });
  const selfName = resolvedName.fromCognition
    ? (selfNameFromCognition(currentSlots) || resolvedName.effectiveName)
    : '';
  const effectiveName = resolvedName.effectiveName;
  const nameChanged = effectiveName !== initialName;
  const nameInfo = {
    initialName,
    currentName: effectiveName,
    changed: nameChanged,
    fromCognition: selfName !== '',
    note: selfName === ''
      ? '当前有效名来自封存档案初始值。'
      : (nameChanged
        ? '角色已自改名字：当前有效名与档案初始名不一致，初始名保留对照；封存档案未被改写。'
        : '角色写下的名字与档案初始名一致。'),
  };

  return {
    readOnly: true,
    sealed: archive !== null && isRecord(archive.manifest) && isRecord(archive.manifest.state)
      ? archive.manifest.state.sealed === true
      : false,
    name: effectiveName,
    basic: {
      name: effectiveName, initialName, nameChanged, sex, race, age, appearance, habit,
      initialAppearance, initialHabit,
    },
    axes,
    world,
    user: {
      name: userName,
      initialName: resolvedUser.initialDisplayName,
      nameChanged: resolvedUser.nameChanged,
      gender: userGender,
      birthdayMonth: userBirthMonth,
      initialGender: userProfile.initialGender,
      initialBirthdayMonth: userProfile.initialBirthMonth,
      genderChanged: userProfile.genderChanged,
      birthdayMonthChanged: userProfile.birthMonthChanged,
      desiredAddresses,
      initialDesiredAddresses,
      addressTerms: resolvedTerms.terms,
    },
    relation: {
      sheTreatsYouAs,
      youTreatHerAs,
    },
    initialMemories,
    cognition: {
      entries: cognitionEntries,
      userName: userNameCognition,
      name: nameInfo,
    },
    stateSummary,
  };
}

export default {
  ARCHIVE_DERIVED_WHYS,
  legacyDerivedIdsOf,
  deriveArchiveCognitions,
  syncArchiveCognition,
  buildArchiveView,
  resolveEffectiveRoleName,
  resolveEffectiveUserName,
  resolveEffectiveUserProfile,
  resolveEffectiveAddressTerms,
  effectiveSlotTextsOf,
  joinSlotList,
  parseUserNameFromText,
  selfNameFromCognition,
};
