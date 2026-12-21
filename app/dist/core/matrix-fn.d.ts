import type { ActId } from './act-judge.js';
/** 两条腿（数据件 `legs` 的键）。 */
export declare const MATRIX_LEGS: readonly ["emotion", "affect"];
export type MatrixLeg = (typeof MATRIX_LEGS)[number];
/**
 * 读法维＝**当前情感六维**（`id-authority.ts`／`parameters.json` 的 id 逐字相同；与
 * `numeric/affection-impact.ts:AFFECTION_DIMENSIONS` 同一串）。
 */
export declare const MATRIX_READ_DIMS: readonly ["aff_intimacy", "aff_trust", "aff_commitment", "aff_attach_anx", "aff_attach_avo", "aff_longing"];
export type MatrixReadDim = (typeof MATRIX_READ_DIMS)[number];
/**
 * 腿一的被推动维（七维）——**与 `act-feel.ts:FEEL_DIMS` 逐字同序同名**（那边是感受层的口径来源，
 * 这里只用于装载校验「这一格的 dim 认不认」，不另立一套语义）。
 */
export declare const MATRIX_EMOTION_DIMS: readonly ["d_joy", "d_sadness", "d_disgust", "d_fear", "d_anger", "d_relief", "surprise"];
/** 腿二的被推动维（感情五维：**不含 `aff_longing`**，该维由期待链驱动，不走这条）。 */
export declare const MATRIX_AFFECT_DIMS: readonly ["aff_intimacy", "aff_commitment", "aff_trust", "aff_attach_anx", "aff_attach_avo"];
/** 数据件 `_meta.status` 的原文（构造值不许冒充定稿；与 #39／调制件同一口径）。 */
export declare const MATRIX_STATUS = "\u56E2\u961F\u6784\u9020\u00B7\u5F85\u6240\u6709\u8005\u786E\u8BA4";
/** 一格：读哪几维当前情感 ＋ 一句依据。**只有分类信息，没有数值**。 */
export interface MatrixCell {
    /** 行为（`ACT_IDS` 之一）。 */
    readonly act: string;
    /** 被推动的维（腿一 `d_*` 七维；腿二感情五维）。 */
    readonly dim: string;
    /** 相关维集合 S：这一格读哪几维当前情感（非空、不重复、都在 {@link MATRIX_READ_DIMS} 里）。 */
    readonly read: readonly string[];
    /** 一句人话依据（为什么读这几维）。 */
    readonly basis: string;
}
/** 一条腿的登记。 */
export interface MatrixLegFile {
    /** 端点 e 的来路（人话＋数据件路径；本件不存端点）。 */
    readonly endpoint: string;
    /** 读法维的来路说明。 */
    readonly readFrom: string;
    /** 该腿的被推动维（腿一七维／腿二五维）。 */
    readonly dims: readonly string[];
    readonly cells: readonly MatrixCell[];
}
export interface ActMatrixFile {
    readonly version: string;
    readonly _meta: Readonly<Record<string, unknown>>;
    readonly _formula: string;
    readonly legs: Readonly<Record<string, MatrixLegFile>>;
}
/** 一格允许出现的键（**白名单**；出现别的键 ⇒ 装载即抛，档掉一切「手感旋钮」）。 */
export declare const CELL_KEYS: readonly ["act", "dim", "read", "basis"];
/** 读法维的一项读数（复算用：原始值 ＋ 截到 [0,1] 之后的读法位置）。 */
export interface PositionTerm {
    readonly dim: string;
    readonly raw: number;
    readonly position: number;
}
/** 一格读出来的位置 p（`terms` 逐维，顺序＝数据件 `read` 的顺序）。 */
export interface PositionRead {
    readonly p: number;
    readonly terms: readonly PositionTerm[];
}
export type PositionOutcome = {
    readonly ok: true;
    readonly value: PositionRead;
} | {
    readonly ok: false;
    readonly gaps: readonly string[];
};
/**
 * **读法位置**：`p = mean( 当前情感[f] for f in S )`（各维先按定义截到 [0,1]，原始值留在 `terms` 里）。
 *
 * 缺值（某读法维读不到当前值）⇒ `ok:false` 并逐维点名（**不按 0 顶、不默认中点**）。
 */
export declare function readPositionOf(read: readonly string[], affection: Readonly<Record<string, number>>): PositionOutcome;
/**
 * **实际位移**：`d = e × (2p − 1)`。
 *
 * `p` 是 [0,1] 上的读法位置 ⇒ `2p − 1` 的零点固定在 1/2，**翻转点是结构给的，不是参数**。
 */
export declare function displacementOf(endpoint: number, p: number): number;
/** 一格的可算读数（能算出来的那一份）。 */
export interface MatrixCellReading {
    readonly act: string;
    readonly dim: string;
    readonly read: readonly string[];
    /** 端点 e（既有表那一格，原样）。 */
    readonly endpoint: number;
    readonly p: number;
    readonly terms: readonly PositionTerm[];
    readonly displacement: number;
    readonly basis: string;
}
/** 一格算不出来的原因（缺 S／缺端点／读法维缺值）。 */
export interface MatrixGap {
    readonly dim: string;
    readonly why: string;
}
/** 一条腿在一个行为上的读数。 */
export interface MatrixLegReading {
    readonly leg: MatrixLeg;
    readonly act: string;
    /** 逐维位移（只有算出来的维；缺的维在 `missing` 里，**不按 0 顶**）。 */
    readonly push: Readonly<Record<string, number>>;
    readonly cells: readonly MatrixCellReading[];
    readonly missing: readonly MatrixGap[];
    /** 该腿不覆盖的维与原因（腿二：`aff_longing` 由期待链驱动）。 */
    readonly notCovered: readonly MatrixGap[];
}
/** 取一格的登记（没有 ⇒ `undefined`；由调用方按缺 S 处理，不猜）。 */
export declare function cellOf(file: ActMatrixFile, leg: MatrixLeg, act: string, dim: string): MatrixCell | undefined;
/**
 * **一条腿在一个行为上的位移**：
 * 对每一个被推动维 `dim`：取该格的 S 与端点 `endpoints[dim]`，读当前情感算 p，落 `d = e × (2p − 1)`。
 *
 * @param file      `app/data/act-matrix.json`（已装载校验）
 * @param leg       哪条腿
 * @param act       行为（`ACT_IDS` 之一）
 * @param endpoints 端点 e（逐维；腿一＝`act-weights.json:acts[act]`（经读法表 zero 档，逐位同一），
 *                  腿二＝`affection-impulse.ts:impulseOfAct` 的 `perDim`）。**缺维／null ⇒ 该维报缺**。
 * @param affection 当前情感六维
 */
export declare function matrixLegOf(file: ActMatrixFile, leg: MatrixLeg, act: string, endpoints: Readonly<Record<string, number | null | undefined>>, affection: Readonly<Record<string, number>>): MatrixLegReading;
/**
 * **装载校验**（由 `core/init/act-data.ts:loadActData` 在装载口调用；判据不合格 ⇒ 抛错点名）。
 *
 * 判据：
 * 1. `version`／`_formula` 非空；`_meta.status` ＝「团队构造·待所有者确认」；
 * 2. 两条腿都在；每腿 `endpoint`／`readFrom` 非空、`dims` **逐字等于**该腿的被推动维；
 * 3. 每格：键名**白名单**（`act`／`dim`／`read`／`basis` —— 出现 `threshold`／`weight`／`floor`／`curve` 之类
 *    即抛，这是「不许加手感旋钮」的代码落点）、`act` 在 `ACT_IDS` 里、`dim` 在该腿的维表里、
 *    `read` 非空且都在 {@link MATRIX_READ_DIMS} 里且不重复、`basis` 非空；
 * 4. 同一腿同一 `(act, dim)` 不许重复；
 * 5. **不要求格数齐全**：缺格是**运行时报缺**（「缺 S ⇒ 报缺、不退回常数、/turn 200」），装载不替它补、也不拦。
 */
export declare function assertActMatrix(file: ActMatrixFile): void;
/**
 * **装载规范化**：先跑 {@link assertActMatrix}（坏件照抛），再把每格冻成规范形状
 * （只保留白名单四键；`read` 去重后的数组按原顺序）。
 */
export declare function normalizeActMatrix(file: ActMatrixFile): ActMatrixFile;
/** 行为 id 的类型别名（只为读数标注方便；行为判定仍归 `act-judge.ts`）。 */
export type MatrixAct = ActId;
