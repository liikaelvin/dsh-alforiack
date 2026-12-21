/**
 * core/charter/atomic.ts —— 〔B0〕**原子写：`.tmp` → `rename` → 读回逐字校验（＋尽量 fsync）**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §三.1：「模块先写产出文件（`.tmp` → `rename` → 读回校验）」。
 * 任务 B0 原话：「原子写：.tmp→rename→读回逐字校验；尽量 fsync（文件/目录）」。
 *
 * ## 为什么还要一份（复用纪律）
 * 同仓已有 `core/cache/atomic.ts:writeJsonAtomic`（同样是 `.tmp` → `rename` → 回读比对），
 * 本件**不复制**那段顺序：JSON 落盘直接转调它，只做两件它做不到的事：
 * 1. **fsync**：写临时文件时用「open → write → fsync → close」，`rename` 后再 fsync 一次**目录**；
 * 2. **纯文本原子写**（`writeTextAtomic`）：解析 `.jsonl` 之外的产出、以及测试夹具要能逐字比对原文。
 * ⇒ 本件是薄适配，不是第二套原子写。
 *
 * ## fsync 的「尽量」
 * Windows 上打开**目录**句柄拿不到（`EPERM`／`EISDIR`），所以目录 fsync 失败**不抛**（尽力而为，
 * 读数里 `dirSync:'skipped'`）；**文件** fsync 失败则照抛 —— 那说明这一笔根本没落稳。
 *
 * ## io 口为什么可注入
 * 「断电保底」要能真跑出来（模拟断电＝在某一笔写/追加上硬失败），所以所有 fs 调用收进 `CharterIo`；
 * 生产用 `NODE_IO`，自检换成「第 N 笔追加必抛」的包装（`app/scripts/check-charter-contract.mjs`）。
 * 这是**可测缝**，不是给生产留后门：不传 io 时行为就是真 fs。
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from 'node:fs';
import { writeJsonAtomic as writeJsonAtomicReused } from '../cache/atomic.js';
/** 真 fs（同步；与同仓 cache/snapshot 一批调用）。 */
export const NODE_IO = {
    existsSync: (path) => existsSync(path),
    mkdirSync: (path) => { mkdirSync(path, { recursive: true }); },
    readFileSync: (path) => readFileSync(path, 'utf8'),
    writeFileSync: (path, text) => {
        const fd = openSync(path, 'w');
        try {
            writeSync(fd, text);
            fsyncSync(fd);
        }
        finally {
            closeSync(fd);
        }
    },
    appendFileSync: (path, text) => {
        const fd = openSync(path, 'a');
        try {
            writeSync(fd, text);
            fsyncSync(fd);
        }
        finally {
            closeSync(fd);
        }
    },
    renameSync: (from, to) => { renameSync(from, to); },
    rmSync: (path) => { rmSync(path, { force: true }); },
    fsyncDirSync: (path) => {
        // 尽力而为：拿得到目录句柄就 sync，拿不到（Windows 常态）就跳过；**不**因此让写入失败。
        try {
            const fd = openSync(path, 'r');
            try {
                fsyncSync(fd);
            }
            finally {
                closeSync(fd);
            }
            return true;
        }
        catch {
            /* 目录 fsync 不可得：跳过（文件本身已 fsync；rename 之后的目录项由 OS 负责） */
            return false;
        }
    },
    listSync: (path) => {
        try {
            return readdirSync(path);
        }
        catch {
            return [];
        }
    },
};
const parentOf = (file) => {
    const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
    return cut > 0 ? file.slice(0, cut) : '';
};
const ensureParent = (file, io) => {
    const parent = parentOf(file);
    if (parent !== '' && !io.existsSync(parent))
        io.mkdirSync(parent);
};
/**
 * 原子写纯文本：写 `<file>.tmp`（fsync）→ `rename` 覆盖 → fsync 目录 → **回读逐字比对**。
 * 任一步抛 ⇒ 尽力删掉 `.tmp`，目标文件保持原样；异常照抛（不吞）。
 */
export function writeTextAtomic(file, text, io = NODE_IO) {
    ensureParent(file, io);
    const tmp = `${file}.tmp`;
    try {
        io.writeFileSync(tmp, text);
        io.renameSync(tmp, file);
    }
    catch (error) {
        try {
            io.rmSync(tmp);
        }
        catch { /* 清理失败不掩盖原始错误 */ }
        throw new Error(`[charter] 原子写失败（${file}）：${error.message}`);
    }
    const dirSync = io.fsyncDirSync(parentOf(file));
    const back = io.readFileSync(file);
    if (back !== text) {
        throw new Error(`[charter] 写后校验不一致（${file}）：落盘 ${back.length} 字符 ≠ 待写 ${text.length} 字符`);
    }
    return { path: file, chars: text.length, verified: true, dirSync };
}
/** 把章程 io 口缩成 `core/cache/atomic.ts` 要的那份（转调它做 `.tmp`→`rename`→回读）。 */
const atomicIoOf = (io) => ({
    existsSync: (path) => io.existsSync(path),
    mkdirSync: (path) => { io.mkdirSync(path); },
    writeFileSync: (path, text) => { io.writeFileSync(path, text); },
    renameSync: (from, to) => { io.renameSync(from, to); },
    readFileSync: (path) => io.readFileSync(path),
    rmSync: (path) => { io.rmSync(path); },
    readdirSync: (path) => io.listSync(path),
});
/**
 * 原子写 JSON：**转调 `core/cache/atomic.ts:writeJsonAtomic`**（不复制那段顺序），
 * 写临时文件时已 fsync（本件的 io 口带 fsync），rename 后再 fsync 一次目录。
 */
export function writeJsonFileAtomic(file, value, io = NODE_IO) {
    const written = writeJsonAtomicReused(file, value, atomicIoOf(io));
    return { ...written, dirSync: io.fsyncDirSync(parentOf(file)) };
}
/** 读文本（缺文件 ⇒ `null`，不是空串；不替调用方补默认内容）。 */
export function readTextFile(file, io = NODE_IO) {
    if (!io.existsSync(file))
        return null;
    return io.readFileSync(file);
}
/** 读 JSON（缺文件 ⇒ `null`；坏 JSON／BOM 由 `readJsonFileReused` 同款处理，坏就抛）。 */
export function readJsonFile(file, io = NODE_IO) {
    const text = readTextFile(file, io);
    if (text === null)
        return null;
    try {
        return JSON.parse(text.replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`[charter] JSON 坏（${file}）：${error.message}`);
    }
}
//# sourceMappingURL=atomic.js.map