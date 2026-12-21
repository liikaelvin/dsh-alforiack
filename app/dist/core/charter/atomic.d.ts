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
import type { AtomicWrite } from '../cache/atomic.js';
declare module 'node:fs' {
    function openSync(path: string, flags: string): number;
    function writeSync(fd: number, text: string): number;
    function fsyncSync(fd: number): void;
    function closeSync(fd: number): void;
}
/** 章程自己的 fs 口（比 `AtomicIo` 多一个「带 fsync 的写」和一个目录 fsync）。 */
export interface CharterIo {
    readonly existsSync: (path: string) => boolean;
    /** 建目录（含父级；已存在不报）。 */
    readonly mkdirSync: (path: string) => void;
    readonly readFileSync: (path: string) => string;
    /** 写文件 ＋ **fsync**（不是 `.tmp`；原子写负责 `.tmp` 那一层）。 */
    readonly writeFileSync: (path: string, text: string) => void;
    /** 追加一行 ＋ **fsync**（run 台账 `steps.jsonl` 用；只往后接，不覆写）。 */
    readonly appendFileSync: (path: string, text: string) => void;
    readonly renameSync: (from: string, to: string) => void;
    readonly rmSync: (path: string) => void;
    /** 目录 fsync（尽力：Windows 上多半做不到，失败就跳过）。返回是否真做到。 */
    readonly fsyncDirSync: (path: string) => boolean;
    /** 列目录里的文件名（不存在 ⇒ 空数组；断点续跑/巡检用）。 */
    readonly listSync: (path: string) => readonly string[];
}
/** 真 fs（同步；与同仓 cache/snapshot 一批调用）。 */
export declare const NODE_IO: CharterIo;
/** 一次原子写的结果（沿用 `core/cache/atomic.ts:AtomicWrite` 的形状，多一个「目录 sync 是否做到」）。 */
export interface CharterAtomicWrite extends AtomicWrite {
    /** 目录 fsync 是否真做到（Windows 上通常 false；**不代表**写失败）。 */
    readonly dirSync: boolean;
}
/**
 * 原子写纯文本：写 `<file>.tmp`（fsync）→ `rename` 覆盖 → fsync 目录 → **回读逐字比对**。
 * 任一步抛 ⇒ 尽力删掉 `.tmp`，目标文件保持原样；异常照抛（不吞）。
 */
export declare function writeTextAtomic(file: string, text: string, io?: CharterIo): CharterAtomicWrite;
/**
 * 原子写 JSON：**转调 `core/cache/atomic.ts:writeJsonAtomic`**（不复制那段顺序），
 * 写临时文件时已 fsync（本件的 io 口带 fsync），rename 后再 fsync 一次目录。
 */
export declare function writeJsonFileAtomic(file: string, value: unknown, io?: CharterIo): CharterAtomicWrite;
/** 读文本（缺文件 ⇒ `null`，不是空串；不替调用方补默认内容）。 */
export declare function readTextFile(file: string, io?: CharterIo): string | null;
/** 读 JSON（缺文件 ⇒ `null`；坏 JSON／BOM 由 `readJsonFileReused` 同款处理，坏就抛）。 */
export declare function readJsonFile(file: string, io?: CharterIo): unknown;
