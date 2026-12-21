import type { ModelTier, PromptRecordWriter } from '../core/prompt/index.js';
import type { MillisecondSource } from '../types/model-wiring.js';
/** 装配侧 env：六处 `*PromptEnv` 的公共部分（各处的 `llm`／`deadline` 由调用点另给）。 */
export interface AdapterPromptEnv {
    readonly model: string;
    readonly tier?: ModelTier;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
}
/** 模型名的**既有**读点（与 `cli/main.ts` 的 `--model-name` 缺省同源；本件不新增变量）。 */
export declare const PROMPT_MODEL_ENV = "DSH_API_MODEL_NAME";
/** 本地模型名的**既有**读点（与 `adapters/snapshot-entry.ts:localCompressModel`／`cli/turn-local.ts` 同源）。 */
export declare const PROMPT_LOCAL_MODEL_ENV = "DSH_LOCAL_MODEL_GGUF";
/**
 * 造装配侧 env。`model` 优先级：调用方显式给 > `DSH_API_MODEL_NAME` > `DSH_LOCAL_MODEL_GGUF`；
 * 都空 ⇒ `null`（**不编模型名** ⇒ 调用方不传 env，六处原路照旧）。
 */
export declare function promptEnvOf(opts: {
    /** 缓存根（`prompts` 记录落 `<root>/prompts.json`）；由入口给，缺省由调用方自己决定不再兜。 */
    readonly cacheRoot: string;
    /** 毫秒源（入口已有的桥，本件只接收）。 */
    readonly nowMilliseconds: () => number;
    /** 入口已知的模型名（如 CLI 探活通过的那一个）；不给 ⇒ 读环境变量。 */
    readonly model?: string;
    /** 入口已知的档位（如 CLI 的 `--model local|cloud`）；不给 ⇒ 由档位表按名册判、名单外按本地并记 gaps。 */
    readonly tier?: ModelTier;
    /** 读环境变量（默认 `process.env`；自跑可注入）。 */
    readonly readEnv?: (name: string) => string | undefined;
}): AdapterPromptEnv | null;
