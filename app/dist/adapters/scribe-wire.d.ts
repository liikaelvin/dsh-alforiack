/**
 * adapters/scribe-wire.ts —— **抄写轮**（认知层写手）的产品侧接线
 *
 * 口径：`docs/cognition-writeback.md` v2 §三／§七／§九（所有者 2026-11-28）：
 * > 「抄写轮跟时段整理同一时间跑，并发。需要整理的内容打包成副本，并发模型去干，
 * >  返回结果直接写入，下一轮的各模块无感更新。」
 *
 * ## 这条链的三段（各归各）
 * | 段 | 在哪 | 做什么 |
 * |---|---|---|
 * | **子智能体** | DSH 插件第二实例（`dsh-xinyun-scribe`，19389，preset `scribe`） | 读全表 → 对照材料 → **只出工具请求**（`propose_entry`／`propose_revision`），不写文件 |
 * | **校验＋落盘** | 本件 | 形状归产品：只认两类请求，逐条校验（cogdict 的 `planEntry`／`revise`），**非法整条拒并回原因**；合法才经 `lexicon-store.writeLexiconTable`（唯一落盘口）写一次 |
 * | **挂点** | `adapters/ui-api-wired.ts:startBackgroundPostTurn` | 与整理**同一 tick 并发**起跑，**不 await**；失败只留一行读数，不影响整理 |
 *
 * ## 纪律（逐条对应判据）
 * - **不 await 在整理链里**：{@link startScribeRound} 是**同步返回**的（内部起 Promise），
 *   调用方拿到 `{settled}` 就走 ⇒ 整理不等抄写（S-6）；
 * - **轮次上限 {@link SCRIBE_MAX_ROUNDS}＝3**：超限即停并记 `stopped:'上限'`（S-4）；
 * - **不编材料**：思维链本仓没有落盘（turn 档无 `thinking`／`reasoning` 键）⇒ `thinking:null` ＋ `thinkingGap`；
 *   摘要读不到 ⇒ `summary:null` ＋ `summaryGap`（S-7）；`at` 由本件给（子智能体不许吐时间）；
 * - **不造假**：`effect` 缺了不补（规格 §七 写 `effect?`，但条目准入要求「推得动或有风格」）⇒ 拒并回原因；
 * - **写路径唯一**：写只经 `lexicon-store`；写完回读，盘上内容必须与本件算出的整表**逐字一致**，
 *   否则 `externalWrite:true`（防"子智能体直写文件绕过校验"，S 节 R5）。
 */
import { type CognitionState } from '../core/cognition-store.js';
/** 抄写轮的默认端口（`cordis.patch.yml` 的第二实例 `dsh-xinyun-scribe`；产品侧现走产品内驱动，本端口未启用）。 */
/** 轮次上限（规格 v2 §七「建议 3，防打转」）。 */
export declare const SCRIBE_MAX_ROUNDS = 3;
/** 一轮里两次取读数的间隔（毫秒；只为给子智能体的那一轮留时间，不是超时）。 */
/** 材料里带多少行对话（副本快照，不读活的运行文件）。 */
export declare const SCRIBE_DIALOGUE_LIMIT = 24;
/** 材料里带多少条摘要（记忆库末尾几条）。 */
export declare const SCRIBE_SUMMARY_LIMIT = 5;
/** 摘要来源（整理链落的记忆库；产品读口同源）。 */
export declare const SCRIBE_SUMMARY_FILE = "app/runtime/memory.json";
/** 思维链缺席的原因（**不编**：本仓 turn 档没有 thinking／reasoning 字段）。 */
export declare const SCRIBE_THINKING_GAP = "\u672C\u4ED3\u65E0\u601D\u7EF4\u94FE\u843D\u76D8\uFF08turn \u6863\u65E0 thinking\uFF0Freasoning \u5B57\u6BB5\uFF09\u21D2 \u6750\u6599\u91CC thinking \u6052 null\uFF0C\u4E0D\u7F16";
/**
 * 插件回执（`GET /worker/job/<taskId>`）里本件关心的那几格。
 * `lines` 是子智能体的**原始逐行文本**——本件自己解析，不采信插件侧解析结论（形状归产品）。
 */
export interface ScribeDialogueLine {
    readonly who: 'user' | 'her';
    readonly text: string;
}
/** 交给子智能体的材料（**副本**：起跑那一刻打包，之后不与主线互相踩）。 */
export interface ScribeMaterials {
    readonly dialogue: readonly ScribeDialogueLine[];
    readonly summary: string | null;
    readonly summaryGap: string | null;
    readonly thinking: null;
    readonly thinkingGap: string;
    /** 字典全表（读全表再提案；字段是子智能体对照用的最小面，`at` 一律不给）。 */
    readonly table: readonly {
        readonly id: string;
        readonly kind: string;
        readonly forms: readonly string[];
        readonly read: string;
        readonly readings: number;
    }[];
    /** 表读不到 ⇒ 这一轮**不跑**（没有全表就没法"沿革还是新开"，不许瞎提案）。 */
    readonly tableGap: string | null;
    /** 这一拍整理的排期（纯数据，原样给子智能体当"这一段是哪个时段"的上下文）。 */
    readonly plan: Readonly<Record<string, unknown>> | null;
}
/** 材料打包的入参（**只读**：本件不改任何运行文件）。 */
export interface BuildScribeMaterialsInput {
    readonly chatLogFile?: string;
    readonly memoryFile?: string;
    readonly tableFile?: string;
    readonly seedFile?: string;
    readonly plan?: Readonly<Record<string, unknown>> | null;
    readonly dialogueLimit?: number;
    readonly summaryLimit?: number;
    /** 读文本（缺省 `node:fs`；离线 sim 可注入）。 */
    readonly readText?: (file: string) => string;
}
/**
 * 打包抄写材料（**副本**）：对话（聊天记录末 N 行）＋摘要（记忆库末几条）＋（有则）思维链。
 * 读不到的一律 `null` ＋ 原因，**不编**（S-7）。
 */
export declare function buildScribeMaterials(input?: BuildScribeMaterialsInput): ScribeMaterials;
/** 一个工具请求（子智能体出的那一行）。 */
export interface ScribeRequest {
    readonly tool: 'propose_entry' | 'propose_revision' | 'propose_correction' | 'propose_retire';
    readonly payload: Readonly<Record<string, unknown>>;
    readonly line: number;
}
/** 一行坏了的登记（整行拒，不猜）。 */
export interface ScribeLineError {
    readonly line: number;
    readonly reason: string;
    readonly raw: string;
}
export interface ScribeParseReading {
    readonly requests: readonly ScribeRequest[];
    readonly done: boolean;
    readonly errors: readonly ScribeLineError[];
}
/**
 * **严格解析**子智能体的逐行输出（与 `parseDispatchAnswer` 同一套"只认 JSON"的做法）：
 * 顶层**恰一个**键，取值只能是 `propose_entry`／`propose_revision`／`done`；
 * `done` 只许 `true`；提案里带时间键 ⇒ 整行判坏。坏行进 `errors`，**不猜、不部分采用**。
 */
export declare function parseScribeLines(text: string): ScribeParseReading;
/** 一条被拒的登记（整条拒；表**不动**）。 */
export interface ScribeRejection {
    readonly line: number;
    readonly tool: string;
    readonly reason: string;
}
/** 抄写一轮的读数（全部是事实：应用了哪几条、拒了哪几条、走了几轮、为什么停、写到哪儿）。 */
export interface ScribeRoundReading {
    readonly taskId: string;
    readonly startedAt: number;
    readonly rounds: number;
    readonly stopped: '完成' | '上限' | '失败' | '表坏';
    readonly applied: {
        readonly entries: readonly string[];
        readonly revisions: readonly string[];
        readonly corrections: readonly string[];
        readonly retired: readonly string[];
    };
    readonly rejected: readonly ScribeRejection[];
    readonly lineErrors: readonly ScribeLineError[];
    readonly write: {
        readonly file: string;
        readonly chars: number;
        readonly entries: number;
    } | null;
    /** 盘上内容与本件算出的整表不一致（有人绕过校验直写文件）⇒ `true`。 */
    readonly externalWrite: boolean;
    readonly reason: string | null;
    readonly material: {
        readonly dialogue: number;
        readonly summary: boolean;
        readonly thinking: boolean;
    };
}
/** 稳定 id：`scribe-<归一化首词形的 sha256 前 12 位>`（同一说法重复入表拿到同一个 id；不取随机数）。 */
export declare function scribeEntryIdOf(form: string): string;
/**
 * 校验并应用一批工具请求（**纯逻辑 ＋ 一次落盘**）：
 * 逐条：合法 ⇒ 改内存里的整表；非法 ⇒ 进 `rejected`（表不动、原因带行号）。
 * 一条合法都没有 ⇒ 不写盘。
 */
export declare function applyScribeRequests(state: CognitionState, requests: readonly ScribeRequest[], options: {
    readonly nowSeconds: number;
    readonly tableFile: string;
}): {
    readonly next: CognitionState;
    readonly applied: {
        readonly entries: readonly string[];
        readonly revisions: readonly string[];
        readonly corrections: readonly string[];
        readonly retired: readonly string[];
    };
    readonly rejected: readonly ScribeRejection[];
    readonly wrote: boolean;
    readonly written: {
        readonly chars: number;
        readonly entries: number;
    } | null;
};
/** 一条整表 id 清单（读数用；`findById` 的反向：给调用方核"这条在不在"）。 */
export declare function entryIn(state: CognitionState, id: string): boolean;
