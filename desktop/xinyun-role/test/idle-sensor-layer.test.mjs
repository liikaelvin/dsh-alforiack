import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { dataDir as realDataDir, makeIo } from './_fixtures.mjs';
import { readActivitySensor, SENSOR_AXIS_IDS } from '../lib/activity-sensor.js';
import { buildIdleCandidates, discoverIdleCapabilities, sanitizeIdleText } from '../lib/idle-candidates.js';
import {
  checkIdleConsent,
  grantIdleConsent,
  idleConsentGate,
  idleConsentPath,
  loadIdleConsent,
  requestIdleConsent,
  revokeIdleConsent,
} from '../lib/idle-consent.js';
import { buildIdlePrompt } from '../lib/idle-prompt.js';

const dataDir = realDataDir;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function listTree(root, current = root, acc = []) {
  if (!existsSync(root)) return acc;
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listTree(root, full, acc);
    else acc.push(full);
  }
  return acc.sort();
}

function snapshotOf({ axisValues = {}, emotion = {}, world = {} } = {}) {
  const axes = { S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80, P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20 };
  const mergedAxes = { ...axes, ...axisValues };
  return {
    schema: 'snapshot/1',
    at: 1797676000,
    turn: 3,
    classId: 'RLRLRLRL',
    initParams: { axes, axisValues: mergedAxes },
    character: {
      emotion: { emo_joy: 1, emo_sadness: 0.9, emo_acceptance: 0.5, emo_disgust: 0.2, emo_fear: 0.1, emo_anger: 0.02, emo_surprise: 0.1, emo_relief: 0, emo_approach: 0.6, emo_distance: 0.07, ...emotion },
      affection: { aff_intimacy: 0.4, aff_trust: 0.36, aff_commitment: 0.08, aff_longing: 0.56, aff_attach_anx: 0.41, aff_attach_avo: 0.25 },
      derived: { valence: 0.43, ambivalence: 0.32, arousal: 0.67 },
    },
    world: { nature: '山地', civ: '孤居', sync: false, section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline', ...world },
  };
}

function makeRuntime(prefix = 'xinyun-idle-layer-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  const now = 1797676813;
  writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
  writeJson(join(runtimeDir, 'turns', '0003.json'), {
    schema: 'xinyun-turn/v1',
    turn: 3,
    at: now - 600,
    user: '我回来了，带你去看海。',
    her: ['好啊。'],
  });
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [
      { id: 'e1', what: '一起去看海', state: 'pending', dueAt: (now + 3600) * 1000, kind: 'explicit', weight: 0.5 },
      { id: 'e2', what: '已经做到的事', state: 'fulfilled', dueAt: (now - 3600) * 1000, kind: 'explicit', weight: 0.5 },
      { id: 'e3', what: '错过的约定', state: 'missed', dueAt: (now - 7200) * 1000, kind: 'implicit', weight: 0.5 },
    ],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store',
    version: 'expectation-chain/v1',
    chains: [
      { id: 'exp:a', topic: '一起去看海', status: 'open', points: [{ at: now - 100 }], lastAt: now - 100, expiresAt: now + 100000 },
      { id: 'exp:b', topic: '过去的事', status: 'closed', points: [], lastAt: now - 900, expiresAt: now - 10 },
    ],
  });
  writeJson(join(runtimeDir, 'cache', 'hibernate.json'), {
    schema: 'cache-partition/v1',
    owner: 'hibernate',
    entries: [{ trace: { trigger: 'turn.commit', at: now - 600, seq: 0 }, owner: 'hibernate', created: now - 600, data: { hibernating: false, lastSeenAt: now - 600, fallAsleepAt: null, wokeAt: null, asleepSeconds: 0, offlineDays: null } }],
  });
  return { root, runtimeDir, now, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/* ────────────────────────── sensor ────────────────────────── */

test('activity-sensor：纯读、首次建基线不把历史当变化，无变化不 wake，有变化才 wake', () => {
  const rt = makeRuntime();
  try {
    const before = listTree(rt.root);
    const first = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(first.schema, 'xinyun-activity-sensor/v1');
    assert.equal(first.firstRun, true);
    assert.deepEqual(first.changes, []);
    assert.equal(first.wake, false, '首次运行只建基线，不把历史全部当新变化');
    assert.equal(first.ok, true, JSON.stringify(first.gaps));
    assert.equal(first.gaps.length, 0);

    // 15 轴语义摘要（S1–S8、P1–P7）：只给语义，不给阈值/当前数值字段
    assert.deepEqual(first.axes.items.map((item) => item.id), [...SENSOR_AXIS_IDS]);
    assert.equal(first.axes.items.length, 15);
    for (const item of first.axes.items) {
      assert.equal(typeof item.question, 'string');
      assert.equal(typeof item.semantic, 'string');
      assert.equal(item.semantic.length > 0, true);
      assert.equal('value' in item, false);
      assert.equal('threshold' in item, false);
    }
    // P2 反向轴：值 -20（偏负）⇒ 「很久都缓不过来」那端
    assert.match(first.axes.items.find((item) => item.id === 'P2').semantic, /很久都缓不过来/u);
    assert.match(first.axes.items.find((item) => item.id === 'S1').semantic, /很怕被丢下/u);

    // 读数面齐全
    assert.equal(first.lastUserActivity.turn, 3);
    assert.equal(first.lastUserActivity.idleSeconds, 600);
    assert.equal(first.world.daypart, '夜晚');
    assert.equal(first.sleep.phase, null);
    assert.equal(first.expectations.pending, 1);
    assert.equal(first.expectations.rows[0].what, '一起去看海');
    assert.equal(first.chains.openCount, 1);
    assert.equal(first.capabilities.status, 'not-provided');

    // 无变化：传回上一次指纹（或整个读数），changes 为空、不 wake
    const again = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now + 5, previousSnapshots: [first.fingerprint] });
    assert.equal(again.firstRun, false);
    assert.deepEqual(again.changes, []);
    assert.equal(again.wake, false);
    const againWithReading = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now + 5, previousSnapshots: [first] });
    assert.deepEqual(againWithReading.changes, []);

    // 有变化：改世界天气＋新增情绪值 ⇒ wake 且 changes 带【变化】
    writeJson(join(rt.runtimeDir, 'snapshot.json'), snapshotOf({ emotion: { emo_joy: 0.4 }, world: { weather: '晴', daypart: '清晨' } }));
    const changed = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now + 60, previousSnapshots: [first] });
    assert.equal(changed.wake, true);
    assert.ok(changed.changes.length >= 2);
    assert.ok(changed.changes.every((change) => change.text.startsWith('【变化】')));
    assert.deepEqual(changed.changes.map((change) => change.kind).sort(), ['emotion', 'world']);

    // 纯读：全程没有写盘/新增文件
    assert.deepEqual(listTree(rt.root), before, 'sensor 不得写盘或建第二状态源');
  } finally {
    rt.cleanup();
  }
});

test('activity-sensor：坏文件 fail-visible 不吞；缺文件记 gaps；能力清单变化计入 changes；不泄漏路径/密钥', () => {
  const rt = makeRuntime();
  try {
    // 传入宿主能力清单（含路径与密钥样式的描述）——输出脱敏、供应商名保留
    const tools = [
      { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } },
      { name: 'weather.lookup', description: '查天气 C:\\Users\\x\\secret.json api_key=supersecret', parameters: {} },
    ];
    const first = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now, tools });
    assert.equal(first.capabilities.status, 'ok');
    assert.equal(first.capabilities.items.length, 2);
    assert.equal(first.capabilities.items.every((item) => item.needsConsent === true), true);
    const raw = JSON.stringify(first);
    assert.equal(raw.includes('C:\\\\Users'), false);
    assert.equal(raw.includes('secret.json'), false);
    assert.equal(raw.includes('supersecret'), false);
    assert.equal(raw.includes('内部路径'), true);
    assert.equal(raw.includes(rt.root), false, '读数不得带内部绝对路径');

    // 能力清单变化 ⇒ changes 只有能力这一项
    const changed = readActivitySensor({
      runtimeDir: rt.runtimeDir,
      dataDir,
      now: rt.now + 10,
      tools: [...tools, { name: 'music.play', description: '放一首歌' }],
      previousSnapshots: [first],
    });
    assert.equal(changed.wake, true);
    assert.deepEqual(changed.changes.map((change) => change.kind), ['capabilities']);

    // 坏文件：snapshot.json 坏 JSON ⇒ 抛 FILE_CORRUPT，消息不带绝对路径
    writeFileSync(join(rt.runtimeDir, 'snapshot.json'), '{not-json', 'utf8');
    assert.throws(
      () => readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now }),
      (error) => error.code === 'FILE_CORRUPT' && !String(error.message).includes(rt.root),
    );
    // 坏期待文件同样 fail-visible
    writeJson(join(rt.runtimeDir, 'snapshot.json'), snapshotOf());
    writeJson(join(rt.runtimeDir, 'expectations.json'), { records: 'nope' });
    assert.throws(
      () => readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now }),
      (error) => error.code === 'FILE_CORRUPT',
    );
    // 缺文件不是坏文件：标 missing 并记 gap
    writeJson(join(rt.runtimeDir, 'expectations.json'), { records: [] });
    rmSync(join(rt.runtimeDir, 'route-missing.json'), { force: true });
    rmSync(join(rt.runtimeDir, 'cache', 'hibernate.json'), { force: true });
    const missing = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(missing.sleep.status, 'missing');
    assert.equal(missing.gaps.some((gap) => gap.includes('hibernate.json')), false, '旧 hibernate 文件不再是 idle 材料缺口');

    // 显式路径校验：缺 runtimeDir/dataDir/now 一律抛（不落 cwd）
    assert.throws(() => readActivitySensor({ dataDir, now: rt.now }), /runtimeDir/u);
    assert.throws(() => readActivitySensor({ runtimeDir: rt.runtimeDir, now: rt.now }), /dataDir/u);
    assert.throws(() => readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: NaN }), /now/u);
  } finally {
    rt.cleanup();
  }
});

/* ────────────────────────── candidates ────────────────────────── */

test('idle-candidates：内建 message/diary 口径 ＋ 自动发现已装工具，第三方一律 needsConsent:true、结构稳定可序列化', () => {
  const rt = makeRuntime();
  try {
    const afternoon = Date.UTC(2026, 11, 19, 8, 0, 0) / 1000; // +8 时区 = 16:00 下午
    const morning = Date.UTC(2026, 11, 19, 1, 0, 0) / 1000; // +8 = 09:00 上午
    const tools = [
      { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object', properties: {} } },
      { name: 'weather.lookup', description: '查天气 C:\\Users\\x\\secret.json api_key=supersecret' },
      { name: 'bad name with space', description: '非法名' },
      { name: 'bilibili.browse', description: '重复项' },
    ];
    const before = listTree(rt.root);
    const result = buildIdleCandidates({ now: afternoon, dataDir, runtimeDir: rt.runtimeDir, tools });
    assert.equal(result.schema, 'xinyun-idle-candidates/v1');
    assert.equal(result.dayPart, '下午');
    const byId = new Map(result.candidates.map((candidate) => [candidate.id, candidate]));
    assert.equal(byId.get('message').available, true);
    assert.equal(byId.get('message').needsConsent, false);
    assert.equal(byId.get('message').execution, 'direct');
    assert.equal(byId.get('diary').available, true);
    assert.equal(byId.get('diary').needsConsent, false);

    const bili = byId.get('bilibili.browse');
    assert.ok(bili, '应自动发现 bilibili.browse');
    assert.equal(bili.kind, 'capability');
    assert.equal(bili.description, '打开 B 站看首页');
    assert.equal(bili.available, true);
    assert.equal(bili.needsConsent, true, '第三方/未知工具必须 needsConsent:true');
    assert.equal(bili.execution, 'consent-required', '未授权不得直接执行');
    assert.equal(byId.get('weather.lookup').needsConsent, true);
    assert.equal(result.candidates.some((candidate) => candidate.id === 'bad name with space'), false);
    assert.ok(result.gaps.some((gap) => gap.includes('工具名不合法')));
    assert.ok(result.gaps.some((gap) => gap.includes('重复')));
    // 清单里不暴露已授权（都不是直接可执行）
    assert.equal(result.candidates.filter((candidate) => candidate.kind === 'capability').every((candidate) => candidate.execution === 'consent-required'), true);

    // 脱敏：不含绝对路径/密钥原文
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes('C:\\\\Users'), false);
    assert.equal(serialized.includes('supersecret'), false);
    assert.equal(serialized.includes(rt.root), false);
    // 可序列化且稳定（重复调用同结果）
    assert.deepEqual(JSON.parse(serialized), result);
    const again = buildIdleCandidates({ now: afternoon, dataDir, runtimeDir: rt.runtimeDir, tools });
    assert.deepEqual(again, result);

    // 上午：diary 不可用；本轮做过的不再重复
    const morningResult = buildIdleCandidates({ now: morning, dataDir, runtimeDir: rt.runtimeDir, tools: [] });
    const morningDiary = morningResult.candidates.find((candidate) => candidate.id === 'diary');
    assert.equal(morningDiary.available, false);
    assert.match(morningDiary.reason, /上午/u);
    const performed = buildIdleCandidates({ now: afternoon, dataDir, runtimeDir: rt.runtimeDir, tools: [], performed: ['message', 'diary'] });
    assert.equal(performed.candidates.find((c) => c.id === 'message').available, false);
    assert.equal(performed.candidates.find((c) => c.id === 'diary').available, false);

    // 每日最多一篇按显式 runtimeDir 只读计数（不写盘）
    const afternoonDay = new Date(afternoon * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
    mkdirSync(join(rt.runtimeDir, 'diary'), { recursive: true });
    writeFileSync(join(rt.runtimeDir, 'diary', `${afternoonDay}.md`), '# test\n', 'utf8');
    const counted = buildIdleCandidates({ now: afternoon, dataDir, runtimeDir: rt.runtimeDir, tools: [] });
    assert.equal(counted.diariesToday, 1);
    assert.equal(counted.candidates.find((c) => c.id === 'diary').available, false);

    // 显式 config 亦可；缺配置/坏工具清单 fail-visible
    const explicit = buildIdleCandidates({
      now: afternoon,
      config: { diary: { afternoonStartHour: 12, eveningStartHour: 18, dayOffsetHours: 8, maxDiariesPerDay: 1 } },
      diariesToday: 0,
      tools: [{ name: 'x.tool', description: 'x' }],
    });
    assert.equal(explicit.candidates.some((c) => c.id === 'x.tool'), true);
    assert.throws(() => buildIdleCandidates({ now: afternoon }), /config 或 dataDir/u);
    assert.throws(() => buildIdleCandidates({ now: afternoon, dataDir, runtimeDir: rt.runtimeDir, tools: 'nope' }), /tools 必须是数组/u);
    assert.throws(() => buildIdleCandidates({ now: NaN, dataDir, runtimeDir: rt.runtimeDir }), /now/u);

    // 工具发现只读，不写盘；显式路径不落 cwd
    const caps = discoverIdleCapabilities([{ name: 'a.tool', description: 'C:/tmp/secret.key token=abc123' }]);
    assert.equal(caps.items[0].needsConsent, true);
    assert.equal(caps.items[0].description.includes('secret.key'), false);
    assert.equal(sanitizeIdleText('api_key=zzz /home/u/x').includes('zzz'), false);
    assert.deepEqual(listTree(rt.root).filter((file) => !file.endsWith(`${afternoonDay}.md`)), before);
    assert.equal(existsSync(join(process.cwd(), 'app', 'runtime')), false);
  } finally {
    rt.cleanup();
  }
});

/* ────────────────────────── consent ────────────────────────── */

test('idle-consent：未授权只能请求同意；模型不能自授；用户显式 grant 后 gate 才放行；revoke/过期生效', () => {
  const rt = makeRuntime();
  try {
    const consentPath = join(rt.runtimeDir, 'xinyun', 'idle-consent.json');
    assert.equal(idleConsentPath(rt.runtimeDir), consentPath);
    assert.equal(existsSync(consentPath), false);

    const missing = loadIdleConsent({ runtimeDir: rt.runtimeDir });
    assert.equal(missing.status, 'missing');
    const denied = checkIdleConsent({ state: missing.state, tool: 'bilibili.browse', now: rt.now });
    assert.equal(denied.allowed, false);
    assert.equal(denied.code, 'CONSENT_REQUIRED');
    assert.equal(denied.needsConsent, true);
    assert.equal(denied.canRequestConsent, true);
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }).canExecute, false);

    // 请求同意：只落 pending，不授予执行权
    const requested = requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now, reason: '想看看 B 站 C:\\secret\\a token=hidden' });
    assert.equal(requested.status, 'consent-required');
    assert.equal(requested.executable, false);
    assert.equal(requested.needsConsent, true);
    assert.equal(Object.keys(requested.state.tools).length, 0);
    assert.equal(requested.state.pending.length, 1);
    assert.equal(requested.state.pending[0].tool, 'bilibili.browse');
    assert.equal(JSON.stringify(requested).includes('C:\\\\secret'), false);
    assert.equal(JSON.stringify(requested).includes('hidden'), false);
    assert.equal(existsSync(consentPath), true);
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }).allowed, false);

    // 模型自授 / 缺来源：拒且文件原样不动
    const beforeBytes = readFileSync(consentPath, 'utf8');
    assert.throws(
      () => grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'model', now: rt.now }),
      (error) => error.code === 'CONSENT_DENIED',
    );
    assert.throws(
      () => grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }),
      (error) => error.code === 'CONSENT_DENIED',
    );
    assert.equal(readFileSync(consentPath, 'utf8'), beforeBytes);

    // 用户显式同意（grantedBy:'user'）⇒ gate 放行，pending 清除
    const granted = grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', scope: '空闲时可看首页', now: rt.now });
    assert.equal(granted.status, 'granted');
    assert.equal(granted.state.tools['bilibili.browse'].grantedBy, 'user');
    assert.equal(granted.state.pending.length, 0);
    const loaded = loadIdleConsent({ runtimeDir: rt.runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.file, 'xinyun/idle-consent.json');
    assert.equal(loaded.state.schema, 'xinyun-idle-consent/v2');
    const allowed = idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now + 5 });
    assert.equal(allowed.allowed, true);
    assert.equal(allowed.canExecute, true);
    assert.equal(allowed.grantedBy, 'user');
    assert.equal(requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now + 5 }).status, 'already-granted');

    // 过期：到期后不再放行
    const expiring = grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'weather.lookup', grantedBy: 'user', now: rt.now, expiresAt: rt.now + 60 });
    assert.equal(expiring.status, 'granted');
    assert.equal(checkIdleConsent({ state: expiring.state, tool: 'weather.lookup', now: rt.now + 30 }).allowed, true);
    const expired = checkIdleConsent({ state: expiring.state, tool: 'weather.lookup', now: rt.now + 61 });
    assert.equal(expired.allowed, false);
    assert.equal(expired.code, 'CONSENT_EXPIRED');

    // 撤销：立即不再放行
    const revoked = revokeIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now + 10 });
    assert.equal(revoked.removed, true);
    assert.equal(revoked.status, 'revoked');
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now + 10 }).allowed, false);
    assert.equal(revokeIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse' }).removed, false);

    // 返回/错误信息不含绝对路径
    assert.equal(JSON.stringify(loaded).includes(rt.root), false);
    assert.equal(JSON.stringify(granted).includes(rt.root), false);
  } finally {
    rt.cleanup();
  }
});

test('idle-consent：坏文件 fail-visible 且不覆盖；原子写失败不损坏原文件；缺 runtimeDir 不落 cwd', () => {
  const rt = makeRuntime();
  try {
    const consentPath = join(rt.runtimeDir, 'xinyun', 'idle-consent.json');
    mkdirSync(dirname(consentPath), { recursive: true });
    writeFileSync(consentPath, '{broken json', 'utf8');
    const before = readFileSync(consentPath, 'utf8');
    assert.throws(
      () => loadIdleConsent({ runtimeDir: rt.runtimeDir }),
      (error) => error.code === 'FILE_CORRUPT' && !String(error.message).includes(rt.root),
    );
    assert.throws(() => grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: rt.now }), (error) => error.code === 'FILE_CORRUPT');
    assert.throws(() => requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }), (error) => error.code === 'FILE_CORRUPT');
    assert.throws(() => revokeIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse' }), (error) => error.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(consentPath, 'utf8'), before, '坏 consent 文件不得被覆盖');

    // 文件里出现非用户来源也算坏文件（不认、不吞）
    writeFileSync(consentPath, JSON.stringify({
      schema: 'xinyun-idle-consent/v1', version: 1,
      tools: { 'bilibili.browse': { grantedAt: rt.now, grantedBy: 'model' } }, pending: [],
    }), 'utf8');
    assert.throws(() => loadIdleConsent({ runtimeDir: rt.runtimeDir }), (error) => error.code === 'FILE_CORRUPT');

    // 原子写失败：原文件保持原样，临时文件不残留
    rmSync(consentPath, { force: true });
    const ioFixture = makeIo();
    ioFixture.failOnceEnding('idle-consent.json.tmp');
    assert.throws(() => grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: rt.now, io: ioFixture.io }), /原子写失败/u);
    assert.equal(existsSync(consentPath), false);
    assert.equal(existsSync(`${consentPath}.tmp`), false);

    // 显式 runtimeDir 必填；不落 cwd
    assert.throws(() => loadIdleConsent({}), /runtimeDir/u);
    assert.throws(() => grantIdleConsent({ tool: 'x.tool', grantedBy: 'user', now: rt.now }), /runtimeDir/u);
    assert.throws(() => grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bad name', grantedBy: 'user', now: rt.now }), /工具名/u);
    assert.equal(existsSync(join(process.cwd(), 'xinyun')), false);
  } finally {
    rt.cleanup();
  }
});

/* ────────────────────────── prompt ────────────────────────── */

test('idle-prompt：装配语义摘要/状态/感受/候选（含需同意与已授权），纯函数不写盘、不泄漏路径/密钥', () => {
  const rt = makeRuntime();
  try {
    const tools = [
      { name: 'bilibili.browse', description: '打开 B 站看首页 C:\\Users\\x\\secret.json api_key=supersecret' },
    ];
    const sensor = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now, tools });
    const candidates = buildIdleCandidates({ now: rt.now, dataDir, runtimeDir: rt.runtimeDir, tools });
    const before = listTree(rt.root);

    // 未授权：提示词明确「只能先问用户是否允许用」、候选带需同意／未授权
    const prompt = buildIdlePrompt({ sensor, candidates, consent: loadIdleConsent({ runtimeDir: rt.runtimeDir }).state, now: rt.now });
    assert.equal(prompt.schema, 'xinyun-idle-prompt/v1');
    assert.match(prompt.text, /S1/u);
    assert.match(prompt.text, /P5/u);
    assert.match(prompt.text, /不是触发阈值/u);
    assert.match(prompt.text, /没有想做的事，就选 none/u);
    assert.match(prompt.text, /问用户是否允许用该能力/u);
    assert.match(prompt.text, /不编造外部世界/u);
    assert.match(prompt.text, /一起去看海/u);
    // spec-emotion-v4：派生量退役，空闲提示也不得再带「底色／张力」读数
    assert.equal(prompt.text.includes('底色／张力'), false);
    assert.equal(prompt.text.includes('情绪派生量'), false);
    // 工具动作必须给出候选里的真实工具名，不能只写能力中文名
    assert.match(prompt.text, /tool 必须填候选清单里的工具名/u);
    assert.match(prompt.text, /"action":"tool","tool":"<候选里的工具名>"/u);
    const biliRow = prompt.annotatedCandidates.find((row) => row.id === 'bilibili.browse');
    assert.equal(biliRow.needsConsent, true);
    assert.equal(biliRow.granted, false);
    assert.equal(biliRow.execution, 'ask-consent');
    assert.deepEqual(prompt.consentRequired, ['bilibili.browse']);
    assert.match(prompt.text, /还没征得他同意/u);
    assert.equal(prompt.text.includes('已同意你可以用'), false);
    assert.equal(JSON.stringify(prompt).includes(rt.root), false);
    assert.equal(prompt.text.includes('supersecret'), false);
    assert.equal(prompt.text.includes('C:\\\\Users'), false);
    assert.equal(prompt.text.includes('secret.json'), false);

    // 用户显式授权后：候选标「已授权」、execution=tool
    grantIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: rt.now });
    const consentState = loadIdleConsent({ runtimeDir: rt.runtimeDir }).state;
    const grantedPrompt = buildIdlePrompt({ sensor, candidates, consent: consentState, now: rt.now });
    const grantedRow = grantedPrompt.annotatedCandidates.find((row) => row.id === 'bilibili.browse');
    assert.equal(grantedRow.granted, true);
    assert.equal(grantedRow.execution, 'tool');
    assert.deepEqual(grantedPrompt.grantedCapabilities, ['bilibili.browse']);
    assert.deepEqual(grantedPrompt.consentRequired, []);
    assert.match(grantedPrompt.text, /他已同意你可以用/u);

    // 有变化才显示【变化】；无变化如实写「没有新的变化」
    const firstPrompt = buildIdlePrompt({ sensor, candidates, consent: null, now: rt.now });
    assert.match(firstPrompt.text, /此刻没有新的变化/u);
    writeJson(join(rt.runtimeDir, 'snapshot.json'), snapshotOf({ world: { weather: '晴' } }));
    const nextSensor = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now + 5, tools, previousSnapshots: [sensor] });
    const changedPrompt = buildIdlePrompt({ sensor: nextSensor, candidates, consent: null, now: rt.now + 5 });
    assert.match(changedPrompt.text, /【变化】/u);
    assert.match(changedPrompt.text, /世界／时段有变化/u);

    // 入参校验；纯函数不写盘
    assert.throws(() => buildIdlePrompt({}), /sensor/u);
    assert.throws(() => buildIdlePrompt({ sensor }), /候选/u);
    assert.throws(() => buildIdlePrompt({ sensor, candidates, now: NaN }), /now/u);
    // 仅新增了 consent 文件（授权测试写入）；其余文件不变
    const after = listTree(rt.root);
    assert.deepEqual(after.filter((file) => !file.endsWith('idle-consent.json')), before);
  } finally {
    rt.cleanup();
  }
});

test('activity-sensor 睡眠四相位读数：phase/sleeping 仅 asleep true、waking/drowsy 文本、旧文件兼容与坏 phase fail-visible', () => {
  const rt = makeRuntime();
  try {
    const sleepFile = join(rt.runtimeDir, 'xinyun', 'sleep-wake.json');
    // 缺 sleep-wake.json：phase=null、sleeping=false
    const missing = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(missing.sleep.phase, null);
    assert.equal(missing.sleep.phaseText, null);
    assert.equal(missing.sleep.sleeping, false);
    assert.equal(missing.sleep.worldSleeping, null);
    assert.equal(Object.hasOwn(missing.sleep, 'hibernating'), false, '旧 hibernate 字段不再进感受器');

    // 旧文件缺 phase：sleeping true → asleep；sleeping false → awake
    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, sleeping: true,
      since: 100, lastSleepAt: 100, lastWakeAt: null,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    });
    const oldAsleep = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(oldAsleep.sleep.phase, 'asleep');
    assert.equal(oldAsleep.sleep.sleeping, true);
    assert.equal(oldAsleep.sleep.worldSleeping, true);
    assert.match(oldAsleep.sleep.text, /睡着/u);
    assert.match(oldAsleep.sleep.text, /asleep/u);

    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, sleeping: false,
      since: 200, lastSleepAt: 100, lastWakeAt: 200,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }, { type: 'wake', at: 200, recordedAt: 201 }],
    });
    const oldAwake = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(oldAwake.sleep.phase, 'awake');
    assert.equal(oldAwake.sleep.sleeping, false);
    assert.equal(oldAwake.sleep.worldSleeping, false);
    assert.match(oldAwake.sleep.text, /醒着/u);
    assert.match(oldAwake.sleep.text, /awake/u);

    // drowsy：仍能说话、不算 sleeping；文本明确
    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'drowsy', sleeping: false,
      since: 300, lastSleepAt: 100, lastWakeAt: 200, events: [],
    });
    const drowsy = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(drowsy.sleep.phase, 'drowsy');
    assert.equal(drowsy.sleep.sleeping, false);
    assert.equal(drowsy.sleep.worldSleeping, false);
    assert.match(drowsy.sleep.phaseText, /困/u);
    assert.match(drowsy.sleep.text, /困了/u);
    assert.match(drowsy.sleep.text, /drowsy/u);

    // waking：刚醒带睡眠惯性、不算 sleeping；文本明确；相位变化计入 fingerprint
    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'waking', sleeping: false,
      since: 400, lastSleepAt: 100, lastWakeAt: 400, events: [{ type: 'wake', at: 400, recordedAt: 401 }],
    });
    const waking = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now, previousSnapshots: [drowsy] });
    assert.equal(waking.sleep.phase, 'waking');
    assert.equal(waking.sleep.sleeping, false);
    assert.equal(waking.sleep.worldSleeping, false);
    assert.match(waking.sleep.phaseText, /睡眠惯性/u);
    assert.match(waking.sleep.text, /刚醒/u);
    assert.match(waking.sleep.text, /waking/u);
    assert.equal(waking.wake, true);
    assert.deepEqual(waking.changes.map((change) => change.kind), ['sleep']);

    // 坏 phase / 与 sleeping 不一致：fail-visible 不吞、不带路径
    for (const bad of [
      { phase: 'dreaming', sleeping: false },
      { phase: 'asleep', sleeping: false },
      { phase: 'awake', sleeping: true },
      { phase: null, sleeping: false },
    ]) {
      writeJson(sleepFile, {
        schema: 'xinyun-sleep-wake/v1', version: 1, ...bad,
        since: 1, lastSleepAt: null, lastWakeAt: null, events: [],
      });
      assert.throws(
        () => readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now }),
        (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(rt.root),
      );
    }
  } finally {
    rt.cleanup();
  }
});

test('activity-sensor：新档缺 aff_longing 与 expectation-chains 不阻断 idle 材料', () => {
  const rt = makeRuntime();
  try {
    const snapshotFile = join(rt.runtimeDir, 'snapshot.json');
    const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
    delete snapshot.character.affection.aff_longing;
    writeJson(snapshotFile, snapshot);
    rmSync(join(rt.runtimeDir, 'expectation-chains.json'), { force: true });

    const first = readActivitySensor({ runtimeDir: rt.runtimeDir, dataDir, now: rt.now });
    assert.equal(first.ok, true, JSON.stringify(first.gaps));
    assert.equal(first.gaps.length, 0);
    assert.equal(first.affection.values.aff_longing, undefined, '不补造渴望读数');
    assert.equal(first.chains.status, 'missing');
    assert.equal(first.chains.openCount, 0);
  } finally {
    rt.cleanup();
  }
});
