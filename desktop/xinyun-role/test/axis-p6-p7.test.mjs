import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from './_fixtures.mjs';
import { HUMAN_AXES, HUMAN_AXIS_IDS } from '../lib/human-init.js';
import {
  INIT_PARAMS_AXIS_IDS,
  INIT_PARAMS_PERSONA_IDS,
} from '../lib/init-snapshot.js';
import { SENSOR_AXIS_IDS } from '../lib/activity-sensor.js';
import { ensureCompiledDataPaths } from '../lib/compiled-data-paths.js';

const readJson = (name) => JSON.parse(readFileSync(join(dataDir, name), 'utf8').replace(/^\uFEFF/u, ''));

test('P6/P7 轴骨架：preset-axis 15 轴、axes[] 仍 8 位、parameters 新增两条性格参数', () => {
  const axis = readJson('preset-axis.json');
  assert.deepEqual(axis.axes.map((row) => row.id), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'], 'axes[] 仍 8 条（classId 位序不变）');
  assert.deepEqual(axis.personalityAxes.map((row) => row.id), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  assert.equal(axis.axes.length + axis.personalityAxes.length, 15);
  const p6 = axis.personalityAxes.find((row) => row.id === 'P6');
  const p7 = axis.personalityAxes.find((row) => row.id === 'P7');
  for (const [row, paramId, left, right] of [
    [p6, 'per_energy', '很容易累，需要多休息', '很能撑，不容易累'],
    [p7, 'per_env_sensitivity', '不太受外界影响', '很容易被环境带动'],
  ]) {
    assert.equal(row.paramId, paramId);
    assert.deepEqual(row.paramIds, [paramId]);
    assert.equal(row.poles.left.endpoint, 'min');
    assert.equal(row.poles.right.endpoint, 'max');
    assert.equal(row.poles.left.semantics, left);
    assert.equal(row.poles.right.semantics, right);
    assert.equal(row.endpointOrientation, 'L→min，R→max');
    assert.equal(typeof row.question, 'string');
    assert.notEqual(row.question.trim(), '');
    assert.equal(typeof row.axisMeaning.lowEnd, 'string');
    assert.equal(typeof row.axisMeaning.highEnd, 'string');
    assert.match(row.source, /2026-12-20/u);
  }

  const params = readJson('parameters.json').parameters;
  assert.equal(params.length, 45);
  assert.deepEqual(params.map((row) => row.index), Array.from({ length: 45 }, (_, i) => i + 1));
  const energy = params.find((row) => row.id === 'per_energy');
  const env = params.find((row) => row.id === 'per_env_sensitivity');
  for (const [row, index] of [[energy, 44], [env, 45]]) {
    assert.equal(row.index, index);
    assert.equal(row.group, '性格参数');
    assert.deepEqual(row.range, [0, 1]);
    assert.equal(row.kind, 'number-cell');
    assert.equal(row.hasNumberedCell, true);
    assert.match(row.source, /2026-12-20/u);
  }

  assert.deepEqual(INIT_PARAMS_AXIS_IDS, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  assert.deepEqual(INIT_PARAMS_PERSONA_IDS, ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  assert.deepEqual(HUMAN_AXIS_IDS, INIT_PARAMS_AXIS_IDS);
  assert.equal(HUMAN_AXES.length, 15);
  assert.deepEqual([...SENSOR_AXIS_IDS], INIT_PARAMS_AXIS_IDS);
});

test('两张 persona 表轴集＝personalityAxes（P1–P7），P6/P7 每格 a=0 且端点＝该维基座', () => {
  const axis = readJson('preset-axis.json');
  const ids = axis.personalityAxes.map((row) => row.id);
  for (const [file, note] of [['resting-persona.json', '静息'], ['affection-persona.json', '感情底色']]) {
    const table = readJson(file);
    assert.deepEqual(table.axes, ids, `${file} 轴集逐位一致`);
    for (const [dim, row] of Object.entries(table.dims)) {
      const base = typeof row.baseFallback === 'number' ? row.baseFallback : table._reference.base[dim];
      const expected = typeof base === 'number' ? base : 0;
      for (const axisId of ['P6', 'P7']) {
        const cell = row.cells[axisId];
        assert.ok(cell, `${file} dims.${dim} 缺 ${axisId} 格`);
        assert.equal(cell.a, 0, `${file} dims.${dim}.${axisId} a=0`);
        assert.equal(cell.low, expected, `${file} dims.${dim}.${axisId} low=基座`);
        assert.equal(cell.high, expected, `${file} dims.${dim}.${axisId} high=基座`);
        assert.match(cell.basis, /轴集对齐/u);
        assert.match(cell.basis, new RegExp(`不参与${note}`, 'u'));
      }
      for (const oldId of ['P1', 'P2', 'P3', 'P4', 'P5']) {
        assert.ok(row.cells[oldId], `${file} dims.${dim} 缺旧轴 ${oldId} 格`);
      }
    }
  }
});

test('成长允许轴集动态读取 preset-axis：axisIds 包含 P6/P7（不新增桩白名单/手抄清单）', async () => {
  ensureCompiledDataPaths();
  const mod = await import('../../../app/dist/adapters/creed-config.js');
  const axisIds = mod.loadPresetAxisIds();
  assert.deepEqual(axisIds, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  assert.equal(axisIds.includes('P6'), true);
  assert.equal(axisIds.includes('P7'), true);
  const cfg = mod.loadCreedConfig();
  assert.deepEqual(cfg.growth.axisIds, axisIds);
});
