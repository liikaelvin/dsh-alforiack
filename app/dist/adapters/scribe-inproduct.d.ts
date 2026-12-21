/**
 * adapters/scribe-inproduct.ts —— **抄写轮：产品内驱动**（不碰 DSH、不需要重启）
 *
 * 所有者 2026-11-28：「抄写跟 DSH 没有丝毫关系！」
 * 抄写只要三样：调模型、读表、提案；产品侧全都有 ⇒ 不走插件、不开第二实例。
 *
 * 循环：模型回工具请求行 → 产品解析＋校验＋落盘 → 把拒收原因回给模型 → 最多 3 轮。
 */
import type { Llm } from '../ports/llm.js';
/** 出生自带的语言经验（表文件不在时以它为初始内容；与 `lexicon-store.LEXICON_SEED_FILE` 同值）。 */
export declare const SEED_FILE = "app/data/cognition-seed.json";
/** 轮次上限（与规格一致：3 轮，防打转）。 */
export declare const SCRIBE_INPRODUCT_MAX_ROUNDS = 3;
export interface ScribeInProductDeps {
    readonly llm: Llm;
    /** 字典表文件（缺省 `app/runtime/cognition-lexicon.json`）。 */
    readonly tableFile: string;
    /** 毫秒源（入口的钟；不另读）。 */
    readonly nowMilliseconds: () => number;
    /** 读数出口。 */
    readonly log?: (line: string) => void;
}
export interface ScribeInProductReading {
    readonly rounds: number;
    readonly written: number;
    readonly rejected: readonly string[];
    readonly gap: string | null;
}
/**
 * 跑一轮抄写（产品内，**不派 HTTP**）。调用方不要 await 在对话等待路径上。
 */
export declare function runScribeInProduct(deps: ScribeInProductDeps, materials: {
    readonly dialogue: readonly string[];
    readonly summary: string | null;
}): Promise<ScribeInProductReading>;
