/**
 * adapters/creed-config.ts —— 〔H316〕**信念归纳的参数与提示词装载口（唯一读文件的地方）**
 *
 * ## 为什么在这里
 * `core/memory/omen.ts`／`creed-recommend.ts`／`creed-elect.ts`／`creed-store.ts` 是纯函数（零 I/O）：
 * 阈值、词表、参数、提示词正文全部由调用方注入。本件就是那个调用方的取料口：
 * ```
 * loadOmenConfig()     读 app/data/omen.json    ⇒ OmenConfig（另从 event-points.ts 取 PROMISE 表的正则源串）
 * loadCreedConfig()    读 app/data/creed.json   ⇒ 推荐／选举／形式约束／升核心／成本
 * loadCreedPrompt()    读 prompts/creed-*.v1.md ⇒ {path, body, sha256, chars}
 * ```
 *
 * ## 三条纪律
 * - **单一事实源**：`PROMISE` 表**不复制**——本件从 `core/subconscious/event-points.ts:EVENT_EDGE_TABLES` 取，
 *   与 `event-segmenter.ts` 同一口径（team/spec-memory-arch-v3.md §5「值 import 不复制」）。
 * - **缺项就抛**：数据件里每个数都按 `{value, source|gap}` 登记；`value` 缺、类型不对、数组为空 ⇒ 抛并点名
 *   （不拿缺省值顶，缺省值只会让「谁也没定过这个数」这件事消失）。
 * - **不缓存、不写盘**：每次调用都读一次（参数件小；宁可慢一点，也不让改参数后旧值还在内存里）。
 */
import type { OmenConfig } from '../core/memory/omen.js';
import type { ClaimFormLimits, RecommendParams } from '../core/memory/creed-recommend.js';
import type { ElectParams } from '../core/memory/creed-elect.js';
import type { PromoteParams } from '../core/memory/creed-store.js';
import type { GrowthParams } from '../core/memory/creed-growth.js';
import type { DemoteParams } from '../core/memory/creed-demote.js';
/** 数据件路径（可配；本件不自定位）。 */
export declare const OMEN_CONFIG_FILE = "app/data/omen.json";
export declare const CREED_CONFIG_FILE = "app/data/creed.json";
/** 〔R109〕初始化轴表（13 根轴 id 的**唯一权威**；本件只读，不手抄清单）。 */
export declare const PRESET_AXIS_FILE = "app/data/preset-axis.json";
/** **征兆参数**（`app/data/omen.json`）：阈值、表态词表、句长上限 ＋ `PROMISE` 表源串。 */
export declare function loadOmenConfig(file?: string): OmenConfig;
/** 推荐／选举的预算 ＋ 形式约束 ＋ 升核心门槛（`app/data/creed.json`）。 */
export interface CreedConfig {
    readonly prompts: {
        readonly recommend: string;
        readonly elect: string;
        readonly growth: string;
    };
    readonly recommend: RecommendParams;
    readonly elect: ElectParams;
    readonly claimForm: Omit<ClaimFormLimits, 'pegQuestion' | 'properNouns'>;
    readonly promote: PromoteParams;
    /** 〔H318〕成长评价（升核心那一刻对感情六维的一次评价）的维集与预算。 */
    readonly growth: GrowthParams;
    /** 〔H318〕核心降级的判据（多久没用到就掉核心）。 */
    readonly demote: DemoteParams;
    readonly cost: {
        readonly model: string;
        readonly price: {
            readonly inputMissPerM: number;
            readonly inputHitPerM: number;
            readonly outputPerM: number;
            readonly fxUsdCny: number;
        };
    };
}
/** 〔R109〕一条读数的轴 id 清单（`preset-axis.json` 的 `axes[]` ＋ `personalityAxes[]`，逐字、不手抄）。 */
export declare function loadPresetAxisIds(file?: string): readonly string[];
/** **信念参数**（`app/data/creed.json`）。 */
export declare function loadCreedConfig(file?: string): CreedConfig;
/** 把数据件里的形式约束配成一份 `ClaimFormLimits`（专名表与桩问句由调用方给）。 */
export declare function claimFormOf(config: CreedConfig, pegQuestion: string, properNouns?: readonly string[]): ClaimFormLimits;
/** 提示词正文的读数（`body` 逐字，`sha256` 供报告与复核）。 */
export interface CreedPromptReading {
    readonly path: string;
    readonly body: string;
    readonly sha256: string;
    readonly chars: number;
}
/**
 * **读一条提示词正文**（路径来自 `app/data/creed.json:prompts`）。
 *
 * 〔取料口统一〕路径解析走 `prompt-files.ts:resolvePromptFile`（先 cwd/相对路径，再逐级上溯 ≤4 层）：
 * 改前这里直接 `readFileSync(相对路径)` ⇒ 成品（cwd＝`product/`）里 ENOENT、信念链断在②推荐；
 * 现在与整理链（`topic-agent.ts:loadTidyPromptBody`）同一个取料口径，成品自带 `product/prompts/` 即可独立跑。
 */
export declare function loadCreedPrompt(kind: 'recommend' | 'elect' | 'growth', config: CreedConfig): CreedPromptReading;
