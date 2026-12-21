import type { SnapshotView } from '../snapshot.js';
import { type ResolvedWorldSeed } from './world-seed.js';
import type { MemoryLibraryReadIo } from './memory-library-io.js';
/** 初始化链交给本件的东西：**全部是它手里已有的值**（本件不自取时钟、不抽随机、不造数）。 */
export interface InitSnapshotCompletionInput {
    /** 断面文件（`POST /init/confirm` 刚写过骨架的那一份）。 */
    readonly snapshotPath: string;
    /** 创生时刻（epoch 秒）＝确认那一刻的时刻读数。缺／非有限 ⇒ 抛（不拿 now 顶）。 */
    readonly atEpochSeconds: number;
    /** 世界两维＋种子（`POST /init/archive` 带来的那一份；种子空 ⇒ 走 `resolveWorldSeed` 的「或随机」并记下）。 */
    readonly world: {
        readonly nature: string;
        readonly civ: string;
        readonly seed?: string | null;
    } | null | undefined;
    /**
     * 〔H52〕**已经解析好的种子**（确认那一刻解析一次，状态文件与断面共用同一个）。
     * 给了 ⇒ 本件**不再自己解析**（不再抽第二次随机）；不给 ⇒ 按 `world.seed` 原文走
     * `resolveWorldSeedFromText`（空 ⇒ 或随机），语义与改前逐字相同。
     */
    readonly resolvedSeed?: ResolvedWorldSeed;
    /** 死档案路径（缺省＝断面同目录的 `dead-archive.json`，与 `confirmDraft` 同一落点）。 */
    readonly archivePath?: string;
    /** 记忆库路径（缺省＝断面同目录的 `memory-library.json`，同上）。 */
    readonly memoryPath?: string;
}
/** 一次补全的读数（给报告与入口当证据：补了哪几格、几维、派生几条、自检过没过）。 */
export interface InitSnapshotCompletion {
    readonly snapshotPath: string;
    readonly at: number;
    readonly turn: number;
    readonly classId: string;
    readonly world: {
        readonly nature: string;
        readonly civ: string;
        readonly seed: string;
        readonly seedSource: string;
        readonly seedGenerated: boolean;
    };
    readonly archive: {
        readonly path: string;
        readonly fields: number;
        readonly keys: readonly string[];
    };
    readonly emotionDims: number;
    readonly affectionDims: number;
    readonly memoryCount: number;
    readonly memoryPath: string;
    /** 写入前的派生视图自检读数（块名：条数／非空）。 */
    readonly preWriteSelfCheck: readonly string[];
    /** 写入后**从盘上读回**再算一遍的派生叶子条数（＝53 非硬写：由 `derivedLeafPaths` 现取）。 */
    readonly onDiskDerivedLeaves: number;
    /** 落盘面（`INPUT_STATE_PATHS` 中实际出现的路径）。 */
    readonly onDiskInputState: readonly string[];
}
/**
 * **先算**：给一份原始断面对象，跑派生视图并逐块判非空。算不出 ⇒ **抛**（点名缺哪个字段／哪块为空）。
 * 抛出的文本原样带出 `deriveSnapshotView` 的那一句（`缺 at（epoch 秒）…`／`断面世界输入缺 seed…` 等）。
 */
export declare function assertSnapshotDerivable(raw: Record<string, unknown>, where: string): SnapshotView;
/**
 * **初始化那一次**：把骨架断面补成「输入与状态」齐（先算后写）。
 * 失败即抛（缺 `classId`／缺 `at`／缺世界两维／缺死档案／缺记忆库／派生算不出），**不写半截**：
 * 自检在 `mergeSnapshot` **之前**完成。
 */
export declare function completeInitSnapshot(input: InitSnapshotCompletionInput, io: MemoryLibraryReadIo): InitSnapshotCompletion;
