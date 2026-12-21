import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const productDir = resolve(packageDir, '..', '..');
const dataDir = join(productDir, 'app', 'data');
const indexUrl = pathToFileURL(join(packageDir, 'index.js')).href;
const lazyUrl = pathToFileURL(join(packageDir, 'lib', 'lazy-load.js')).href;
const presetGenUrl = pathToFileURL(join(productDir, 'app', 'dist', 'core', 'init', 'preset-gen.js')).href;
const initPresetUrl = pathToFileURL(join(productDir, 'app', 'dist', 'adapters', 'init-preset.js')).href;

function runFromArbitraryCwd(poisoned) {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-cwd-'));
  const cwd = join(root, 'cwd');
  const archiveDir = join(root, 'archive');
  mkdirSync(cwd, { recursive: true });
  mkdirSync(archiveDir, { recursive: true });
  assert.equal(existsSync(join(cwd, 'app')), false, '临时 cwd 不得有 app/data');
  const script = `
    import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const out = {};
    const runtimeDir = process.env.XINYUN_ARCHIVE_DIR;
    const oldSnapshot = {
      schema: 'snapshot/1',
      at: 1790005000,
      turn: 2,
      classId: 'RRRRRRRL',
      preset: { version: 'preset-gen/v8', pending: ['appr_asem_weight', 'appr_bias'] },
      character: { archive: { name: '小云', self_claim: '我', birthday: '2006-03-04', user_name: '', user_gender: '', user_birth_month: '' } },
      world: { nature: '内陆平原', civ: '乡镇', sync: false },
      gates: {},
      gaps: [],
    };
    writeFileSync(join(runtimeDir, 'snapshot.json'), JSON.stringify(oldSnapshot, null, 2));
    writeFileSync(join(runtimeDir, 'memory.json'), JSON.stringify({ schema: 'memory-library/v1', entries: [], atoms: [] }, null, 2));
    mkdirSync(join(runtimeDir, 'xinyun'), { recursive: true });
    writeFileSync(join(runtimeDir, 'xinyun', 'init-state.json'), JSON.stringify({
      schema: 'xinyun-init-state/v1', archiveId: 'a-cwd', revision: 1, state: 'SEALED',
      steps: {
        profile: {
          status: 'done', inputHash: 'sha256:test', atEpochSeconds: 1790000100,
          result: {
            classId: 'RRRRRRRL',
            axes: { S1: 20, S2: 30, S3: 40, S4: 50, S5: 60, S6: 70, S7: 80, S8: -10, P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20 },
          },
        },
        confirm: { status: 'done', completedAtEpochSeconds: 1790000100, startedAtEpochSeconds: 1790000100 },
      },
      lastError: null, diagnostics: [],
    }, null, 2));
    if (process.env.XINYUN_POISON === '1') {
      try { await import(process.env.XINYUN_PRESET_GEN_URL); out.poisonPresetGen = 'loaded'; }
      catch (error) { out.poisonPresetGen = error?.code ?? String(error); }
      try { await import(process.env.XINYUN_INIT_PRESET_URL); out.poisonInitPreset = 'loaded'; }
      catch (error) { out.poisonInitPreset = error?.code ?? String(error); }
    }
    await import(process.env.XINYUN_INDEX_URL);
    const lazy = await import(process.env.XINYUN_LAZY_URL);
    const initSnapshot = lazy.loadSync('./init-snapshot.js');
    const before = initSnapshot.diagnoseSnapshotCompletion({ runtimeDir, dataDir: process.env.XINYUN_DATA_DIR });
    const result = initSnapshot.ensureSnapshotCompleteLocked({ runtimeDir, dataDir: process.env.XINYUN_DATA_DIR, nowSeconds: 1790009000 });
    const after = initSnapshot.diagnoseSnapshotCompletion({ runtimeDir, dataDir: process.env.XINYUN_DATA_DIR });
    const snapshot = JSON.parse(readFileSync(join(runtimeDir, 'snapshot.json'), 'utf8'));
    const mod = await import(process.env.XINYUN_INDEX_URL);
    const advance = mod.advanceSnapshotState({
      snapshot: { ...snapshot, character: { ...snapshot.character, emotion: { ...snapshot.character.emotion, emo_joy: 0.9 } } },
      atEpochSeconds: snapshot.at + 3600,
      dataDir: process.env.XINYUN_DATA_DIR,
    });
    const initPreset = await import(process.env.XINYUN_INIT_PRESET_URL);
    const preview = initPreset.presetPreview([...snapshot.classId], {});
    out.beforeOk = before.ok;
    out.changed = result.changed;
    out.filled = result.filled;
    out.afterComplete = after.complete;
    out.afterError = after.error;
    out.emotionDims = Object.keys(snapshot.character.emotion ?? {}).length;
    out.affectionDims = Object.keys(snapshot.character.affection ?? {}).length;
    out.presetValues = Object.keys(preview.values ?? {}).length;
    out.advanceStatus = advance.reading.status;
    out.advanceJoy = advance.snapshot.character.emotion.emo_joy;
    out.cwd = process.cwd();
    process.stdout.write(JSON.stringify(out));
  `;
  const result = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], {
    cwd,
    env: {
      ...process.env,
      XINYUN_INDEX_URL: indexUrl,
      XINYUN_LAZY_URL: lazyUrl,
      XINYUN_PRESET_GEN_URL: presetGenUrl,
      XINYUN_INIT_PRESET_URL: initPresetUrl,
      XINYUN_ARCHIVE_DIR: archiveDir,
      XINYUN_DATA_DIR: dataDir,
      XINYUN_POISON: poisoned ? '1' : '0',
    },
    encoding: 'utf8',
    timeout: 60000,
  });
  try {
    assert.equal(result.status, 0, `任意 cwd 子进程失败\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
    const summary = JSON.parse(result.stdout.trim().split(/\r?\n/u).pop());
    assert.equal(summary.cwd, cwd, '不得 chdir');
    assert.equal(existsSync(join(cwd, 'app')), false, '子进程不得在 cwd 建 app/data');
    assert.equal(summary.beforeOk, true);
    assert.equal(summary.changed, true);
    assert.deepEqual(summary.filled.sort(), ['character.affection', 'character.emotion', 'character.memory.count', 'initParams', 'world.seed', 'world.seedSource'].sort());
    assert.equal(summary.afterComplete, true);
    assert.equal(summary.afterError, null);
    assert.equal(summary.emotionDims, 10);
    assert.equal(summary.affectionDims, 5);
    assert.equal(summary.presetValues > 0, true);
    assert.equal(summary.advanceStatus, 'applied');
    assert.equal(typeof summary.advanceJoy, 'number');
    assert.equal(Number.isFinite(summary.advanceJoy), true);
    if (poisoned) {
      assert.equal(summary.poisonPresetGen, 'ENOENT', '先制造按 cwd 装载失败的缓存');
      assert.equal(summary.poisonInitPreset, 'ENOENT', 'init-preset 也应被缓存为失败');
    }
    return summary;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('任意 cwd（无 app/data）：插件可加载 preset-gen / init-snapshot / state-advance 并回填旧断面', () => {
  runFromArbitraryCwd(false);
});

test('任意 cwd + 先装载 preset-gen/init-preset 失败缓存：钩子仍能让回填/state-advance 读到正确数据', () => {
  const summary = runFromArbitraryCwd(true);
  assert.equal(summary.changed, true);
});
