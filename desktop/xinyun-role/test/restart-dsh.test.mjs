import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildRestartLaunchSpec,
  createRestartToolDefinition,
  resolveRestartProfileDir,
} from '../lib/restart-dsh.js';

test('restart launch spec：Desktop 同时结束 host 与根 Electron，重启根 exe', () => {
  const spec = buildRestartLaunchSpec({
    argv: ['--expose-internals', 'E:\\AI\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\index.js'],
    execPath: 'E:\\AI\\DeepSeek Harness.exe',
    ppid: 4321,
    cwd: 'E:\\AI',
    env: {
      PATH: 'C:\\Windows',
      DSH_PROFILE: 'desktop',
      DSH_PROFILE_DIR: 'C:\\Users\\lenovo\\.dsh\\profiles\\desktop',
      ELECTRON_RUN_AS_NODE: '1',
      SECRET: 'must-not-copy',
    },
  });
  assert.equal(spec.mode, 'desktop');
  assert.deepEqual(spec.killPids, [process.pid, 4321]);
  assert.equal(spec.launch.executable, 'E:\\AI\\DeepSeek Harness.exe');
  assert.deepEqual(spec.launch.args, []);
  assert.equal(spec.launch.env.PATH, 'C:\\Windows');
  assert.equal(spec.launch.env.DSH_PROFILE_DIR, 'C:\\Users\\lenovo\\.dsh\\profiles\\desktop');
  assert.equal(spec.launch.env.ELECTRON_RUN_AS_NODE, undefined, 'Desktop 根 Electron 不能以 Node 模式启动');
  assert.equal(spec.launch.env.SECRET, undefined, '不要把任意环境变量带进重启任务');
});

test('restart helper：Desktop 重启会清掉 helper 启动器注入的 ELECTRON_RUN_AS_NODE', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-restart-helper-'));
  try {
    const resultFile = join(dir, 'result.json');
    const childScript = join(dir, 'child.mjs');
    writeFileSync(childScript, `import { writeFileSync } from 'node:fs';\nwriteFileSync(process.argv[2], JSON.stringify({ electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE ?? null }));\n`, 'utf8');
    const markerPath = join(dir, 'marker.turn-end');
    writeFileSync(markerPath, '1', 'utf8');
    const jobFile = join(dir, 'job.json');
    writeFileSync(jobFile, JSON.stringify({
      schema: 'xinyun-restart-job/v1',
      mode: 'desktop',
      markerPath,
      startedPath: join(dir, 'helper-started'),
      fallbackMs: 5000,
      graceMs: 0,
      restartDelayMs: 0,
      killPids: [],
      launch: {
        executable: process.execPath,
        args: [childScript, resultFile],
        cwd: dir,
        env: {},
      },
    }), 'utf8');
    const helper = fileURLToPath(new URL('../lib/restart-helper.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [helper, jobFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.status, 0, `helper 启动失败：${result.stderr}`);
    let observed = null;
    for (let i = 0; i < 50 && observed === null; i += 1) {
      if (existsSync(resultFile)) {
        try { observed = JSON.parse(readFileSync(resultFile, 'utf8')); } catch { /* 写入中，继续等 */ }
      }
      if (observed === null) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(observed, 'helper 没有拉起测试子进程');
    assert.equal(observed.electronRunAsNode, null);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('restart launch spec：CLI lab 只重启 host 自己，并原样带参数', () => {
  const argv = [
    'E:\\AI\\DeepSeek Harness.exe',
    'E:\\AI\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js',
    'web', '--no-open', '--port', '61200', '--host', '127.0.0.1',
  ];
  const spec = buildRestartLaunchSpec({
    argv,
    execPath: argv[0],
    ppid: 9999,
    cwd: 'E:\\xinyun-lab',
    env: { DSH_PROFILE: 'web', DSH_HOME: 'E:\\xinyun-lab\\dsh-home' },
  });
  assert.equal(spec.mode, 'cli-web');
  assert.deepEqual(spec.killPids, [process.pid]);
  assert.notEqual(spec.killPids.includes(9999), true, '不能把父 shell 一起结束');
  assert.deepEqual(spec.launch.args, argv.slice(1));
  assert.equal(spec.launch.cwd, 'E:\\xinyun-lab');
  assert.equal(spec.launch.env.ELECTRON_RUN_AS_NODE, '1');
});

test('restart 消息 profile 目录：DSH_PROFILE_DIR 优先，其次 DSH_HOME + DSH_PROFILE', () => {
  assert.equal(resolveRestartProfileDir({ DSH_PROFILE_DIR: 'C:\\p' }), 'C:\\p');
  assert.equal(
    resolveRestartProfileDir({ DSH_HOME: 'C:\\dsh', DSH_PROFILE: 'web' }),
    'C:\\dsh\\profiles\\web',
  );
  assert.equal(resolveRestartProfileDir({}), null);
});

test('restart_dsh 工具：必须 confirm；成功时收束回合；重复排队不重复收束', async () => {
  const calls = [];
  const controller = {
    async requestRestart(input) {
      calls.push(input);
      return { ok: true, duplicate: false, content: 'queued' };
    },
  };
  const tool = createRestartToolDefinition(controller);
  assert.equal(tool.name, 'restart_dsh');

  const refused = await tool.execute({ message: 'hi' }, { agent: { id: 'session-1' } });
  assert.equal(refused.ok, false);
  assert.equal(calls.length, 0);

  let concluded = 0;
  const accepted = await tool.execute(
    { confirm: true, message: '继续验收' },
    { agent: { id: 'session-1' }, concludeTurn: () => { concluded += 1; } },
  );
  assert.equal(accepted.ok, true);
  assert.deepEqual(calls[0], { sessionId: 'session-1', message: '继续验收' });
  assert.equal(concluded, 1);

  controller.requestRestart = async () => ({ ok: true, duplicate: true, content: 'already' });
  await tool.execute({ confirm: true }, { agent: { id: 'session-1' }, concludeTurn: () => { concluded += 1; } });
  assert.equal(concluded, 1, '已有 pending 时不再主动收束回合');
});
