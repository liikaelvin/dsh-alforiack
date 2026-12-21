import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  initializeSleepWakeState,
  loadSleepWakeState,
  sleepWakePath,
  settleWaking,
} from '../lib/sleep-wake.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-sleep-init-'));
  return { runtimeDir: join(root, 'app', 'runtime'), now: 1797750000, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('新档案缺 sleep-wake 时显式初始化 awake/压力中性，不造睡眠事件', () => {
  const fx = fixture();
  try {
    assert.equal(loadSleepWakeState({ runtimeDir: fx.runtimeDir }).status, 'missing');
    const first = initializeSleepWakeState({ runtimeDir: fx.runtimeDir, at: fx.now, recordedAt: fx.now });
    assert.equal(first.ok, true);
    assert.equal(first.action, 'initialize-sleep-state');
    assert.equal(first.phase, 'awake');
    assert.equal(first.changed, true);
    assert.equal(first.written, true);
    assert.equal(first.state.events.length, 0);
    assert.equal(first.state.sleepPressure, 0.5);
    assert.equal(first.state.sleepDebt, 0);
    assert.equal(first.state.pressureAt, fx.now);
    assert.equal(first.gaps.some((gap) => gap.code === 'SLEEP_PRESSURE_INITIALIZED'), true);

    const second = initializeSleepWakeState({ runtimeDir: fx.runtimeDir, at: fx.now + 60, recordedAt: fx.now + 60 });
    assert.equal(second.action, 'initialize-sleep-state');
    assert.equal(second.duplicate, true);
    assert.equal(second.changed, false);
    assert.equal(second.state.sleepPressure, 0.5);
    assert.equal(second.state.pressureAt, fx.now);
    assert.equal(second.state.events.length, 0);
  } finally { fx.cleanup(); }
});

test('waking 在惯性窗口后可显式 settle 回 awake；初始化状态可被读取', () => {
  const fx = fixture();
  try {
    const init = initializeSleepWakeState({ runtimeDir: fx.runtimeDir, at: fx.now, recordedAt: fx.now });
    assert.equal(init.phase, 'awake');
    // 人工把测试状态改成 waking 仅用于验证 settleWaking 这条公开转换
    const file = sleepWakePath(fx.runtimeDir);
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    raw.phase = 'waking';
    raw.sleeping = false;
    raw.since = fx.now - 1800;
    raw.lastWakeAt = fx.now - 1800;
    writeFileSync(file, JSON.stringify(raw));
    const settled = settleWaking({ runtimeDir: fx.runtimeDir, at: fx.now, recordedAt: fx.now });
    assert.equal(settled.phase, 'awake');
    assert.equal(settled.changed, true);
  } finally { fx.cleanup(); }
});
