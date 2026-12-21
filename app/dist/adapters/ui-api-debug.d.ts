/**
 * adapters/ui-api-debug.ts —— **开发者调试页的 HTML 渲染**（`impl-debug` 第一批：概览＋单模块）
 *
 * ## 边界（照 `app/reports/task-debug-design.md` §1／§4 第 1 批）
 * - **不加任何路由**（`buildAllRoutes` 与 `WRITE_ACTIONS` 一字不动 ⇒ 写入口仍恰 5 条、免鉴权仍恰 2 条）；
 * - 只把**既有 GET 路由**读到的值渲染成一页（**只读**，页内无写按钮）；
 * - **每项一句话**：说明文本来自 `ui-api-debug-dict.ts`（逐条带「文件＋行号」出处）；
 * - 缺项一律**显式写「未定／读不到＋原因」**（`ui-api-world.ts` L20–L29 的 `stored/source/reason` 形状）。
 * - 最小 HTML：**不做配色／动效**（沿用 `ui-api.ts` L224 口径）。
 */
import { type DebugRecordsRead } from './ui-api-debug-records.js';
import { type Snapshot } from '../core/snapshot.js';
/** 页面输入（全部由调用方从**既有只读路由**取来；本文件不取数、不发请求）。 */
export interface DebugPageInput {
    /** 取数时刻（Epoch 秒；调用方给的固定时钟读数——**与既有读数同名**）。 */
    readonly epochSeconds: number;
    /** 数据来源＝实际发过的只读请求（逐条 `GET path → status`）。 */
    readonly fetches: readonly string[];
    /** `GET /present/self` */
    readonly present: {
        readonly expression: unknown;
        readonly labels: unknown;
        readonly trace: unknown;
        readonly installed: unknown;
    } | null;
    /** `GET /state/self`（**读不到就 null**，写「读不到」）。 */
    readonly state: {
        readonly note?: string;
        readonly path?: string;
        readonly state?: unknown;
    } | null;
    /** `GET /init/radar` */
    readonly radar: {
        readonly total?: unknown;
        readonly bands?: readonly unknown[];
        readonly gaps?: readonly unknown[];
        readonly enums?: readonly unknown[];
    } | null;
    /** `GET /init/world` */
    readonly world: {
        readonly stored?: unknown;
        readonly world?: unknown;
        readonly source?: unknown;
        readonly reason?: unknown;
    } | null;
    /** `GET /self/memory` */
    readonly memory: {
        readonly count?: unknown;
        readonly entries?: readonly unknown[];
        readonly thresholdKind?: unknown;
        readonly sourceNote?: unknown;
    } | null;
    /** `GET /self/relation` */
    readonly relation: {
        readonly status?: unknown;
        readonly currentStage?: unknown;
        readonly reason?: unknown;
        readonly gap?: unknown;
    } | null;
    /**
     * **L3 原始记录层（第二批）**：盘上原始记录的**只读**读回（`ui-api-debug-records.ts` 收集）。
     * 不传／`stored:false` ⇒ 页面如实写「未落盘／读不到＋原因」，**不发明记录**。
     */
    readonly records?: DebugRecordsRead;
    /** **当前断面（`snap-debug`）**：§三 第 4 个消费者；只接受调用方已读好的结果，本文件不读盘。 */
    readonly snapshot?: DebugSnapshotRead;
}
/** 断面读回：读到 ⇒ `snapshot`；读不到（坏 JSON／坏 schema）⇒ `reason`。缺文件由 `readSnapshot` 给初始断面，不是错误。 */
export interface DebugSnapshotRead {
    readonly path: string;
    readonly snapshot?: Snapshot;
    readonly reason?: string;
}
/** 渲染整页（**纯函数**：同一输入 ⇒ 同一 HTML）。 */
export declare function renderDebugPage(input: DebugPageInput): string;
/** 调试页「当前断面」块（§三 第 4 个消费者）：逐字段＋`at`／`turn`＋`gaps` 逐条；数据只来自 `readSnapshot` 的返回。 */
export declare function renderSnapshotSection(input: DebugSnapshotRead | undefined): string;
