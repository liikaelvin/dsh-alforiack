import type { TidyStore } from './topic-agent.js';
/** 一条纠正记录（**只带这四样**：指向谁、为什么、什么时候、这是什么）。 */
export interface TidyCorrection {
    readonly kind: 'correction';
    /** 被纠正的旧条目身份键（`topic-agent.ts:tidyEntryIdentityOf`；必须在库里真实存在）。 */
    readonly targetIdentity: string;
    /** 纠正理由（人话；非空）。 */
    readonly reason: string;
    /** 追加这条记录的时刻（epoch 毫秒；本件不读时钟，由调用方给）。 */
    readonly at: number;
}
/** 能挂纠正记录的库：话题库（三池）＋ 可选的 `corrections`（缺省＝没有纠正记录）。 */
export interface TidyStoreWithCorrections extends TidyStore {
    readonly corrections?: readonly TidyCorrection[];
}
/** `appendCorrection()` 的入参（形状即 `TidyCorrection` 去掉 `kind`）。 */
export interface AppendCorrectionRequest {
    readonly targetIdentity: string;
    readonly reason: string;
    readonly at: number;
}
/** 库里的纠正记录（缺字段 ⇒ 空表；形状不对 ⇒ 抛，不猜）。 */
export declare function correctionsOf(store: TidyStore | TidyStoreWithCorrections | unknown): readonly TidyCorrection[];
/** 库里是否有这个身份（桩条目／未成条池／太泛池任一处；校验纠正的指向用）。 */
export declare function identityExists(store: TidyStore | TidyStoreWithCorrections, identity: string): boolean;
/**
 * **追加一条纠正记录**（append-only 的唯一写入口）：
 * ```
 * 旧条目：一字不动（不进这个函数的作用范围——本函数只往库上挂一条新记录）
 * 新记录：{ kind:'correction', targetIdentity, reason, at }   ← 只有这四样
 * 校验：  targetIdentity 必须真实存在（不存在 ⇒ 抛，不建悬空指针）
 * ```
 * 返回新库（入参不动）与这条记录本身；同一身份可以被纠正多次（每次各追加一条，历史按顺序留着）。
 */
export declare function appendCorrection(store: TidyStore | TidyStoreWithCorrections, request: AppendCorrectionRequest): {
    readonly store: TidyStoreWithCorrections;
    readonly correction: TidyCorrection;
};
