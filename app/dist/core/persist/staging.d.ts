/**
 * core/persist/staging.ts —— **草稿区 + 提交**（抄写／整理／期待的写域）
 *
 * ## 所有者口径（2026-12-04，逐字）
 * 「然后是抄写，整理，期待。都是 agent 任务。……先把镜像副本给他们，让这些人在自己的草稿区
 *   写完，检查完毕，再覆盖到真实数据，下次读到的时候就是生效的时候。」
 *
 * ## 流程（三步，缺一步都不算生效）
 *
 * ```
 * openDraft(store, {writer, at})   → 读真实文件 → 写一份**镜像副本**进草稿区；返回草稿路径
 * （agent 在草稿上改：改的是副本，真实文件一个字节不动）
 * commitDraft(store, draftPath)    → 逐条结构校验 → 通过才**原子覆盖**真实文件 → 删草稿
 * ```
 *
 * ## 规矩
 * - 草稿区按 store 分：`<真实文件>.draft-<writer>.json`（同目录、不跨域）；
 * - 草稿里带 `meta: {writer, at, source}`，提交时核对 **writer 在 store 白名单里**；
 * - 提交前**逐条**跑 `store.validate`（草稿是自由编辑的，结构不能自由）；
 * - 覆盖用 `writeJsonAtomic`（`.tmp` → `rename` → 回读逐字校验），所以读者要么看到旧的、要么看到新的；
 * - **未提交 = 不生效**：真实文件在提交前完全不变（自检里逐字比对）。
 */
import { type DocumentSpec, type StoreSpec, type WriterId } from './store.js';
/** 草稿区的元信息（写进草稿文件，提交时核对）。 */
export interface DraftMeta {
    readonly writer: WriterId;
    /** 这一拍的时刻（来自请求／触发器；本件不读钟）。 */
    readonly at: number;
    /** 镜像自哪个真实文件（防串档）。 */
    readonly source: string;
}
export interface DraftHandle {
    readonly ok: boolean;
    /** 草稿文件路径（`ok:false` 时为空串）。 */
    readonly path: string;
    readonly entries: number;
    readonly reason: string | null;
}
/** 打开草稿：把真实文件**镜像**一份给 agent（真实文件不动）。 */
export declare function openDraft(store: StoreSpec, meta: DraftMeta): DraftHandle;
/** 读草稿（agent 改完之后，提交前先看一遍也是这个口）。 */
export declare function readDraft(store: StoreSpec, writer: WriterId): {
    readonly meta: DraftMeta | null;
    readonly entries: readonly Record<string, unknown>[];
    readonly path: string;
};
/**
 * 单例文档（信念库／期待链／话题库／快照）的草稿：先把真实文档镜像一份给 agent，
 * 它改草稿、提交时才覆盖真实文件。规矩与条目库那份完全一样（写者白名单、meta 核对、结构校验）。
 */
export declare function openDocumentDraft(spec: DocumentSpec, meta: DraftMeta): DraftHandle;
/** 读文档草稿（改完之后、提交之前看一眼也走它）。 */
export declare function readDocumentDraft(spec: DocumentSpec, writer: WriterId): {
    readonly meta: DraftMeta | null;
    readonly doc: Readonly<Record<string, unknown>> | null;
    readonly path: string;
};
/** 提交文档草稿：核对 meta → 结构校验 → 原子覆盖真实文件 → 删草稿。 */
export declare function commitDocumentDraft(spec: DocumentSpec, writer: WriterId): CommitResult;
export interface CommitResult {
    readonly ok: boolean;
    readonly written: number;
    readonly reason: string | null;
}
/**
 * 提交草稿：**逐条校验 → 原子覆盖真实文件 → 删草稿**。
 *
 * 任一条不合结构 ⇒ 整份拒绝（真实文件一个字节不动）。这就是「检查完毕，再覆盖」。
 */
export declare function commitDraft(store: StoreSpec, writer: WriterId): CommitResult;
