/**
 * test/startup.test.mjs —— 启动性能 / 惰性加载 / import 期无 I/O 回归
 *
 * 覆盖：
 *  - import + apply 只加载轻量骨架；重型模块（prompt core/kinds/layers、编译链、分词/词表、
 *    state-advance、address-frame、tool registry）在 import/apply 期均未加载，首次真正使用时才加载；
 *  - 静态检查：上述重型依赖不得以静态 import 出现在入口/热路径模块中；入口不创建定时器/不读盘；
 *  - 权限子进程（只放行插件目录与 app/dist 读、禁止写盘）下 import + apply 成功且不触碰数据件/不写盘；
 *  - 负控制：同一权限子进程读 app/data 数据件会被拒绝（证明权限限制不是空设）；
 *  - 报告实测 import/apply 毫秒（记录在测试输出断言消息中，不设易抖动的硬阈值）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const productDir = resolve(packageDir, '..', '..');
const indexUrl = pathToFileURL(join(packageDir, 'index.js')).href;
const dataDir = join(productDir, 'app', 'data');

const HEAVY_MODULE_SUFFIXES = [
  'lib/speech-prompt-core.js',
  'lib/prompt-address-frame.js',
  'lib/prompt-layer-extra.js',
  'lib/state-advance.js',
  'app/dist/core/prompt/kinds.js',
  'app/dist/core/prompt/layers.js',
  'app/dist/core/prompt/budget.js',
  'app/dist/core/prompt/archive-age.js',
  'app/dist/core/compile/chain.js',
  'app/dist/core/memory/token-index.js',
  'app/dist/core/memory/garble.js',
  'app/dist/core/tools/product-registry.js',
  'app/dist/core/emotion10.js',
  'app/dist/adapters/prompt-user-facts.js',
];

const normalizeUrlPath = (url) => url.replace(/\\/gu, '/').replace(/\?.*$/u, '').toLowerCase();

test('启动惰性：import/apply 不加载重型模块与数据件；首次使用 advanceSnapshotState 才加载 state-advance', () => {
  const script = `
    import { registerHooks } from 'node:module';
    const loaded = [];
    registerHooks({
      load(url, context, nextLoad) {
        loaded.push(url);
        return nextLoad(url, context);
      },
    });
    const t0 = performance.now();
    const mod = await import(process.env.XINYUN_INDEX_URL);
    const t1 = performance.now();
    const handle = mod.apply({}, { archivesRoot: process.env.XINYUN_TEMP_ROOT, homedir: process.env.XINYUN_TEMP_ROOT });
    const t2 = performance.now();
    const bare = mod.apply({}, { homedir: process.env.XINYUN_TEMP_ROOT });
    const t3 = performance.now();
    const initialLoaded = [...loaded];
    const beforeAdvance = loaded.length;
    mod.advanceSnapshotState({ snapshot: null, atEpochSeconds: 1, dataDir: process.env.XINYUN_DATA_DIR });
    const afterAdvance = loaded.slice(beforeAdvance);
    process.stdout.write(JSON.stringify({
      importMs: t1 - t0,
      applyMs: t2 - t1,
      bareApplyMs: t3 - t2,
      exports: Object.keys(mod).length,
      configured: handle.configured,
      bareConfigured: bare.configured,
      loaded: initialLoaded,
      afterAdvance,
    }));
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: packageDir,
    env: {
      ...process.env,
      XINYUN_INDEX_URL: indexUrl,
      XINYUN_TEMP_ROOT: join(packageDir, '.should-not-be-created-during-apply'),
      XINYUN_DATA_DIR: dataDir,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(result.status, 0, `子进程失败\nstderr:\n${result.stderr}`);
  const summary = JSON.parse(result.stdout.trim().split(/\r?\n/u).pop());
  assert.equal(summary.configured, true);
  assert.equal(summary.bareConfigured, true, '零配置安装自动使用默认档案根');
  assert.equal(summary.exports, 72, '入口公开导出数 72（共享工作区设置新增 5 个导出）');
  assert.equal(Number.isFinite(summary.importMs) && summary.importMs >= 0, true);
  assert.equal(Number.isFinite(summary.applyMs) && summary.applyMs >= 0, true);
  // 并行全量测试时 Electron 宿主/其它测试会抢 CPU；单跑实测约 10–80ms，这里只守「不加载重型模块/不读盘」的轻量线。
  assert.equal(summary.applyMs < 250, true, `apply 应轻量（实测 ${summary.applyMs.toFixed(2)}ms）`);
  assert.equal(summary.bareApplyMs < 250, true, `裸 ctx apply 应轻量（实测 ${summary.bareApplyMs.toFixed(2)}ms）`);

  const initialLoaded = summary.loaded.map(normalizeUrlPath);
  for (const suffix of HEAVY_MODULE_SUFFIXES) {
    assert.equal(
      initialLoaded.some((url) => url.endsWith(suffix)),
      false,
      `import/apply 期不得加载重型模块：${suffix}`,
    );
  }
  assert.equal(
    initialLoaded.some((url) => /product\/app\/data\//u.test(url)),
    false,
    'import/apply 期不得加载任何数据件',
  );

  const onDemand = summary.afterAdvance.map(normalizeUrlPath);
  assert.equal(onDemand.some((url) => url.endsWith('lib/state-advance.js')), true, '首次调用 advanceSnapshotState 才加载 state-advance');
  assert.equal(onDemand.some((url) => url.endsWith('app/dist/core/emotion10.js')), true, 'emotion 依赖随首次使用按需加载');
  assert.equal(existsSync(join(packageDir, '.should-not-be-created-during-apply')), false, 'apply 不得创建任何目录/文件');

  // 记录本轮实测值（node --test 下用于报告基线）。
  test.diagnostic?.(`import=${summary.importMs.toFixed(1)}ms apply=${summary.applyMs.toFixed(2)}ms`);
});

test('启动静态纪律：入口/热路径模块不得静态 import 重型依赖，入口不得含定时器/读盘调用', () => {
  const read = (rel) => readFileSync(join(packageDir, rel), 'utf8');
  const indexSource = read('index.js');
  assert.equal(indexSource.includes('lib/state-advance.js'), false, 'index 不得静态 import state-advance（仅经 lazy-load）');
  assert.equal(indexSource.includes('static import speech-prompt-core'), false);
  assert.equal(/from\s+['"]\.\/lib\/state-advance\.js['"]/u.test(indexSource), false);
  assert.equal(/\bsetTimeout\s*\(/u.test(indexSource), false, 'index 不得含定时器');
  assert.equal(/\bsetInterval\s*\(/u.test(indexSource), false, 'index 不得含间隔定时器');
  assert.equal(/\breadFileSync\s*\(/u.test(indexSource), false, 'index 不得读盘');
  assert.equal(/\breaddirSync\s*\(/u.test(indexSource), false, 'index 不得枚举目录');

  const noStaticImport = (rel, patterns) => {
    const source = read(rel);
    for (const pattern of patterns) {
      const re = new RegExp(`^\\s*import\\s[^;]*['"][^'"]*${pattern}['"]`, 'mu');
      assert.equal(re.test(source), false, `${rel} 不得静态 import ${pattern}`);
    }
  };
  noStaticImport('lib/speech-prompt.js', ['core/prompt/layers\\.js', 'speech-prompt-core\\.js']);
  noStaticImport('lib/turn-committer.js', ['core/prompt/kinds\\.js', 'core/prompt/budget\\.js', 'state-advance\\.js']);
  noStaticImport('lib/init-machine.js', ['core/compile/chain\\.js']);
  noStaticImport('lib/archive-edit.js', ['core/compile/chain\\.js']);
  noStaticImport('lib/memory-recall.js', ['memory/token-index\\.js', 'memory/garble\\.js']);

  // 静态 import 图之外，模块顶层不得直接调用这些读盘/枚举函数（只允许出现在函数体内）。
  // 以“行首缩进 0 的调用/赋值”粗筛，防止有人把数据件读取写成模块顶层副作用。
  for (const rel of ['index.js', 'lib/archive-store.js', 'lib/init-machine.js', 'lib/speech-prompt.js', 'lib/memory-recall.js', 'lib/onboarding.js', 'lib/archive-admin.js', 'lib/turn-committer.js', 'lib/loop-bridge.js', 'lib/preflight.js', 'lib/session-binding.js', 'lib/memory-store.js', 'lib/archive-edit.js', 'lib/preset.js', 'lib/dsh-llm-port.js', 'lib/archive-admin-http.js']) {
    const source = read(rel);
    const topLevelRead = source.split(/\r?\n/u).filter((line) => {
      if (!/^(const|let|var|await\s|[A-Za-z_$][\w$]*\s*=\s*)/u.test(line)) return false;
      if (/^const\s+\w+\s*=\s*\([^)]*\)\s*=>/u.test(line)) return false;
      return /\b(readFileSync|readdirSync|statSync|realpathSync|existsSync)\s*\(/u.test(line);
    });
    assert.deepEqual(topLevelRead, [], `${rel} 存在疑似 import 期读盘/枚举顶层语句`);
  }
});

test('启动无 I/O：权限子进程只放行插件目录+app/dist 读且禁止写盘时 import+apply 仍成功，且不触碰数据件', () => {
  const tempRoot = join(packageDir, '.perm-should-not-exist');
  const script = `
    const mod = await import(process.env.XINYUN_INDEX_URL);
    let effectCleanups = 0;
    const ctx = {
      on() { return () => {}; },
      effect(fn) { const cleanup = fn(); return () => { effectCleanups += 1; if (typeof cleanup === 'function') cleanup(); }; },
    };
    const handle = mod.apply(ctx, { archivesRoot: process.env.XINYUN_TEMP_ROOT });
    const dispose = handle.dispose();
    process.stdout.write(JSON.stringify({
      configured: handle.configured,
      disposed: handle.isDisposed(),
      alreadyDisposed: dispose.alreadyDisposed,
      effectCleanups,
    }));
  `;
  const result = spawnSync(process.execPath, [
    '--permission',
    `--allow-fs-read=${packageDir}`,
    `--allow-fs-read=${join(productDir, 'app', 'dist')}`,
    '--input-type=module',
    '-e',
    script,
  ], {
    cwd: packageDir,
    env: {
      ...process.env,
      XINYUN_INDEX_URL: indexUrl,
      XINYUN_TEMP_ROOT: tempRoot,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(result.status, 0, `权限子进程 import/apply 失败（可能有 import 期数据件读取/写盘）\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  const summary = JSON.parse(result.stdout.trim().split(/\r?\n/u).pop());
  assert.equal(summary.configured, true);
  assert.equal(summary.disposed, true);
  assert.equal(summary.alreadyDisposed, false);
  assert.equal(summary.effectCleanups >= 1, true);
  assert.equal(existsSync(tempRoot), false, 'apply/dispose 不得创建 archivesRoot 目录');

  // 负控制：同一权限限制下读取 app/data 数据件必须被拒绝，证明上面的放行范围确实排除了数据件。
  const control = spawnSync(process.execPath, [
    '--permission',
    `--allow-fs-read=${packageDir}`,
    `--allow-fs-read=${join(productDir, 'app', 'dist')}`,
    '-e',
    `require('node:fs').readFileSync(process.env.XINYUN_DATA_FILE, 'utf8'); process.stdout.write('READ_OK');`,
  ], {
    cwd: packageDir,
    env: { ...process.env, XINYUN_DATA_FILE: join(dataDir, 'address-frame.json') },
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.notEqual(control.status, 0, '负控制失败：权限模型没有拦截 app/data 读取');
  assert.equal(control.stdout.includes('READ_OK'), false);
  assert.match(control.stderr, /ERR_ACCESS_DENIED|Access to this API has been restricted/iu);
});
