/**
 * core/appraisal-delta-local.ts —— **六数编码器的 Node 侧客户端**（H190 本地优先；H192 降为六数）
 *
 * 一句话 ⇒ 六个数，走本机常驻服务（`app/scripts/emotion-delta-serve.py`，默认 `http://127.0.0.1:8093/infer`）。
 * 本件**只是客户端**：不加载模型、不读盘、不联网到本机以外的任何地址。
 *
 * ## 硬口径
 * - **失败必报**：连接失败／超时／非 2xx／坏 JSON／坏形状 ⇒ 抛 `AppraisalDeltaLocalError`，消息里点名
 *   `s5`、**完整 infer URL**、阶段与原始 cause／status／字段。**绝不静默回退、绝不补 0**。
 * - 形状对齐 `AppraisalDelta`（`core/appraisal-delta.ts` 的六键）：严格校验恰好六键、有限数、值域
 *   （推动量 −1…1、惊讶 0…1）。
 * - 〔H192〕**旧七键服务返回 `d_acceptance` ⇒ 抛错点名**（接纳已改关系向度，不由本层判）：
 *   旧服务（含 `d_acceptance` 与 `undetermined`）在这里被挡住，**不静默通过**。
 */
import type { AppraisalDelta } from './appraisal-delta.js';
/** 默认 infer 地址（只绑本机回环）。 */
export declare const LOCAL_DELTA_DEFAULT_BASE_URL = "http://127.0.0.1:8093";
/** 默认超时（单句预算 30ms；100ms 已是宽限，不是容量）。 */
export declare const LOCAL_DELTA_DEFAULT_TIMEOUT_MS = 100;
/** 客户端失败（点名：阶段／URL／原文；**不吞、不降级、不补数**）。 */
export declare class AppraisalDeltaLocalError extends Error {
    constructor(message: string);
}
/** 客户端入参（`baseUrl`／`timeoutMs` 由调用方给；缺省＝本机 8093／100ms）。 */
export interface AppraisalDeltaLocalOptions {
    readonly baseUrl?: string;
    readonly timeoutMs?: number;
}
/** 客户端产出：六数（`AppraisalDelta`）。〔H192〕不再有「未判维登记」（`d_acceptance` 不属本层）。 */
export interface AppraisalDeltaLocalResult {
    readonly delta: AppraisalDelta;
}
/**
 * 本地推理一句 ⇒ 六数。**任何失败都抛 `AppraisalDeltaLocalError`**（点名 s5／URL／阶段／原文），
 * 不返回补 0 的假数，也不替调用方决定回退。
 */
export declare function inferAppraisalDeltaLocal(text: string, options?: AppraisalDeltaLocalOptions): Promise<AppraisalDeltaLocalResult>;
