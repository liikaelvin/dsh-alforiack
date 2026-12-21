/**
 * lib/restart-dsh.js —— 给任意 agent 用的“重启 DSH”工具。
 *
 * 设计：
 *  - 工具只负责：把“重启完成后要发给这个会话的消息”写进 profile 级 inbox，
 *    再把一个**在 DSH 进程树之外**的 helper 进程交给 WMI 启动。
 *  - 当前回合结束（session/event turn/end）时写 marker；helper 看到 marker（或超时）后
 *    杀 DSH 进程并原样拉起。因为 helper 不在 DSH 进程树里，taskkill /T 不会杀掉它。
 *  - 新 DSH 启动时，插件读 inbox，通过宿主 sessionController.prompt 给原会话发消息。
 *    消息是正常的用户消息（带 [DSH 重启完成] 前缀），会触发新回合，所以触发重启的 agent
 *    在重启后收到它并继续。
 *
 * 不修改 live profile；只在当前 profile 下写 xinyun-restart/ 运行目录。
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NODE_IO, readJsonFile, writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { readService } from './host-service.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

export const RESTART_TOOL_NAME = 'restart_dsh';
export const RESTART_DIRNAME = 'xinyun-restart';
export const RESTART_INBOX_FILE = 'inbox.json';
export const RESTART_DEFAULT_MESSAGE = 'DSH 已重启完成。继续刚才的工作。';
export const RESTART_FALLBACK_MS = 5 * 60 * 1000;
export const RESTART_GRACE_MS = 1200;
export const RESTART_RELAUNCH_DELAY_MS = 1200;
export const RESTART_HELPER = fileURLToPath(new URL('./restart-helper.mjs', import.meta.url));

const INBOX_SCHEMA = 'xinyun-restart-inbox/v1';

export function resolveRestartProfileDir(env = process.env) {
  const direct = typeof env.DSH_PROFILE_DIR === 'string' ? env.DSH_PROFILE_DIR.trim() : '';
  if (direct !== '') return resolve(direct);
  const home = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
  const profile = typeof env.DSH_PROFILE === 'string' ? env.DSH_PROFILE.trim() : '';
  if (home !== '' && profile !== '') return resolve(home, 'profiles', profile);
  return null;
}

function restartRootOf(profileDir) {
  return join(profileDir, RESTART_DIRNAME);
}

function inboxPathOf(profileDir) {
  return join(restartRootOf(profileDir), RESTART_INBOX_FILE);
}

function readInboxOf(profileDir) {
  const file = inboxPathOf(profileDir);
  const raw = readJsonFile(file, NODE_IO);
  if (raw === null) return { schema: INBOX_SCHEMA, items: [] };
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new Error('restart inbox 形状不对');
  }
  return { schema: INBOX_SCHEMA, items: raw.items.filter(isRecord) };
}

function writeInboxOf(profileDir, inbox) {
  const file = inboxPathOf(profileDir);
  mkdirSync(dirname(file), { recursive: true });
  writeJsonAtomic(file, { schema: INBOX_SCHEMA, items: inbox.items }, NODE_IO);
}

function selectedEnvironment(env = process.env) {
  const keepExact = new Set([
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'COMSPEC', 'ComSpec',
    'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH',
    'ProgramFiles', 'PROGRAMFILES', 'ProgramFiles(x86)', 'PROGRAMFILES(X86)',
    'ProgramData', 'PROGRAMDATA', 'CommonProgramFiles', 'COMMONPROGRAMFILES',
    'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'LANG', 'LC_ALL',
    'NODE_PATH', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE',
  ]);
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== 'string') continue;
    if (keepExact.has(key) || key.startsWith('DSH_') || key.startsWith('XINYUN_')) out[key] = value;
  }
  return out;
}

/**
 * 生成重启时使用的启动参数。Desktop 的 host 进程是根 Electron 进程的子进程；
 * CLI 模式（lab 用 Electron 当 Node 跑 dsh bin.js）只需要重启 host 自己。
 */
export function buildRestartLaunchSpec(input = {}) {
  const argv = Array.isArray(input.argv) ? input.argv.map(String) : process.argv.map(String);
  const execPath = isNonEmptyText(input.execPath) ? input.execPath : process.execPath;
  const ppid = Number.isInteger(input.ppid) ? input.ppid : process.ppid;
  const cwd = isNonEmptyText(input.cwd) ? input.cwd : process.cwd();
  const env = isRecord(input.env) ? input.env : process.env;
  const desktopHost = argv.some((arg) => arg.toLowerCase().includes('dsh-desktop-host'));
  const cliHost = argv.some((arg) => /\bdsh[\\/]lib[\\/]bin\.js$/iu.test(arg) || arg.toLowerCase().endsWith('dsh\\lib\\bin.js'));
  const killPids = [];
  if (desktopHost) {
    if (Number.isInteger(process.pid) && process.pid > 0) killPids.push(process.pid);
    if (Number.isInteger(ppid) && ppid > 0 && !killPids.includes(ppid)) killPids.push(ppid);
  } else {
    if (Number.isInteger(process.pid) && process.pid > 0) killPids.push(process.pid);
  }
  const baseEnv = selectedEnvironment(env);
  if (desktopHost) {
    // Desktop 根 Electron 不是 Node 脚本；它不能被 helper 的 ELECTRON_RUN_AS_NODE 继承。
    delete baseEnv.ELECTRON_RUN_AS_NODE;
    return {
      mode: 'desktop',
      killPids,
      launch: {
        executable: execPath,
        args: [],
        cwd,
        env: baseEnv,
      },
    };
  }
  return {
    mode: cliHost ? 'cli-web' : 'cli',
    killPids,
    launch: {
      executable: execPath,
      args: argv.slice(1),
      cwd,
      env: { ...baseEnv, ELECTRON_RUN_AS_NODE: env.ELECTRON_RUN_AS_NODE ?? '1' },
    },
  };
}

function powershellExecutable() {
  const root = typeof process.env.SystemRoot === 'string' && process.env.SystemRoot.trim() !== ''
    ? process.env.SystemRoot.trim()
    : 'C:\\Windows';
  const candidate = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return existsSync(candidate) ? candidate : 'powershell.exe';
}

function wmiCommandLineOf(launchPath) {
  return `cmd.exe /c call "${launchPath}"`;
}

async function startHelperOutOfTree({ profileDir, jobId, jobPath, logPath }) {
  const root = restartRootOf(profileDir);
  const launchPath = join(root, 'jobs', `${jobId}.cmd`);
  const helperCommand = `"${process.execPath}" "${RESTART_HELPER}" "${jobPath}"`;
  const batch = [
    '@echo off',
    'set "ELECTRON_RUN_AS_NODE=1"',
    `${helperCommand} >> "${logPath}" 2>&1`,
    '',
  ].join('\r\n');
  writeFileSync(launchPath, batch, 'utf8');
  const commandLine = wmiCommandLineOf(launchPath);
  const ps = [
    `$cmd = '${commandLine.replace(/'/gu, "''")}'`,
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }`,
    `if ($null -eq $r -or $r.ReturnValue -ne 0) { throw "Win32_Process.Create failed: $($r.ReturnValue)" }`,
    'Write-Output $r.ProcessId',
  ].join('; ');
  const child = spawn(powershellExecutable(), [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps,
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolvePromise) => {
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      resolvePromise(-124);
    }, 15000);
    child.once('error', (error) => {
      clearTimeout(timer);
      stderr += messageOf(error);
      resolvePromise(-1);
    });
    child.once('close', (exitCode) => {
      clearTimeout(timer);
      resolvePromise(exitCode ?? -1);
    });
  });
  if (code !== 0) {
    throw new Error(`无法启动重启 helper（WMI exit=${String(code)}）：${(stderr || stdout).trim().slice(0, 500)}`);
  }
  return launchPath;
}

function messageOfEntry(entry) {
  const text = isNonEmptyText(entry.message) ? entry.message.trim() : RESTART_DEFAULT_MESSAGE;
  return `[DSH 重启完成]\n${text}`;
}

/**
 * @param {{
 *   ctx: any,
 *   signal?: AbortSignal,
 *   profileDir?: string | null,
 *   now?: () => number,
 *   restartId?: string,
 *   env?: NodeJS.ProcessEnv,
 *   logger?: (line: string) => void,
 * }} options
 */
export function createRestartController(options = {}) {
  const ctx = options.ctx ?? null;
  const signal = options.signal;
  const profileDir = isNonEmptyText(options.profileDir) ? options.profileDir : resolveRestartProfileDir(options.env ?? process.env);
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const logger = typeof options.logger === 'function' ? options.logger : () => {};
  let disposed = false;
  let listenerDisposer = null;
  let retryTimer = null;

  const log = (line) => {
    try { logger(line); } catch { /* 诊断失败不影响主流程 */ }
  };

  const writeMarkerFor = (sessionId) => {
    if (profileDir === null) return;
    try {
      const inbox = readInboxOf(profileDir);
      for (const item of inbox.items) {
        if (item.deliveredAt !== undefined) continue;
        if (item.sessionId !== sessionId) continue;
        if (!isNonEmptyText(item.markerPath)) continue;
        try { writeFileSync(item.markerPath, `${now()}\n`, 'utf8'); } catch { /* helper 超时会保底 */ }
      }
    } catch (error) {
      log(`restart marker failed: ${messageOf(error)}`);
    }
  };

  const onSessionEvent = (session, event) => {
    if (disposed || !isRecord(event) || event.type !== 'turn/end') return;
    const sessionId = isNonEmptyText(session?.id) ? session.id.trim() : '';
    if (sessionId === '') return;
    writeMarkerFor(sessionId);
  };

  const installListener = () => {
    if (disposed || typeof ctx?.on !== 'function') return;
    try {
      const disposer = ctx.on('session/event', onSessionEvent);
      if (typeof disposer === 'function') listenerDisposer = disposer;
    } catch (error) {
      log(`restart listener failed: ${messageOf(error)}`);
    }
  };

  const cleanupJobFiles = (entry) => {
    if (profileDir === null) return;
    const jobDir = join(restartRootOf(profileDir), 'jobs');
    for (const path of [entry.markerPath, entry.jobPath, entry.launchPath, entry.startedPath, entry.logPath, entry.launchLogPath]) {
      if (!isNonEmptyText(path)) continue;
      try { rmSync(path, { force: true }); } catch { /* 清理失败不阻断 */ }
    }
    try { rmSync(jobDir, { recursive: false, force: true }); } catch { /* 非空目录会失败 */ }
  };

  const deliverPending = async () => {
    if (disposed || profileDir === null) return;
    let inbox;
    try {
      inbox = readInboxOf(profileDir);
    } catch (error) {
      log(`restart inbox read failed: ${messageOf(error)}`);
      scheduleDelivery(5000);
      return;
    }
    const pending = inbox.items.filter((item) => item.deliveredAt === undefined);
    // 当前进程写下的 pending 不在这里投递；那是重启前的旧进程。
    const deliverable = pending.filter((item) => item.requesterPid !== process.pid);
    if (deliverable.length === 0) return;
    const sc = readService(ctx, 'sessionController');
    if (!sc || typeof sc.prompt !== 'function') {
      scheduleDelivery(1000);
      return;
    }
    let changed = false;
    for (const item of deliverable) {
      if (disposed) return;
      if (!isNonEmptyText(item.sessionId) || !isNonEmptyText(item.requestId)) continue;
      try {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
        const result = await sc.prompt({
          requestId: item.requestId,
          sessionId: item.sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: messageOfEntry(item) }],
          clientTimeZone: timeZone,
        }, signal);
        if (result?.accepted === true) {
          item.deliveredAt = now();
          changed = true;
          cleanupJobFiles(item);
          log(`restart message delivered to ${item.sessionId}`);
        }
      } catch (error) {
        item.lastError = messageOf(error).slice(0, 500);
        item.attempts = (Number.isInteger(item.attempts) ? item.attempts : 0) + 1;
        changed = true;
        log(`restart delivery failed for ${item.sessionId}: ${messageOf(error)}`);
      }
    }
    if (changed) {
      inbox.items = inbox.items.filter((item) => item.deliveredAt === undefined);
      try { writeInboxOf(profileDir, inbox); } catch (error) { log(`restart inbox write failed: ${messageOf(error)}`); }
    }
    const left = inbox.items.some((item) => item.deliveredAt === undefined && item.requesterPid !== process.pid);
    if (left) scheduleDelivery(1000);
  };

  const scheduleDelivery = (delayMs) => {
    if (disposed) return;
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      deliverPending().catch((error) => log(`restart delivery loop failed: ${messageOf(error)}`));
    }, delayMs);
    if (typeof retryTimer.unref === 'function') retryTimer.unref();
  };

  const hasDeliverable = () => {
    if (profileDir === null) return false;
    try {
      return readInboxOf(profileDir).items.some((item) => item.deliveredAt === undefined && item.requesterPid !== process.pid);
    } catch {
      return true;
    }
  };

  const startDelivery = (delayMs = 500) => {
    if (disposed) return;
    if (hasDeliverable()) scheduleDelivery(delayMs);
  };

  installListener();
  startDelivery(500);

  return {
    profileDir,
    start: () => startDelivery(500),
    onSessionEvent,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      if (typeof listenerDisposer === 'function') {
        try { listenerDisposer(); } catch { /* ignore */ }
      }
      listenerDisposer = null;
    },
    /** 请求重启；返回回执。调用方需要保证 exec.agent 存在。 */
    requestRestart: async (input = {}) => {
      if (disposed) return { ok: false, reason: '重启控制器已释放' };
      if (profileDir === null) return { ok: false, reason: '找不到当前 DSH profile 目录，无法排重启消息' };
      const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
      if (sessionId === '') return { ok: false, reason: '无法确定当前会话，未重启' };
      const message = isNonEmptyText(input.message) ? input.message.trim() : RESTART_DEFAULT_MESSAGE;
      if (Array.from(message).length > 4000) return { ok: false, reason: '重启消息最长 4000 字' };
      const root = restartRootOf(profileDir);
      const jobsDir = join(root, 'jobs');
      mkdirSync(jobsDir, { recursive: true });
      let inbox;
      try { inbox = readInboxOf(profileDir); } catch (error) {
        return { ok: false, reason: `读取重启队列失败：${messageOf(error)}` };
      }
      const existing = inbox.items.find((item) => item.sessionId === sessionId && item.deliveredAt === undefined);
      if (existing !== undefined) {
        return {
          ok: true,
          duplicate: true,
          restartId: existing.id,
          sessionId,
          message: existing.message,
          afterTurn: true,
          content: '这个会话已经排了一次重启；等它完成，重启后你会收到消息。',
        };
      }
      const id = isNonEmptyText(options.restartId) ? options.restartId : randomUUID();
      const jobId = id;
      const jobPath = join(jobsDir, `${jobId}.json`);
      const markerPath = join(jobsDir, `${jobId}.turn-end`);
      const startedPath = join(jobsDir, `${jobId}.helper-started`);
      const logPath = join(jobsDir, `${jobId}.helper.log`);
      const launchLogPath = join(jobsDir, `${jobId}.launch.log`);
      const launchPath = join(jobsDir, `${jobId}.cmd`);
      const spec = buildRestartLaunchSpec(options.launchInput ?? {});
      const job = {
        schema: 'xinyun-restart-job/v1',
        id,
        jobId,
        markerPath,
        startedPath,
        logFile: logPath,
        launchLogFile: launchLogPath,
        fallbackMs: RESTART_FALLBACK_MS,
        graceMs: RESTART_GRACE_MS,
        restartDelayMs: RESTART_RELAUNCH_DELAY_MS,
        killPids: spec.killPids,
        launch: spec.launch,
        mode: spec.mode,
        createdAt: now(),
      };
      const item = {
        id,
        sessionId,
        message,
        requestId: `dsh-restart-${id}`,
        jobId,
        jobPath,
        markerPath,
        startedPath,
        logPath,
        launchLogPath,
        launchPath,
        requesterPid: process.pid,
        requestedAt: now(),
        attempts: 0,
      };
      try {
        writeFileSync(jobPath, `${JSON.stringify(job, null, 2)}\n`, 'utf8');
        inbox.items.push(item);
        writeInboxOf(profileDir, inbox);
        const actualLaunchPath = await startHelperOutOfTree({ profileDir, jobId, jobPath, logPath });
        item.launchPath = actualLaunchPath;
        let helperStarted = false;
        for (let i = 0; i < 40; i += 1) {
          if (existsSync(startedPath)) { helperStarted = true; break; }
          await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
        }
        return {
          ok: true,
          restartId: id,
          sessionId,
          message,
          afterTurn: true,
          duplicate: false,
          helperStarted,
          content: `已排队重启。当前回合结束后 DSH 会重启；重启后这个会话会收到“${message}”。`,
        };
      } catch (error) {
        // 回滚：helper 没启动或启动失败，不能留下一个假 pending。
        try {
          const latest = readInboxOf(profileDir);
          latest.items = latest.items.filter((candidate) => candidate.id !== id);
          writeInboxOf(profileDir, latest);
        } catch { /* ignore */ }
        cleanupJobFiles(item);
        return { ok: false, reason: `未能安排重启：${messageOf(error)}` };
      }
    },
  };
}

/** 给全局 agent 工具用的工具定义。需要由 index.js 在 host tools 服务上注册。 */
export function createRestartToolDefinition(controller) {
  const definition = {
    name: RESTART_TOOL_NAME,
    description: '重启整个 DSH 宿主。调用后当前回合会结束；重启完成后，同一会话会收到一条 [DSH 重启完成] 消息并继续。会影响正在运行的其他任务，仅在确实需要加载新代码/配置时使用。',
    parameters: {
      type: 'object',
      properties: {
        confirm: { type: 'boolean', description: '必须显式传 true；否则不会重启。' },
        message: {
          type: 'string',
          description: '重启完成后发给触发重启的 agent 的消息。省略则用“DSH 已重启完成。继续刚才的工作。”',
        },
      },
      required: ['confirm'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: typeof value?.content === 'string' ? value.content : '' }],
    },
    async execute(rawArgs, exec) {
      const args = isRecord(rawArgs) ? rawArgs : {};
      if (args.confirm !== true) {
        return { ok: false, reason: '需要 confirm: true 才重启。', content: '没有重启：请显式传 confirm: true。' };
      }
      const sessionId = exec?.agent?.id;
      if (!isNonEmptyText(sessionId)) {
        return { ok: false, reason: '无法确定当前 agent 的会话，未重启。', content: '没有重启：当前调用没有绑定的 agent 会话。' };
      }
      const outcome = await controller.requestRestart({
        sessionId,
        message: typeof args.message === 'string' ? args.message : undefined,
      });
      if (outcome.ok === true && outcome.duplicate !== true && typeof exec?.concludeTurn === 'function') {
        // 让宿主在本次工具结果后收束回合；helper 等 turn/end 的 marker 再动手。
        exec.concludeTurn();
      }
      return outcome;
    },
  };
  return definition;
}

export default {
  RESTART_TOOL_NAME,
  resolveRestartProfileDir,
  buildRestartLaunchSpec,
  createRestartController,
  createRestartToolDefinition,
};
