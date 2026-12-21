/**
 * core/appraisal.ts —— **评价调用**（E1）：模型**只出六个数，不出话**。
 * 依据：`变量定义.md` L49「评价是**入口**…产出**六个数**」／L51「评价是『**输入 × 内部状态**』的函数」
 * ⇒ 材料给全：档案＋当前情绪＋感情＋检索到的记忆＋世界留意到的＋用户那句话。
 * 硬口径：严格 JSON 六维；解析失败／缺字段／非数／越界／多字段 ⇒ **抛错点名**，不给默认值。
 * 范围逐维取自资产 L103／L134／L190／L216／L247／L269（与 `app/data/appraisal-schema.json` 同源）。
 * 温度 0 由适配器配置落地（`LocalEndpointConfig.temperature`，端口无该字段）；截止**不自定秒数**，缺省＝不设截止。
 */
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import type { MemoryMaterial } from './memory/inject.js';
import { APPRAISAL_IDS } from './numeric/emotion-mapping.js';
import type { PromptMaterials, PromptMaterialsSource } from './prompt/index.js';
import type { ModelTier } from './prompt/index.js';
import type { PromptRecordWriter } from './prompt/index.js';
import type { MillisecondSource } from '../types/model-wiring.js';
export type AppraisalDim = (typeof APPRAISAL_IDS)[keyof typeof APPRAISAL_IDS];
/** 评价六维（键＝`appr_*` 权威 id；值∈逐维闭区间）。 */
export type Appraisal = Readonly<Record<AppraisalDim, number>>;
/** 逐维闭区间（资产原句见 schema 的 `sourceLine`）。 */
export declare const APPRAISAL_RANGES: Readonly<Record<AppraisalDim, readonly [number, number]>>;
export declare class AppraisalError extends Error {
    constructor(message: string);
}
/** 一次评价的材料（理论顺序：记忆在评价之前 ⇒ 记忆先给）。 */
export interface AppraisalMaterials {
    readonly sentence: string;
    readonly archive?: string;
    readonly emotion?: string;
    readonly affection?: string;
    readonly memories?: readonly string[] | string;
    readonly noticed?: readonly string[] | string;
    readonly world?: string;
    /**
     * **读侧总装的那一份材料**（`assembleMemoryMaterial` 的产物；与说话 `composeReplyFromReadings` **同一个对象** ⇒ 不跑两次检索）。
     * 给了它就直接用它的 `text`（三段：最近／命中／信条，世界背景已并入命中段），不再读 `memories`。
     */
    readonly memoryMaterial?: MemoryMaterial;
    readonly llm: Llm;
    /** 截止时刻（**本件不发明秒数**）；缺省＝不设截止。 */
    readonly deadline?: Timestamp;
    /**
     * **U2 统一调用层接线**（§3.6）。给了 ⇒ 评价走 `renderPrompt('appraisal')`＋`callModel`（落记录、过预算）；
     * 不给 ⇒ 保留改前那一条原路（`SYSTEM`＋拼接材料），**行为一字未改**。
     *
     * ⚠️ 不给时为何不能默认造：`model`（判档）／`clock`（计时）／`writer`（落记录）三项本件都**没有来源**，
     * 自造＝编模型名／编耗时／编落点。产品装配侧注入这三项属另一处（`core/pipeline.ts` 的 `deps.appraisal`），
     * 本文件写域外 ⇒ 登记为未决，不在此处补默认值。
     */
    readonly prompts?: AppraisalPromptEnv;
}
type Materials = Omit<AppraisalMaterials, 'llm' | 'deadline' | 'prompts'>;
/** 统一调用层接线（`PromptCallEnv` 形状在六处迁移点各写一份，结构等价、互不耦合）。 */
export interface AppraisalPromptEnv {
    readonly model: string;
    readonly tier?: ModelTier;
    readonly replyCapChars?: number;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    /** 材料来源口（§3.6 hard 1「只给 cache 与 kind」）：给了 ⇒ 材料由它供（`cache.materials(kind, ctx)`），
     *  本件不再自己组材料；不给 ⇒ 用本件的 `appraisalPromptMaterials` 兜（装配侧接线前唯一可用来源）。 */
    readonly cache?: PromptMaterialsSource;
}
/** 组装材料（缺哪段就写明缺，不替模型补）。 */
export declare function buildAppraisalMaterials(materials: Materials): string;
/** 输出要求（逐字进提示词：六键恰好、一行、不解释）。 */
export declare const APPRAISAL_OUTPUT_RULE: string;
/** 严格解析：非 JSON／非对象／多字段／缺字段／非有限数／越界 ⇒ 抛 `AppraisalError` 点名。 */
export declare function parseAppraisalReply(reply: string): Appraisal;
/** 评价材料（八段骨架的结构化输入；**只给料、不拼提示词**）。 */
export declare function appraisalPromptMaterials(materials: Materials): PromptMaterials;
/** 调一次模型拿六个数；模型层面不保证可复现（温度 0 由适配器给），解析即校验。 */
export declare function appraise(materials: AppraisalMaterials): Promise<Appraisal>;
export {};
