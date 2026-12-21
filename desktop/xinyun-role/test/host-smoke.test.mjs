import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { runHostSmoke } from '../tool/host-smoke.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const toolPath = join(packageDir, 'tool', 'host-smoke.mjs');
const productDir = resolve(packageDir, '..', '..');
const workspaceRoot = productDir;

test('隔离宿主冒烟：假 DSH ctx + 真实 apply/状态机/预检/提示词/首轮编排全链路 + 幂等 + 双档隔离', async () => {
  const summary = await runHostSmoke();
  assert.equal(summary.ok, true);
  assert.equal(summary.plugin, 'alforiack');
  assert.equal(summary.preset.registered, false);
  assert.equal(summary.preset.mode, 'declarative');
  assert.equal(summary.preset.id, 'xinyun-role');
  assert.equal(summary.llmCalls, 3);
  assert.equal(summary.chdirCalls, 0);
  assert.equal(summary.cwdUnchanged, true);
  assert.deepEqual(summary.turns, { a: 2, b: 1 });
  assert.equal(summary.manifest.exportsChecked > 0, true);
  assert.ok(summary.filesWritten.length > 0);
  assert.ok(summary.filesWritten.every((rel) => rel.startsWith('archives/')));
});

test('隔离宿主冒烟：OS 权限模型只放行临时目录写时完整链路仍通过（写盘不外溢）', () => {
  const parent = mkdtempSync(join(tmpdir(), 'xinyun-host-smoke-perm-'));
  const allowedRoot = join(parent, 'allowed');
  mkdirSync(allowedRoot);
  try {
    const result = spawnSync(process.execPath, [
      '--no-warnings',
      '--permission',
      `--allow-fs-read=${workspaceRoot}`,
      `--allow-fs-read=${allowedRoot}`,
      `--allow-fs-write=${allowedRoot}`,
      toolPath,
    ], {
      cwd: packageDir,
      env: { ...process.env, XINYUN_HOST_SMOKE_ROOT: allowedRoot },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(result.status, 0, `权限模型子进程失败\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
    const lines = result.stdout.trim().split(/\r?\n/u).filter(Boolean);
    const summary = JSON.parse(lines[lines.length - 1]);
    assert.equal(summary.ok, true);
    assert.equal(summary.llmCalls, 3);
    assert.equal(summary.chdirCalls, 0);
    assert.equal(summary.cwdUnchanged, true);
    assert.equal(existsSync(join(allowedRoot, 'archives', 'index.json')), true);
    assert.deepEqual(readdirSync(parent).sort(), ['allowed'], '临时根之外不得新增任何文件');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
