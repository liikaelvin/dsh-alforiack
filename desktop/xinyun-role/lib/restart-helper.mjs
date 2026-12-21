/**
 * lib/restart-helper.mjs —— 在 DSH 进程树之外运行的一次性重启助手。
 *
 * 由 restart-dsh.js 通过 WMI 启动；不 import 插件模块，只读 job JSON。
 * 它等 marker（当前回合结束）或 fallback 超时，然后 taskkill 目标进程并原样拉起。
 */
import { existsSync, readFileSync, writeFileSync, appendFileSync, openSync, closeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

const jobFile = process.argv[2];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function safeLog(job, message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    if (typeof job?.logFile === 'string' && job.logFile !== '') appendFileSync(job.logFile, line, 'utf8');
  } catch { /* 日志失败不阻断 */ }
}

function taskkill(pid) {
  try {
    const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return result.status ?? -1;
  } catch {
    return -1;
  }
}

async function main() {
  if (typeof jobFile !== 'string' || jobFile.trim() === '') throw new Error('缺少 job 文件');
  const job = JSON.parse(readFileSync(jobFile, 'utf8'));
  if (!isRecord(job) || !isRecord(job.launch)) throw new Error('job 形状不对');
  safeLog(job, `helper started pid=${String(process.pid)} mode=${String(job.mode)}`);
  try {
    const startedPath = typeof job.startedPath === 'string' && job.startedPath !== '' ? job.startedPath : `${jobFile}.helper-started`;
    writeFileSync(startedPath, `${Date.now()}\n`, 'utf8');
  } catch { /* ignore */ }
  const markerPath = typeof job.markerPath === 'string' ? job.markerPath : '';
  const fallbackMs = Number.isFinite(job.fallbackMs) && job.fallbackMs > 0 ? job.fallbackMs : 5 * 60 * 1000;
  const deadline = Date.now() + fallbackMs;
  let markerSeen = false;
  while (Date.now() < deadline) {
    if (markerPath !== '' && existsSync(markerPath)) {
      markerSeen = true;
      break;
    }
    await sleep(200);
  }
  safeLog(job, markerSeen ? 'turn-end marker seen' : 'fallback timeout; restarting anyway');
  await sleep(Number.isFinite(job.graceMs) && job.graceMs >= 0 ? job.graceMs : 1200);
  const killPids = Array.isArray(job.killPids) ? job.killPids : [];
  for (const pid of killPids) {
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
    safeLog(job, `taskkill ${String(pid)}`);
    taskkill(pid);
  }
  await sleep(Number.isFinite(job.restartDelayMs) && job.restartDelayMs >= 0 ? job.restartDelayMs : 1200);
  const env = { ...process.env, ...(job.launch.env || {}) };
  // helper 自身由 .cmd 以 ELECTRON_RUN_AS_NODE=1 启动；Desktop 根 Electron 必须去掉它，
  // 否则会以 Node 模式启动然后立即退出，GUI 不再回来。CLI/web 仍需要它为 1。
  if (job.mode === 'desktop') delete env.ELECTRON_RUN_AS_NODE;
  let logFd = null;
  if (typeof job.launchLogFile === 'string' && job.launchLogFile !== '') {
    try { logFd = openSync(job.launchLogFile, 'a'); } catch { logFd = null; }
  }
  const child = spawn(job.launch.executable, Array.isArray(job.launch.args) ? job.launch.args : [], {
    cwd: typeof job.launch.cwd === 'string' && job.launch.cwd !== '' ? job.launch.cwd : undefined,
    env,
    detached: true,
    stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
    windowsHide: false,
  });
  child.unref();
  if (logFd !== null) {
    try { closeSync(logFd); } catch { /* ignore */ }
  }
  safeLog(job, `relaunched pid=${String(child.pid)} executable=${String(job.launch.executable)}`);
}

main().catch((error) => {
  try {
    const job = typeof jobFile === 'string' && existsSync(jobFile) ? JSON.parse(readFileSync(jobFile, 'utf8')) : null;
    safeLog(job, `fatal: ${error instanceof Error ? error.stack : String(error)}`);
  } catch { /* ignore */ }
  process.exitCode = 1;
});
