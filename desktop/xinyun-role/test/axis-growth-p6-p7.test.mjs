import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const previousCwd = process.cwd();
const axisFile = fileURLToPath(new URL('../../../app/data/preset-axis.json', import.meta.url));
process.chdir(fileURLToPath(new URL('../../..', import.meta.url)));
const { recomputeAxes } = await import(new URL('../../../app/dist/core/memory/creed-growth.js', import.meta.url));
const { axisIdsOf, axisCatalogOf } = await import(new URL('../../../app/dist/adapters/belief-growth.js', import.meta.url));
process.chdir(previousCwd);

test('P6/P7 在成长轴表中；任意桩的信念答案可回写 P7 环境敏感度，无桩白名单', () => {
  const axisIds = axisIdsOf(axisFile);
  assert.equal(axisIds.length, 15);
  assert.ok(axisIds.includes('P6'));
  assert.ok(axisIds.includes('P7'));
  const catalog = axisCatalogOf(axisFile);
  assert.ok(catalog.some((row) => row.id === 'P6'));
  assert.ok(catalog.some((row) => row.id === 'P7'));

  const initAxes = Object.fromEntries(axisIds.map((id) => [id, 0]));
  const creeds = [
    { id: 'peg:F13:any', status: 'standing', affectionPush: { P7: 20, P6: -10 } },
    { id: 'peg:F01:any', status: 'standing', affectionPush: { P7: -5 } },
  ];
  const reading = recomputeAxes(initAxes, { creedIds: creeds.map((c) => c.id) }, creeds, { axisIds });
  assert.equal(reading.axes.P7, 15);
  assert.equal(reading.axes.P6, -10);
  assert.equal(reading.skipped.length, 0);
});
