/** 8 段的 id（逐字＝所有者裁定的链序：壁→评价→情绪→感情→表达→说话→写回→记忆）。 */
export declare const TURN_SEGMENT_IDS: readonly ["wall", "appraisal", "emotion", "affection", "expression", "speech", "turn-write", "memory-write"];
export type TurnSegmentId = (typeof TURN_SEGMENT_IDS)[number];
/** 段的读数状态：`produced`（这段真算了）／`missing`（缺依据，`gaps` 逐条写明缺什么）。 */
export type SegmentStatus = 'produced' | 'missing';
/** 一段跑完的读数（落该段自己的片区；下游只读这份，不直接调上游）。 */
export interface SegmentRunResult {
    readonly status: SegmentStatus;
    readonly out: Readonly<Record<string, unknown>> | null;
    readonly gaps: readonly string[];
}
/** 上游交接的一份（＝上游片区里**本信号 seq** 那条记录）。 */
export interface SegmentUpstream {
    readonly status: SegmentStatus;
    readonly out: Readonly<Record<string, unknown>> | null;
}
/** 段的显式入参（信号载荷 `turnSegments[<段 id>]`；没有就 `null`，不造空对象冒充「给了」）。 */
export type SegmentProvided = Readonly<Record<string, unknown>> | null;
/** 端口：需要模型口的两段（评价／说话）与壁的语义过滤在此注入；**不给就是没接线**，不发明实现。 */
export interface TurnChainPorts {
    /** 评价（段 2）：〔H179 v4〕**旧六维端口已退役** —— 评价改「七个数」（`core/appraisal-delta.ts`），
     *  情绪改九维；本链的段 2 因此不再有模型端口，落 `missing` 并点名（不发明实现、不给旧六维）。 */
    readonly appraiseRetired?: never;
    /** 说话（段 6）：产品实现是 `core/reply.ts:composeReplyFromReadings`（要 `Llm`）。不给 ⇒ 记 `missing`。 */
    readonly compose?: (input: {
        readonly sentence: string;
        readonly atEpochSeconds: number;
    }) => Promise<{
        readonly text: string;
    }> | {
        readonly text: string;
    };
}
/** 一段的入参（`step` 的唯一入参）。 */
export interface SegmentStepInput {
    readonly id: TurnSegmentId;
    /** 本条信号的序号与载荷（只读；段不许改信号）。 */
    readonly signal: {
        readonly seq: number;
        readonly payload: Readonly<Record<string, unknown>>;
    };
    readonly now: number;
    /** 上游各段在本信号上的产出（按段 id 索引；只有**排在前面且跑过**的段在这里）。 */
    readonly upstream: Readonly<Record<string, SegmentUpstream>>;
    readonly provided: SegmentProvided;
    readonly ports: TurnChainPorts;
}
/** 一段的声明＋段落体。 */
export interface TurnSegmentSpec {
    readonly id: TurnSegmentId;
    /** 中文段名（只作读数，不参与判定）。 */
    readonly label: string;
    /** 本段读什么（**下游只读上游片区**）。 */
    readonly requires: readonly string[];
    /** 本段写什么（片区名＝段 id）。 */
    readonly provides: readonly string[];
    readonly step: (input: SegmentStepInput) => Promise<SegmentRunResult> | SegmentRunResult;
}
/** 8 段声明（顺序＝链序；`requires`／`provides` 是**片区级**的交接契约，不写实现细节）。 */
export declare const TURN_SEGMENTS: readonly TurnSegmentSpec[];
/** 按 id 取一段（未知 id ⇒ 抛，不返回 `undefined`）。 */
export declare function turnSegmentOf(id: string): TurnSegmentSpec;
/** 单段调用口（判据／单测用）：不经过 main，直接跑该段的段落体，返回该段读数。 */
export declare function runTurnSegment(id: string, input: Omit<SegmentStepInput, 'id'>): Promise<SegmentRunResult> | SegmentRunResult;
