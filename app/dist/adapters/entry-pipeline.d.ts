import type { PipelineDeps, PipelineResult, PipelineSnapshot } from '../core/pipeline.js';
import type { TurnInput } from '../core/turn.js';
import type { ClockSource } from '../ports/clock.js';
import type { TurnFeed } from './turn-feed.js';
import { type Emotion10Coeffs, type Emotion10Levels } from '../core/emotion10.js';
import { type ActData } from '../core/init/act-data.js';
import { type DriftResult, type DriftTable } from '../core/resting-drift.js';
import { type ModulationLoadReading } from '../core/numeric/modulation.js';
import { type RefreshEvent, type RefreshState, type SettleResult } from '../core/refresh.js';
import { type ProactiveDecision } from '../core/proactive.js';
import { type Snapshot } from '../core/snapshot.js';
/** 段输入键（逐字＝`PipelineSnapshot` 里 `TurnInput` 之外的专用字段）。
 *  `worldAnchor`（她的创生日）与 `modulationAmplitude`（一档＝多少）**仓内无来源** ⇒ 只由调用方显式给；
 *  缺 ⇒ 对应段记 missing／只产档不落值（本件不补默认值，S5 注意接进回合）。 */
export declare const PIPELINE_BLOCK_KEYS: readonly ["slide", "compile", "derived", "observation", "appraisal", "emotion", "coefficients", "memory", "retrieval", "recall", "diary", "ascension", "worldAnchor", "modulationAmplitude"];
export type PipelineBlockKey = (typeof PIPELINE_BLOCK_KEYS)[number];
/** `pipeline` 直通允许的键＝段专用块 ＋ `TurnInput` 里那几样可选入参 ＋ `percept`（世界形状由 `feed` 给，不直通）。
 *  **不是**新口径，只是搬运口：产品侧暂无来源的段输入由调用方经它显式给（缺即该段 missing）。
 *  〔R62〕加 `windowStat`：窗口判定 ⇒ 逐感情维的「窗口统计值」（§9.3 偏移量腿的输入）。这一格
 *  `core/pipeline.ts:499` 早就有、`segments/steps.ts` 也早就在消费者席上，但**产品侧一直没人供给**
 *  ⇒ 偏移量腿从未跑过（R54 报红的那一格）。本件只把搬运口打开，值由 `/turn` 装配侧算好交进来。
 *  〔R110·B-37／E-1〕加 `affectionSettle`：沉淀层给的感情六维落点偏移（`base → base + settle_d`）。
 *  同样只开搬运口：值由 `/turn` 装配侧用**本轮 `roundAt`**算好（`sediment-wire.ts:sedimentWireOf`），
 *  缺件（窗口／settle-map／端点）时那一格**不传**（s7 记「没给」，不按 0 顶）。 */
export declare const PIPELINE_INPUT_KEYS: readonly ["slide", "compile", "derived", "observation", "appraisal", "emotion", "coefficients", "memory", "retrieval", "recall", "diary", "ascension", "worldAnchor", "modulationAmplitude", "percept", "forgetting", "expression", "affection", "windowStat", "affectionSettle"];
export type PipelineInputKey = (typeof PIPELINE_INPUT_KEYS)[number];
/** 直通的段输入（给不出的键不出现 ⇒ 对应段记 missing）。 */
export type EntryPipelineExtra = {
    readonly [K in PipelineInputKey]?: PipelineSnapshot[K];
};
/** 入口侧的入参：`TurnInput` 的全部字段 ＋ 已有的喂养产物 ＋ 直通的段输入块 ＋
 *  `emotionClass`（**只给递参用**：S4 参数表按类给静息/区间）；它**不进断面**（见 `entrySnapshot`）。 */
export type EntryPipelineInput = TurnInput & {
    readonly feed?: TurnFeed;
    readonly emotionClass?: string;
} & EntryPipelineExtra;
/** 一次入口实跑的读数（快照一并回交，便于入口把"喂了什么"如实写进响应／记录）。 */
export interface EntryPipelineRun {
    readonly snapshot: PipelineSnapshot;
    readonly result: PipelineResult;
    /** 〔H254〕装初始化侧两份值时的读数（没给 `initProducts` ⇒ 空数组；给了 ⇒ 一行「覆盖了几维」）。 */
    readonly initGaps?: readonly string[];
    /**
     * 〔H258〕本轮**静息成长染色**的产出（没给 `restingDrift` 入参 ⇒ `undefined`：不做漂移，与改前逐字相同）。
     * 装配侧（`adapters/snapshot-entry.ts:runSnapshotTurn`）拿它写回断面 `character.restingDrift`。
     */
    readonly restingDrift?: DriftResult;
    /** 〔H258〕漂移侧的缺口／夹住登记（进本轮 `gaps`；不与 `initGaps` 混在一起）。 */
    readonly driftGaps?: readonly string[];
}
/**
 * 入口侧依赖。
 *
 * **H12·W（2026-10-27，越界申报见 `app/reports/h12-wire.md`）**：`Pick` 里加 `'subconscious'`——改前这一格被
 * **类型上排除**（`Pick<PipelineDeps,'clock'|'semantic'|'appraisal'>`），`/turn` 的组装字面量连写都写不进去，
 * 于是产品链上 `core/pipeline.ts` 的回合末写入（`wireTurnEnd`）**一次都不执行**（`h11` 诊断：20 轮 `/turn`
 * 全 200、库文件一个字没写）。本件只**穿透**这一格、不造值：产品默认值（落盘路径／情境标记／缺口申报）
 * 唯一份在 `core/subconscious/product-wire.ts`。
 *
 * **〔H93·cw〕同一先例第二次**：`Pick` 里再加 `'awareness'`——改前觉醒度注入**也是**类型上排除的，
 * 于是 `core/pipeline.ts:awarenessReadingOf` 恒走 `not-injected`、`core/reply.ts` 的六档静默闸在产品链上
 * **永远不触发**（「她睡着也不回」这条口径在 `/turn` 上一次都不生效）。本件**只穿透**、不造值：
 * 切点／边界／两保底时长／本轮测量值**全部由调用方给**（产品侧没有真实来源 ⇒ 不给 ⇒ 保持 `not-injected`，
 * 行为与改前逐字相同；缺项由 `core/numeric/awareness.ts` 抛并点名）。
 *
 * **〔H94·cw2〕同一先例第三次**：`Pick` 里再加 `'cognition'`——认知层（`CognitionState`）**无持久化**
 * （`core/cognition/index.ts:28`「状态由调用方持有」）⇒ 只能由调用方注入。本件**只穿透**、不造值：
 * 不给 ⇒ 本轮没有认知段（行为与改前逐字相同）；给了但形状／槽位不对 ⇒ `core/cognition/material.ts` 抛并点名。
 * 〔H253·单 3〕**第四例**：`Pick` 里再加 `'personaParams' | 'dynamicsParams'`——改前这两格同样被类型上排除，
 * 于是产品链上 `runPipeline` 的 s5 act 档人格调制与 s6 动力学**一次都拿不到个体参数**（`core/pipeline.ts`
 * 只认 `deps` 里那两格，缺 ⇒ 轴 skipped／s6 走 `applyDelta`）。本件**只穿透、不造值**：
 * 值的唯一来路＝初始化侧一次性产出（`core/init/runtime-params.ts:loadInitParams → compileProfile → runtimeParamsOf`）；
 * 不给 ⇒ 与改前逐字相同（轴 skipped／s6 走 `applyDelta`）。
 *
 * **〔R02〕第五例**：`Pick` 里再加 `'actDelta' | 'actData' | 'actFeel' | 'expectations'`——改前这四格同样被类型上排除， * 于是产品链（`/turn` → `runSnapshotTurn` → 本件 → `runPipeline`）上 s5 **永远走不到 act 档**：`deps.actDelta` 写不进去
 * ⇒ `core/pipeline.ts:1048` 的 `if (deps.actDelta === true)` 恒假 ⇒ 判行／矩阵／感受（极性）／增益／期待五段
 * 在产品路径上一次都不执行（那五件只在 `scripts/h237-*`／`h251-*` 的仪器里跑）。口径出处＝`team/spec-emotion-chain-v2.md` §1
 * 「句子先判成行为、行为直接查矩阵得推动量……评价六维在主链上标为过时」。本件**只穿透、不造值**：
 * - `actDelta`：由调用方（`adapters/ui-api.ts` 的 `/turn` 装配）显式开；
 * - `actData`：数据件装载口＝本件的 `actDataOf()`（懒加载一次；与 `readVadLoads`／`loadRestingDriftTable` 同一先例）；
 * - `actFeel`：状态来自断面（`runSnapshotTurn` 从 `character.emotion`／`character.affection` 组）；
 * - `expectations`：仍**无产品供给**（事件层的期待表不落断面）⇒ 给了才有那一段，与改前逐字相同。
 *
 * 〔DECISIONS #81〕`'selfAct' | 'selfActData'` 两格已从 `Pick` 移除：工作块摘出，自我行为推动量那一路不存在了。
 *
 * **〔R67〕第七例**：`Pick` 里再加 `'cognitionLayer'`——改前这一格同样被类型上排除，于是
 * `core/cognition-store.ts` 那套「表述 → 读法」的语言经验表**产品路径 0 消费者**
 * （`core/pipeline.ts:1147` 的 `deps.cognitionLayer === undefined ? undefined : …` 恒真 ⇒ 认知层不查）。
 * 本件仍**只穿透、不造值**：状态由装配侧（`adapters/lexicon-store.ts:loadLexiconLayer`）读盘给出，
 * 空表 ⇒ 空层（lookup 全 miss、读数一格不多），坏条目 ⇒ 装载期抛并点名。
 */
export interface EntryPipelineDeps extends Pick<PipelineDeps, 'clock' | 'appraisal' | 'subconscious' | 'awareness' | 'cognition' | 'cognitionLayer' | 'personaParams' | 'dynamicsParams' | 'appraisalDelta' | 'actDelta' | 'actData' | 'actFeel' | 'expectations' | 'impulseTable' | 'impulseAxes' | 'salienceReading'> {
    /**
     * 〔H254〕**初始化侧产出的两份不变值**（`core/init/runtime-params.ts:runtimeParamsOf` 的 `resting`／`affectionBase`，
     * 逐维含**人格端点表**（逐格独立系数 a）修正）。给了 ⇒ 本件把它们装进快照的
     * `emotion.resting`（段 6 的静息水平）与 `affection.resting`（段 7 的感情基线）；
     * 不给 ⇒ 与改前逐字相同（静息仍由 `adapters/preset-feed.ts` 的 `restingOf` 那条腿给、感情基数仍由断面给）。
     *
     * 为什么走 `deps` 而不是本件自己读文件：装载在初始化／装配侧（`core/init`），`main` 与本件都不读盘
     * （与 H253·单 3 的 `personaParams`／`dynamicsParams` 同一先例）；P1–P7 的极性现无断面字段，
     * 只有初始化侧那份档案知道，所以这两份值只能由装配侧一次算好交进来。
     */
    readonly initProducts?: EntryInitProducts;
    /**
     * 〔H258〕**静息成长染色的本轮输入**：染色表（装配侧一次性装载）＋ 感情**当前值**（断面 `character.affection` 六维，
     * 每轮会变 ⇒ 不能塞进 `initProducts`）。给了 ⇒ 入口在本轮快照上算一次 `driftOf(...)`，把**本轮静息**
     * （＝初值 ＋ 当前漂移）写进 `snapshot.emotion.resting`；不给 ⇒ 与改前逐字相同（静息原样）。
     *
     * ⚠️ **谁是「初值」**：`initProducts.resting`（有）否则 `snapshot.emotion.resting`（`adapters/preset-feed.ts`
     * 那条腿，也就是初始化侧 `restingOf` 的产出）。**永远不是上一轮染过的 `rest`** ⇒ 不会无界累积。
     */
    readonly restingDrift?: EntryRestingDriftInputs;
}
/**
 * **〔R02〕`act` 档数据件的装载口（入口侧，懒加载一次）**：`core/init/act-data.ts:loadActData(root)` 读
 * `app/data/act-judge-model.json`／`act-weights.json`／`act-persona.json`／`act-relation.json`／`parameters.json`
 * ＋〔H263〕`act-readings.json`，装载时跑形状校验（缺键／越界／`zero` 不等于基线 ⇒ 抛，不补默认值）。
 *
 * 为什么在这里：`core/pipeline.ts` 的纪律是「main 侧不读文件、只吃对象」，装载属**装配侧**
 * （与 `readVadLoads`／`loadRestingDriftTable`／`refresh-config` 同一先例）。`root` 缺省 `'.'`＝工作区根
 * （数据件按 `<root>/app/data/**` 解析，见 `core/init/act-data.ts:137-139`）——产品 `/turn` 的 cwd 即工作区根。
 *
 * @param root 工作区根（自测／换盘时显式给；不给＝cwd）
 */
export declare function actDataOf(root?: string): ActData;
/** 十维拉动系数的来源（已批标量；与 `preset-feed` 的 `emotion.gain` 同一条）。 */
export declare const EMOTION_PUSH_COEFF_ID = "inertia.push_gain_k";
/** 舒缓动力学占位的口径出处：`parameters.json:emo_relief` 的 source 字段（**不是渲染真值**）。 */
export declare const RELIEF_SEED_FILE = "app/data/s4-defaults.json";
/**
 * 舒缓 `emo_relief` 的**动力学占位**＝`s4-defaults.json` 里既有九维情绪格的中位数
 * （口径出处见上：`parameters.json:emo_relief` 的 source 字段）。
 * ⚠️ 只给 `applyDelta` 当"当前值"，**不当渲染真值**（渲染侧按断面真值过滤，见文件头）。
 * @param file 数据件路径（自测可换；缺省＝仓内真件）
 */
export declare function reliefSeedOf(file?: string): {
    readonly value: number;
    readonly cells: number;
} | null;
/**
 * 断面 → `emotion9`（`core/pipeline.ts:452` 的入参）。**给不齐就不给**：
 * 九个持续维里缺一维、或系数缺失 ⇒ 返回 `{ emotion9: undefined, gaps }`，
 * 由 s6 记 missing 并点名（不按 0 顶、不拿静息值顶当前值）。
 *
 * 〔R22〕`emo_relief` 例外：它**不在九个持续维的必给清单里**（`rest` 过滤掉了它），
 * 断面没有它就**整格不给**（改前给中位数当"初值"）⇒ `levels` 里没有这个键 ⇒ 渲染器不渲染、记 skipped。
 */
export declare function emotion9OfSnapshot(snapshot: PipelineSnapshot): {
    readonly emotion9?: {
        readonly state: {
            readonly levels: Emotion10Levels;
            readonly instantSurprise: number | null;
        };
        readonly coeffs: Emotion10Coeffs;
    };
    readonly gaps: readonly string[];
};
/** 〔H258〕静息成长染色的本轮输入（表 ＋ 感情当前值 ＋ 可选的**初值明确值**）。 */
export interface EntryRestingDriftInputs {
    /** 染色表（`app/data/resting-drift.json` 的形状；装配侧经 `loadRestingDriftTable` 一次读好）。 */
    readonly table: DriftTable;
    /** 感情当前值六维（断面 `character.affection`；缺维由 `driftOf` 逐条点名，不按 0 顶）。 */
    readonly affectionCurrent: Readonly<Record<string, number>>;
    /**
     * **静息初值**（显式给；装配侧知道的那一份＝初始化侧产出）。
     * 给了就**只认它**——这是「以初值为底」的**结构性**保证：上一轮染过的 `rest` 不该出现在这里，
     * 也不该从 `snapshot.emotion.resting` 里被误当底（那一格在本轮装配里由 `preset-feed` 从 `restingOf` 重填）。
     */
    readonly initRest?: Readonly<Record<string, number>>;
    /** 感情**基础值**（显式给；同上的结构性口径）。 */
    readonly affectionBase?: Readonly<Record<string, number>>;
}
/** 〔H254〕初始化侧交给入口的两份值（逐维有限数；空／非数一律抛，不猜）。 */
export interface EntryInitProducts {
    /** 该角色的静息值（含人格端点修正）。 */
    readonly resting: Readonly<Record<string, number>>;
    /** 该角色的感情基础值（含人格端点修正；无基座的维不出现）。 */
    readonly affectionBase: Readonly<Record<string, number>>;
}
/** 把已知键的段输入挑出来（不认识的键 ⇒ 真抛，不静默丢）。 */
export declare function readPipelineBlocks(raw: unknown): EntryPipelineExtra;
/** 派生段的**唯一** VAD 数值来源：调用方显式给的 `vad.loads/resting` 不被覆盖，缺的从单一事实源
 *  `app/data/vad-loads.json` 读（`readVadLoads`，缺文件/字段即抛）。**本件不写死任何数值。** */
export declare function fillVadInputs(derived: PipelineSnapshot['derived']): PipelineSnapshot['derived'];
/**
 * 入口入参 → 快照：`feed` 里的**世界形状**／窗口补进快照（显式给的不被覆盖）；
 *  `world`（旧「调用方传世界」的那一份）**不再由 `feed` 产出**（W5：形状只有一个来源＝初始化确认写下的 `world` 块）；
 *  派生段的 VAD 负载／基线由本件按 `fillVadInputs` 补齐（派生段在时才读文件）。
 */
export declare function entrySnapshot(input: EntryPipelineInput): PipelineSnapshot;
/** 〔H254〕把初始化侧的**两份值**装进快照（`emotion.resting`／`affection.resting`）。不给 ⇒ 快照原样（与改前逐字相同）。
 *  给了就必须是「逐维有限数」的记录：空表／非数 ⇒ 抛错点名（不猜、不拿旧值顶）。
 *  ⚠️ 只覆盖 `resting` 位、不动 `current`：静息是人格参数（不变），当前值是状态（会变），两份值语义不同。 */
export declare function withInitProducts(snapshot: PipelineSnapshot, initProducts: EntryInitProducts | undefined): {
    readonly snapshot: PipelineSnapshot;
    readonly gaps: readonly string[];
};
/**
 * 〔H258〕**把本轮静息染上成长**（装配侧的唯一一处调用 `driftOf`）。
 *
 * 口径（三句）：
 * 1. **初值** ＝ `initProducts.resting`（有）否则 `snapshot.emotion.resting`；**永远不是上一轮的 `rest`**（不无界累积）；
 * 2. **感情基础值** ＝ `initProducts.affectionBase`（有）否则 `snapshot.affection.resting`（入口按断面
 *    `character.affectionBase` 给的那份）；两者都没有 ⇒ **不漂移**并把原因写进 `gaps`（不按 0 顶）；
 * 3. 产出的 `rest` 只覆盖**算得出来**的维，算不出来的维保留初值并在 `gaps` 点名（`driftOf` 的 `gaps`）。
 *
 * 不给 `drift` 入参 ⇒ 快照原样（与改前逐字相同）。空表／非数一律由纯函数抛（本件不兜底）。
 */
export declare function withRestingDrift(snapshot: PipelineSnapshot, initProducts: EntryInitProducts | undefined, drift: EntryRestingDriftInputs | undefined): {
    readonly snapshot: PipelineSnapshot;
    readonly result?: DriftResult;
    readonly gaps: readonly string[];
};
/** 入口唯一实跑点：组装快照 → （H254：装初始化侧两份值）→ （H258：静息成长染色）→ 跑 1→16 → 回交快照与读数（读数两态：有产／缺依据＋缺哪项）。 */
export declare function runEntryPipeline(deps: EntryPipelineDeps, input: EntryPipelineInput): Promise<EntryPipelineRun>;
/** 段读数摘要（入口回给调用方；`missing` 原样带出，供 U6 决定缺即拒／缺即见）。 */
export declare function summarizePipeline(result: PipelineResult): readonly {
    readonly segment: string;
    readonly status: 'produced' | 'missing';
    readonly missing: readonly string[];
}[];
/**
 * 〔R113〕**调制生效面的读数**（`s5.tuning` 是本轮唯一的调制段；`pipeline.ts:1843` 装配、`modulationLoadOf` 读数）。
 * 改前这一段**只在 `result.readings` 的内存里**：`/turn` 回执只给段名／缺项，`turn-assembly.ts:turnContextOf` 也不搬它
 * ⇒ 幅度缺了没人看见（`modulationAmplitude` 全仓无来源）。这里把它并进回执，缺振幅时读数出现「调制未载（缺振幅）」。
 * 段没产（s5 missing）／段里没有 `tuning` 键 ⇒ `null`（不摆空对象、不冒充「已载」）。
 */
export declare function modulationReadingOf(result: PipelineResult): ModulationLoadReading | null;
/** 一份可直接回交／打印的段读数（有产几段、缺哪几段、每段缺什么）。 */
export declare function pipelineReading(result: PipelineResult): {
    readonly produced: number;
    readonly total: number;
    readonly missing: readonly string[];
    readonly segments: ReturnType<typeof summarizePipeline>;
    /** 〔R113〕调制（环境染色）的生效面读数：`loaded:false` ⇒ `reading='调制未载（缺振幅）'`（产品回执见 `POST /turn`）。 */
    readonly modulation: ModulationLoadReading | null;
};
/** 读回上次的结算状态（缺键／形状不对 ⇒ `undefined`：视为首次，不猜值）。 */
export declare function readSettleState(snapshot: Snapshot): RefreshState | undefined;
/** 把结算状态写进断面（**同一份断面**，落盘仍走既有 `writeSnapshot`；不新增写入口）。 */
export declare function withSettleState(snapshot: Snapshot, state: RefreshState): Snapshot;
/** 一条待交付项（甲案：一条一条给，时间戳原样）。**两入口同形**：`/turn` 响应的 `pendingEvents` 与 CLI 打印
 *  都只用本 `deliverPending` 产出 ⇒ 字段恒为 `{at, text, memoryId}`、恒按 `at` 升序。 */
export interface DeliveryItem {
    readonly at: number;
    readonly text: string;
    readonly memoryId: string | null;
}
/** 队列里的一条：`core/refresh.ts` 的 `RefreshEvent` **没有** `memoryId`（该件不在本单写域）⇒ 开口那一路在适配层补带。 */
export interface QueuedEvent extends RefreshEvent {
    readonly memoryId?: string;
}
/** 一条事件对应的 `memoryId`：先取队列自带那份，再从 `detail` 反解，都没有 ⇒ `null`。 */
export declare function memoryIdOf(event: QueuedEvent): string | null;
/** 甲案交付清单：**按真实时间戳升序**；不丢弃、不合并、不改时间（同刻多条按入队序稳定排列）。 */
export declare function deliverPending(pending: readonly QueuedEvent[]): readonly DeliveryItem[];
/** 把「真开口」那一刻生成的话按**真实时刻**排进队列（追加；既有条目不重写时间戳）。 */
export declare function queueOpenings(pending: readonly QueuedEvent[], lines: readonly {
    readonly at: number;
    readonly text: string;
    readonly memoryId?: string;
}[]): readonly QueuedEvent[];
/** 交付后清空队列（`lastRefreshAt` 由 `settle` 推进／跳过面不推进，本件不碰）。 */
export declare function clearedState(state: RefreshState): RefreshState;
/**
 * 入口结算依赖：钟 ＋两个可换路径（只给自跑／测试用）。
 *
 * 〔H39·FA·A③〕**读钟只一次**：调用方若已经为本回合读过钟（`/heartbeat` 的 `readHeartbeatReading`、CLI 的
 * `now`），就把那个时刻经 `at` 交进来 ⇒ 本函数**不再读钟**（一个回合里的业务时间戳同源）；
 * 没给 `at` 时（CLI／`deliverAtEntry` 这些只在这里读钟的调用方）才读一次。
 */
export interface EntrySettleDeps {
    readonly clock: ClockSource;
    /** 本回合的时钟读数（epoch 秒）。给了就不读钟；不给＝本函数读一次。 */
    readonly at?: number;
    readonly snapshotFile?: string;
    readonly refreshConfigFile?: string;
}
/** 一次入口结算的全部证据：结算前后、判断结果、开口闸、待交付队列。 */
export interface EntrySettleRun {
    readonly before: Snapshot;
    readonly state: RefreshState;
    readonly settled: SettleResult;
    readonly decision: ProactiveDecision;
    readonly threshold: number | null;
    readonly open: boolean;
    readonly pending: readonly RefreshEvent[];
    readonly reason: string;
}
/** **回合开始前**：① `settle(断面, now)` ② `shouldInitiate(...)`（**不调模型**）。 */
export declare function settleAtEntry(deps: EntrySettleDeps): EntrySettleRun;
