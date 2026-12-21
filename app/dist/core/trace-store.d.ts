/**
 * core/trace-store.ts —— **回合缓存落盘**：一轮一个文件 `app/runtime/turns/<turn>.json`（轮末整份），**留 50 轮**（超出删最旧）。
 *
 * 〔H35·F3〕**本件不再自己写轮档**：注入 `TurnLanding`（装配点给，产品里＝`core/main.ts` 的 `MainIo`）后
 * ① 先把这一轮的数据追加进**自己的缓存片区** `<cacheRoot>/trace-turn.json`，② 再交 main 的 `writeTurn` 原子落盘
 * （`.tmp`→`rename`→回读校验在 main 那边发生）。回执 `landed:'main'` 即「本件零写盘」。
 * 未装端口 ⇒ 走旧写口，回执 `landed:'trace-store'`（**如实标出**，不假装已收口；读数见 `turnLandingReadout()`）。
 * 端口注入与调用方目录不一致 ⇒ **抛**（`TurnLandingError`），不将错就错地写岔目录。
 * 本件**没有**时钟：片区条目的 `at`／`created` 全取端口给的 `now()`，本件不取 `Date.now()`、不设单位。
 *
 * 同源：只写 `TurnContext.toJSON()` 那一份对象，不另算一份；本件不派生数值、不判冲击。
 * **轮号来源唯一**（硬口径 1）：`turns/` 目录里**最大文件序号 ＋ 1**（没有文件 ⇒ 1）；**不读**断面 `turn`、`at` 或调用方传参。
 * **禁覆写历史**（硬口径 2）：目标文件已存在 ⇒ 抛错（写前显式 `existsSync` 检查），旧轮一字不动。
 * **原子 id 归一**（硬口径 3）：写入时按**指派轮号**写成 `<轮号>#<轮内序号>`（从 0 起），磁盘上 `turn` 与 id 同源。
 * 另有**出生基线** `0000.json`（turn=0，初始化那一轮；`writeBirthBaseline`，见下）——同一目录、同一保留口径。
 * 只删本件认得的 `<整数>.json`，目录里其它文件不动（不替别人收拾）。
 * **写入校验（B3）**：落盘前按 `app/data/turn-cache-schema.json` 逐字段核（`validateTurnCache`）——缺字段／`null` 无码／码为 `missing` ⇒ 抛，盘上不留半份文件。
 */
/** 本件写的片区名（`<cacheRoot>/trace-turn.json`）；一个模块只写自己片区。 */
export declare const TRACE_TURN_PARTITION = "trace-turn";
/** 端口错（缺 `now`／`turnsDir` 对不上）；与「缺注入」分开报，便于判据分流。 */
export declare class TurnLandingError extends Error {
    constructor(message: string);
}
/**
 * **落盘端口**（装配注入）：`core/main.ts` 的 `MainIo` 结构上满足本体（见 `landingFromMainIo`）。
 * - `cacheRoot`：本件写自己片区用的根（**注入值**，本件不自定位）；
 * - `turnsDir`：main 实际写轮档的目录（给了就与调用方传的 `dir` 对账，不一致 ⇒ 抛）；
 * - `now`：本件的钟（条目 `at`／`created` 取它，单位由装配方统一）；
 * - `seq`：可选，**当前正在处理的信号号**（`core/main.ts` 的 `MainIo.seqOf`）；不在信号期 ⇒ 回 `null`。
 *   〔H39·FB·B2〕它只用来填缓存条目的 `trace.seq`（那一栏**只装信号号**，不装轮号）。
 * - `writeTurn`：把轮档交给 main（产品＝`MainIo.writeTurn`）；
 * - `drain`：可选，`MainIo.drain`（给了就当场排空，写不成当场抛）。
 */
export interface TurnLanding {
    readonly cacheRoot: string;
    readonly turnsDir?: string;
    readonly now: () => number;
    /** 〔H39·FB·B2〕当前信号号（不在信号期 ⇒ `null`）。缺这一格 ⇒ 本件按「无信号期」记 `0`。 */
    readonly seq?: () => number | null;
    readonly writeTurn: (turn: number | string, value: unknown) => void;
    readonly drain?: () => unknown;
}
/** 装配点一行接上：`installTurnLanding(landingFromMainIo(main.io, () => clock.now().epochSeconds))`。 */
export declare function landingFromMainIo(io: {
    readonly paths: () => {
        readonly cacheRoot: string;
        readonly turnsDir: string;
    };
    readonly writeTurn: (turn: number | string, value: unknown) => void;
    /** 〔H39·FB·B2〕有这一格 ⇒ 轮档条目的 `trace.seq` 记真信号号（`MainIo` 已有；不给 ⇒ 记 `0`＝无信号期）。 */
    readonly seqOf?: () => number | null;
    readonly drain?: () => unknown;
}, now: () => number): TurnLanding;
/**
 * **缺注入时怎么办**（〔F3〕团队构造；两档都由装配点选，本件不自作主张）：
 * - `'compat'`（本件缺省，留给**没有 main 的进程**——例：`cli/init-first.ts` 的出生基线 `writeBirthBaseline`）：
 *   没装端口 ⇒ 走旧写口，回执 `landed:'trace-store'`。
 * - `'strict'`：没装端口 ⇒ **抛 `TurnLandingError` 并点名 `TurnLanding`**。
 *   **产品装配已选这一档**：`adapters/ui-api-wired.ts:createSignalBridge`（`/turn` 与三条生命周期路由的唯一装配点）
 *   在 `createWiredMain` 之后一行 `installTurnLanding(landingFromMainIo(main.io, …), 'strict')` ⇒ 产品路径上
 *   「本件零写盘、轮档由 main 写」是硬约束，不是口头约定。
 * 两档都**不回退默认路径、不读配置文件**：`strict` 下缺注入就是红。
 */
export type TurnLandingPolicy = 'compat' | 'strict';
/** 安装落盘端口（`null` ⇒ 摘掉）；`policy` 缺省保留当前档。 */
export declare function installTurnLanding(landing: TurnLanding | null, policy?: TurnLandingPolicy): void;
/** 当前端口（没装 ⇒ `null`）。 */
export declare function turnLanding(): TurnLanding | null;
/** 端口读数：装没装、当前档、各自落了几轮。 */
export declare function turnLandingReadout(): {
    readonly installed: boolean;
    readonly policy: TurnLandingPolicy;
    readonly landedByMain: number;
    readonly landedByLegacy: number;
};
/** 落盘归属（回执用）：`main`＝已交 main（本件零写盘）；`trace-store`＝仍旧写口。 */
export type TurnLandedBy = 'main' | 'trace-store';
/** 轮档落盘回执（`landed` 是**新增**读数，既有调用方只取 `path`／`chars` 不受影响）。 */
export interface TurnWriteReceipt {
    readonly path: string;
    readonly chars: number;
    readonly nullCodes: readonly NullCodeEntry[];
    readonly landed: TurnLandedBy;
    /** 端口写的片区文件路径（旧写口 ⇒ `null`）。 */
    readonly staging: string | null;
}
export declare const TURN_RETENTION = 50;
export declare const TURN_CACHE_SCHEMA = "app/data/turn-cache-schema.json";
export declare const NULL_CODE_LIST: readonly ["not_loaded", "not_applicable", "not_yet"];
export interface NullCodeEntry {
    readonly path: string;
    readonly code: string;
    readonly why?: string;
}
type Dict = Record<string, unknown>;
/** 字段字典（单一事实源；只读、只解析一次）。 */
export declare function loadTurnCacheSchema(path?: string): Dict;
/** 校验本体：`stages[*].fields[*]`（数组段元素字段在段 `fields`、元素属性在 `elements`；map 段按 `keySets×elements`）＋ `scalarKeys[*]`；有问题即抛。 */
export declare function validateTurnCache(json: Dict, schemaPath?: string): {
    readonly nullCodes: readonly NullCodeEntry[];
};
/** 一轮一个文件：`<turn>.json`（编号必须是整数，非整数不猜文件名）。 */
export declare function turnFilePath(dir: string, turn: number): string;
/**
 * **出生基线**（turn=0，初始化那一轮）的文件名：所有者口径写作 `0000.json`（四位补零，便于人读）。
 * `listTurnFiles` 的 `^\d+\.json$` 认得它（`Number('0000')===0`）⇒ 读侧按「第 0 轮、最旧」看到，不会漏读。
 */
export declare const BIRTH_TURN_FILE = "0000.json";
export declare function birthTurnPath(dir: string): string;
/**
 * 写出生基线：`baseline.turn` 必须是 0（别把普通回合写进基线文件）；目录缺则建。
 * **不裁剪**：初始化不产生新回合，保留 50 轮仍只在 `writeTurnContext` 里执行（同一口径，不两处各算）。
 */
export declare function writeBirthBaseline(dir: string, baseline: {
    readonly turn: number;
}, landing?: TurnLanding): {
    readonly path: string;
    readonly chars: number;
    readonly landed: TurnLandedBy;
    readonly staging: string | null;
};
/** 轮末整份落盘：`json` 为 `TurnContext.toJSON()` 的返回（对象）。**文件名与 `turn` 格由本件指派**，不取断面里的值。
 *  **落盘前逐字段核**（`validateTurnCache`）：缺字段／`null` 无码／码为 `missing` ⇒ **抛，不写文件**。 */
export declare function writeTurnFile(dir: string, json: unknown, landing?: TurnLanding): TurnWriteReceipt;
/** `turns/` 里现有文件的**最大序号**（没有文件 ⇒ 0；`0000.json` 基线＝0）。 */
export declare function maxTurnNumber(dir: string): number;
/** 下一轮号＝最大序号 ＋ 1（空目录 ⇒ 1）。**全仓唯一**的轮号算法，别的件不许另算。 */
export declare function nextTurnNumber(dir: string): number;
/** 现有轮文件，**按 turn 升序**（最旧在前）；缺目录 ⇒ 空。 */
export declare function listTurnFiles(dir: string): readonly {
    readonly turn: number;
    readonly path: string;
}[];
/** 留 `keep` 轮：超出即删**最旧**（turn 最小者），返回被删路径。 */
export declare function pruneTurns(dir: string, keep?: number): readonly string[];
/** 记一轮：整份落盘 → 按保留数删最旧（同一份对象，不另算）。注入落盘端口时由 main 写（本件零写盘）。 */
export declare function writeTurnContext(dir: string, ctx: {
    toJSON(): unknown;
}, landing?: TurnLanding): TurnWriteReceipt & {
    readonly pruned: readonly string[];
};
export {};
