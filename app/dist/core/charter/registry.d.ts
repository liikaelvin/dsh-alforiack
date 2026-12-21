/**
 * core/charter/registry.ts —— 〔B0〕**能力表：capability → handler**（纯内存，零 I/O）
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md`：
 * - §四「章程调**能力**，不调**模块名**：`memory.pack`／`memory.tidy`／`memory.merge`；
 *   新库实现同一能力，换模块不换调度器」；
 * - §十 B0「模块接口：registry capability -> handler」。
 *
 * ## 三句话
 * 1. 章程只写能力名（字符串）；注册表是**唯一**把名字落到实现的地方。
 * 2. 同一能力注册两次 ⇒ 抛（不静默覆盖，免得两个模块抢一步）。
 * 3. 要能力时拿不到 ⇒ 抛并**点名**该能力 ＋ 已注册清单（fail closed）。
 *
 * 本件不认任何具体能力、不知道业务、不读盘；能力由各批的 wire 注册（B1+）。
 */
import type { CharterRequest, CharterResponse } from './contract.js';
/**
 * 模块（工作者）的签名：**只接请求、回信号**。
 * - 不许调用别的模块、不传对象；
 * - 只读写请求里声明过的文件（`inputs` 读、`outputs` 写）；
 * - 返回 `failed` 时必须带 `errorCode`（形状由 `contract.ts:validateResponse` 兜底）。
 */
export type CharterHandler = (request: CharterRequest) => CharterResponse | Promise<CharterResponse>;
/** 能力表。 */
export interface CharterCapabilityRegistry {
    /** 注册一个能力；重名 ⇒ 抛。 */
    register(capability: string, handler: CharterHandler): CharterCapabilityRegistry;
    /** 有没有这个能力。 */
    has(capability: string): boolean;
    /** 已注册能力名（快照，按注册顺序）。 */
    names(): readonly string[];
    /** 取实现；没有 ⇒ 抛并点名能力 ＋ 已注册清单。 */
    handlerOf(capability: string): CharterHandler;
    /** 已注册数量。 */
    readonly size: number;
}
/** 建一张空能力表。 */
export declare function createCapabilityRegistry(): CharterCapabilityRegistry;
