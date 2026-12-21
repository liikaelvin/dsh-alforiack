/**
 * lib/rollback-store.js —— 档案回滚点（防「AI 昏头的无心之失」）
 *
 * 设计出处：docs/DESIGN-RECORD-2026-12-17.md 第三节（威胁模型：防误改、不防有心人）。
 *
 * 它是什么：
 *   每次成功提交后，把档案的「连续性关键文件」整份复印件写到一个**档案目录之外**的
 *   受控根目录。这个目录不随档案走，所以用户/agent 误改、误删档案工作区时，
 *   上一份好状态仍然完整存在，可以一键救回——「别让无心之失杀死一个角色」。
 *
 * 它不是什么：
 *   - 不是加密/防篡改（威胁模型不含有心人）；
 *   - 不参与并发/提交判定（档案锁 + 两阶段提交 + revision 门控已经完整，见设计纪要 2.2）；
 *   - 不改变 snapshot 作为「唯一提交点」的地位——本模块在整轮提交成功后才被通知。
 *
 * 关键不变量：
 *   1. 快照根目录独立于任何档案工作区（默认放在 archivesRoot 之外）。
 *   2. 快照文件不可变（写后不覆盖，靠序号递增）；只清理超过保留数的旧份。
 *   3. 原子写（.tmp→rename→回读校验），写失败 fail-visible，绝不静默吞掉。
 *   4. 恢复必须先逐文件校验快照哈希，任一不符即拒绝（fail-closed），然后逐文件原子写回。
 */
import { join, resolve, dirname } from 'node:path';
import { writeJsonAtomic, readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { hashCanonical, xinyunPaths } from './archive-store.js';

export const ROLLBACK_SCHEMA = 'xinyun-rollback/v1';
export const DEFAULT_KEEP = 20;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 默认快照根：<archivesRoot> 同级的 .xinyun-rollbacks，保证不在任何档案工作区内。 */
export function defaultRollbackRoot(archivesRoot) {
  const root = resolve(archivesRoot);
  return join(dirname(root), '.xinyun-rollbacks');
}

/**
 * 连续性关键文件：这些决定「她的今天是否依赖她的昨天」。
 * 全部来自 xinyunPaths（单一出口），不自行拼路径。
 */
function criticalFiles(runtimeDir) {
  const p = xinyunPaths(runtimeDir);
  return [
    ['snapshot', p.snapshotPath],
    ['memory', p.memoryPath],
    ['cognition', p.cognitionPath],
    ['cognitionSide', p.cognitionSidePath],
    ['identity', p.identityPath],
    ['personaBlocks', p.personaBlocksPath],
    ['chatLog', p.chatLogPath],
    ['turnCommit', p.turnCommitPath],
    ['sessionBinding', p.sessionBindingPath],
    ['manifest', p.manifestPath],
  ];
}

export class RollbackStore {
  /**
   * @param {{
   *   rollbackRoot: string,
   *   io?: typeof NODE_IO,
   *   nowIso?: () => string,
   *   keep?: number,
   * }}
   */
  constructor(options = {}) {
    const root = typeof options.rollbackRoot === 'string' ? options.rollbackRoot.trim() : '';
    if (root === '') {
      throw new XinyunError('INVALID_INPUT', 'RollbackStore 需要显式注入 rollbackRoot（拒绝依赖 cwd）', {
        stage: 'rollback', retryable: false,
      });
    }
    this.rollbackRoot = resolve(root);
    this.io = options.io ?? NODE_IO;
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    this.keep = Number.isInteger(options.keep) && options.keep > 0 ? options.keep : DEFAULT_KEEP;
  }

  _archiveDir(archiveId) {
    if (typeof archiveId !== 'string' || archiveId.trim() === '') {
      throw new XinyunError('INVALID_INPUT', 'archiveId 必须是非空字符串', { stage: 'rollback' });
    }
    return join(this.rollbackRoot, archiveId);
  }

  /**
   * 写一份不可变回滚点。整轮提交成功后调用。
   * @returns {{id, archiveId, turn, at, files: number, path}}
   */
  save({ archiveId, runtimeDir, turn = null }) {
    const dir = this._archiveDir(archiveId);
    if (!this.io.existsSync(dir)) this.io.mkdirSync(dir, { recursive: true });

    const files = [];
    for (const [name, absPath] of criticalFiles(runtimeDir)) {
      if (!this.io.existsSync(absPath)) {
        // 关键文件缺失也是有效信息：记 null，恢复时按「原本就不存在」处理（删回）。
        files.push({ name, path: absPath, hash: null, content: null });
        continue;
      }
      const content = JSON.parse(this.io.readFileSync(absPath, 'utf8').replace(/^\uFEFF/u, ''));
      files.push({ name, path: absPath, hash: hashCanonical(content), content });
    }

    const listed = this.io.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
    const seq = listed.length === 0 ? 1 : this._nextSeq(listed);
    const id = `${String(seq).padStart(6, '0')}-turn${turn === null ? 'na' : turn}-${Date.parse(this.nowIso())}`;
    const snapshot = {
      schema: ROLLBACK_SCHEMA, archiveId, seq,
      turn: Number.isFinite(turn) ? turn : null,
      at: this.nowIso(),
      files,
    };
    const target = join(dir, `${id}.json`);
    // 原子写；失败原样抛（fail-visible，不吞）。
    writeJsonAtomic(target, snapshot, this.io);

    this._prune(dir);
    return { id, archiveId, turn, at: snapshot.at, files: files.length, path: target };
  }

  _nextSeq(listed) {
    let max = 0;
    for (const name of listed) {
      const m = /^(\d+)-/.exec(name);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return max + 1;
  }

  _prune(dir) {
    const listed = this.io.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
    while (listed.length > this.keep) {
      const old = listed.shift();
      try { this.io.rmSync(join(dir, old), { force: true }); } catch { /* 清理失败不影响本次快照 */ }
    }
  }

  /** 列出某档案的回滚点（新→旧），不含文件内容。 */
  list(archiveId) {
    const dir = this._archiveDir(archiveId);
    if (!this.io.existsSync(dir)) return [];
    return this.io.readdirSync(dir).filter((n) => n.endsWith('.json')).sort().reverse().map((name) => {
      const raw = readJsonFile(join(dir, name), this.io);
      return isRecord(raw) ? {
        id: name.replace(/\.json$/, ''),
        turn: raw.turn ?? null,
        at: raw.at ?? null,
        files: Array.isArray(raw.files) ? raw.files.length : 0,
      } : null;
    }).filter(Boolean);
  }

  /**
   * 从指定回滚点恢复。先逐文件校验快照哈希（fail-closed），再逐文件原子写回。
   * @returns {{archiveId, id, restored: string[], removed: string[]}}
   */
  restore({ archiveId, id }) {
    const dir = this._archiveDir(archiveId);
    if (typeof id !== 'string' || !/^[0-9]+-/.test(id) || id.includes('..') || id.includes('/') || id.includes('\\')) {
      throw new XinyunError('INVALID_INPUT', '回滚点 id 非法', { stage: 'rollback', retryable: false, detail: { id } });
    }
    const file = join(dir, `${id}.json`);
    const snap = readJsonFile(file, this.io);
    if (!isRecord(snap) || snap.schema !== ROLLBACK_SCHEMA) {
      throw new XinyunError('ROLLBACK_NOT_FOUND', `回滚点不存在或 schema 不符：${id}`, {
        stage: 'rollback', retryable: false, detail: { path: file },
      });
    }
    // fail-closed：快照自身任何一条哈希不符即拒绝，绝不用坏快照覆盖。
    for (const entry of snap.files) {
      if (entry.hash !== null && hashCanonical(entry.content) !== entry.hash) {
        throw new XinyunError('ROLLBACK_CORRUPT', `回滚点内容校验失败：${entry.name}`, {
          stage: 'rollback', retryable: false, detail: { path: file, name: entry.name },
        });
      }
    }
    const restored = [];
    const removed = [];
    for (const entry of snap.files) {
      if (entry.hash === null) {
        if (this.io.existsSync(entry.path)) {
          this.io.rmSync(entry.path, { force: true });
          removed.push(entry.name);
        }
        continue;
      }
      writeJsonAtomic(entry.path, entry.content, this.io);
      restored.push(entry.name);
    }
    return { archiveId, id, restored, removed };
  }
}
