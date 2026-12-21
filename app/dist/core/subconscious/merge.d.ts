/**
 * core/subconscious/merge.ts —— 局部合并优化器「最少点 × 最大覆盖」（纯函数·零模型·零魔数·不落盘）
 *
 * ## 口径出处（不新造）
 * - 本批派单（方案试验）原文：「优化目标＝用最少的点覆盖最多的细节」；「允许合并的条件（两条都要）：
 *   ① **时间连续**：两点绑定的细节在时间上**无中断**（中间没有 `interrupted`／情境变化）；
 *   ② **覆盖不损失**：合并后覆盖 ＝ 两点覆盖之和（合并后的触点集为并集，能勾回全部细节）」；
 *   「合并结果：一个抽象点，**身份＝触点集并集**；文本**机械生成**（不许用模型）」；
 *   「优化时机：每轮结束后做一次**局部合并**（能合就合），反复直到没有可合」。
 * - `team/memory-v2-structure.md` §四（情景＝共享情境标记＋无中断；**中断是布尔事实**，由调用方在入库时判定并
 *   **直接开新云** ⇒ 「有没有中断」在 `Store` 里的**可读证据就是场景归属**，见条件①第 4 条）；
 *   §五（记忆点：触点集／绑定／强度＝比例）与 `model.ts` 的层注释「**层内不跨层合并**」；
 *   §十二.2「合并文本＝原文拼接（按出现顺序），**不重写、不生成**」。
 *
 * ## 实现的两条条件（逐条可被外部仪器复算）
 *
 * **条件① 时间连续**（`timeContinuityOf`，只读 `Store`，不读时钟）：
 * 1. 两点的**绑定句**（`bindings` 里 `detailId` 那支，含 `{pointId}` 传递）在 `Store.details` 的
 *    **出现序**上取并集，升序；取**首句到末句**这一段为「区间」；
 * 2. 区间内**不许有中断**——判据取**情景归属**：必须存在**一朵云**（`Scene`）同时含区间内的
 *    **全部**细节（含中间那些两点都没绑的）。中断是布尔事实、入库时直接开新云（§四）⇒
 *    没有一朵云装得下整个区间 ⇔ 中间断过 ⇒ `interrupted`。库里**一朵云都没有** ⇒ `no-scene-evidence`
 *    （连「一次相处」都没有 ⇒ 没有时间连续的证据，保守不合）；
 * 3. 区间内细节的 `t` 必须**非递减**（`time-reversed`：出现序与时刻序打架 ⇒ 时间证据自相矛盾）；
 * 4. 区间内相邻两条细节的**情景标记**（它们所切意群的 `scopes`）必须相交（`scene-change`：情境变了）。
 *    若某条细节**没有**意群标记 ⇒ 记 `markEvidenceMissing`（读数），**不据此拒绝**——
 *    「标记缺证据」不是「情境变了」的正向证据；①的中断证据由第 2 条（云）承担。此为读取法，见「团队构造·可读 2」。
 * 5. **区间内两点没绑的细节不算中断**（派单原话是「中间没有 `interrupted`／情境变化」，枚举的是中断，
 *    不是「有没有别的句子」）⇒ 那些细节记进 `gaps` 读数（**不据此拒绝**），合并点的绑定仍是两点**并集**；
 *    合并文本里的 `N` 也仍是**合并点自己覆盖**的条数，不是区间长度。
 *    〔订正〕本条是本次实现时对 ① 的第二稿读法：第一稿要求「区间内不许有空隙」，在真数据（H15 五十轮：
 *    100 细节／19 个意群层点，覆盖稀疏）上使**所有点对**都判 `time-gap`、零合并 ⇒ 与派单判据句不符，故改按本稿。
 *
 * **条件② 覆盖不损失**（`coveragePreserved`，判据本体只有一句：**旧覆盖的每一条都还在新覆盖里**）：
 * - 「覆盖」＝一个点的触点集**能勾回哪些细节**（`CoverageOracle`；缺省＝`touchpointCoverage`，
 *   判据**逐字委托 T3** 的 `matchTouchpoints`：整条说法命中 ∪ ≥2 字公共字面片段，与建点/检索同一把尺，不另立判据）；
 * - 判据＝「并集 ⊇ 两者之和」，**允许多出**（多出记 `gained` 读数）。派单写的是「＝两点覆盖之和」，
 *   其判据句是「**能勾回全部细节**」⇒ 本件按「不许少」实现；「多出也算不许」这一更严读法**未采纳**，
 *   已列为待裁项（见「团队构造·可读 1」）。
 *
 * **两个口径分支（性能所致，必须说清）**：
 * - **缺省口径**（`touchpointCoverage`）对「触点集取并集」是**封闭**的：一条细节被合并点碰到 ⇔ 它被
 *   A 的某条触点碰到或 B 的某条触点碰到（触点并集 ＋ `matchTouchpoints` 对触点集单调）⇒
 *   合并点覆盖**恒等于** `covA ∪ covB`。故本件在该口径下**不重算**合并点的覆盖（恒等式，重算是纯浪费：
 *   真 store 100 细节 × 上百触点 × 逐对 = 秒级→分钟级）。
 * - **注入口径**（`options.coverageOf` 不是 `touchpointCoverage` 本身）⇒ **一律重算** `oracle(store, merged)`，
 *   不看并集。③ 号负控制正是走这条分支。
 * - 因此：**在缺省口径下 `coverage-lost` 不会触发**（这是构造事实，不是「无损失」结论——那要核验方判）；
 *   该判据的可失败性由 ③ 号负控制（判据本体直喂 ＋ 注入径）证明。
 *
 * ## 合并出来的点（形状全走 `model.ts` 的构造器，非法即抛）
 * - `id`＝`merge:<前一个 id>+<后一个 id>`（前／后按**覆盖细节的首个出现序**定；同首则按 id 码位序 ⇒ 可复现）；
 * - `text`＝**机械生成**：`连续 <N> 句：<片段>／<片段>`，`N`＝覆盖细节条数（并集去重后的条数），
 *   片段＝两个点各自文本**去掉自己那层 `连续 k 句：` 头**后的原文（不重写、不摘要、不调模型；嵌套合并因此保持扁平）；
 * - `touchpoints`＝两点**并集**（序＝先第一个点后第二个点；去重即「积累」口径，不做同义词扩展）；
 * - `bindings`＝两点并集（同 `detailId`／`pointId` 只留一条）；
 * - `level`＝两点的层（**跨层不合**，故必然相同）；
 * - `hitCount`／`seenCount`＝**两者之和**（合并点继承两段历史；`hitCount ≤ seenCount` 逐项相加后仍成立）；
 *   强度是派生比例，本件不算、不存；
 * - `lastLitAt`＝两者中**较大者**，双 `null` ⇒ `null`（不发明哨兵数）。
 *
 * ## 纪律
 * - **零模型**：不 import 任何 model／adapter／网络件；文本全部机械拼接。
 * - **零魔数**：本件**没有**阈值、权重、分数、相似度、容量上限、每轮合并次数上限。
 *   出现的数字只有 `0`／`1`（计数起点、比例端点）与**数组下标**。
 * - **纯函数**：输入 `Store` → 输出**新** `Store`；原 `Store`、原 `MemoryPoint` 对象一个字段都不动；
 *   不读时钟／环境／随机；同输入同输出（缓存只按**点 id／对 id** 键，键的内容由输入决定，不引入新语义）。
 * - **不静默**：每个候选对都给 `MergeVerdict`（`allowed` ＋ 逐条理由 ＋ 覆盖读数）；
 *   未入库的点、非法 store 一律抛 `[subconscious] …`，不兜底、不猜。
 *
 * ## 性能处置（如实记，不改判据）
 * 真 store 量级（H15 五十轮：100 细节／130 点／370 意群）下，逐对判若每对都跑 `assertStore` 与
 * 「100 细节 × 每点上百触点」的匹配，会到分钟级。故：**公开入口断言一次**，内层走不重复断言的
 * 同名口径（`boundDetailIdsRaw` 与 `prune.ts:boundDetailIds` 同一走法：递归收集 `detailId`、`{pointId}` 传递）；
 * 覆盖按**点 id** 缓存、判定按**对 id** 缓存、首个出现序按点 id 缓存。
 * 缓存前提（**口径须遵守**）：覆盖口径只能依赖 `store.details` 与点自身，**不得**依赖 `store.points`
 * 的组成——点合并只动 `points`、不动 `details`／`scenes`，故本件内缓存不会失真。
 *
 * ## 入向绑定同步（H133 订正）
 * 合并点换 id（`merge:<a>+<b>` 取代两个旧 id）时，指向旧 id 的**入向** `{pointId}` 绑定必须同步改写
 * （重绑到合并点＋同键去重）——修前无人改写，整句层／概念层留下悬空引用，下一轮触点继承必炸
 * （真盘 H132 五十轮第 4 轮即此崩溃）。判据复用 `layers.ts:assertLayerBindings`：重绑结果当场红；
 * 继承处（`layers.ts:inheritLayerTouchpoints`）对悬空的检出**原样保留**，本件不放宽、不跳过。
 * 见 `rebindPointReferences`。
 *
 * ## 已知缺口（如实申报，不在本件偷偷补）
 * 1. `model.ts` **没有**「删点」操作（与 `point.ts` 申报的「没有替换点」同一缺口）⇒ 本件用文件内
 *    `replacePoints()` 组合出**新且冻结**的 `Store`（原对象不动），返回前跑 `assertStore()` 自证形状。
 * 2. `Store` **没有**「中断」字段（`interrupted` 是入库时调用方给的布尔事实，只落成「开新云」）⇒
 *    条件①的中断证据只能取「云归属」＋「出现序缺口」，无法直接读那个布尔。
 * 3. 派单示例文本「连续 7 句：加班／累／八点…」里的碎片是**信号词**；本件取的是**整句原文片段**，
 *    因为按词抽取要另立「哪个词算信号」的判据（`point.ts` 的信号提取未导出，且本单写域不动它）⇒ **缺依据**，
 *    不实现、不臆造词表。见报告「未决」。
 */
import { type MemoryPoint, type Store } from './model.js';
/**
 * **覆盖口径**＝给定一个点，它**能勾回哪些细节**（返回细节 id，顺序＝`Store.details` 出现序）。
 * 缺省实现见 `touchpointCoverage`；核验方可用自己的口径注入（本件不自证「覆盖」该长什么样）。
 */
export type CoverageOracle = (store: Store, point: MemoryPoint) => readonly string[];
/**
 * 缺省覆盖口径：用**该点的触点集**去碰每一条细节的原文，碰到就算「勾得回」。
 * 判据**逐字复用** T3 的 `matchTouchpoints`（与建点 G1、检索同一把尺：整条说法命中 ∪ ≥ 2 字公共字面片段）；
 * 本件不新增匹配规则、不设分数、不做同义词扩展。
 *
 * 〔H153〕**取候选再判**：细节侧倒排表（`touch-index.ts`）给出「该点的触点**可能**碰到的细节位置」——
 * 那是精确覆盖集的**超集**（长度 ≥ `MIN_LITERAL_FRAGMENT_CHARS` 的公共片段必含一个公共 n-gram；
 * 短串走「整条被包含」那一支）；再由 `touch.ts` 的**原判据**（`textHitsTouchpoints`，同一份 `matchFragmentOf`）
 * 精确判定。候选位置按升序返回＝`Store.details` 出现序 ⇒ `covered` 的顺序与内容与改前逐字相同。
 */
export declare function touchpointCoverage(store: Store, point: MemoryPoint): readonly string[];
/** 不许合并的理由（**逐条可复算**；`allowed === true` ⇔ 本表为空）。 */
export declare const MERGE_REFUSALS: readonly ["level-mismatch", "no-bound-detail", "unknown-detail", "time-reversed", "no-scene-evidence", "interrupted", "scene-change", "coverage-lost"];
export type MergeRefusal = (typeof MERGE_REFUSALS)[number];
/** 条件①的读数（外部仪器可对每个候选对独立复算）。 */
export interface TimeContinuityReading {
    /** ①整条成立 ⇔ `reasons` 为空。 */
    readonly continuous: boolean;
    /** 两点绑定句的并集（按 `Store.details` 出现序）。 */
    readonly detailIds: readonly string[];
    /** 区间内**两点都没绑**的细节 id（读数；**不是拒绝理由**，见文件头条件①第 5 条）。 */
    readonly gaps: readonly string[];
    /** 同时含**区间内全部**细节的情景 id（空 ⇒ 中间断过／库里没有云）。 */
    readonly scenes: readonly string[];
    /** 是否有相邻细节**缺**情景标记证据（读数，**不据此拒绝**；见文件头条件①第 4 条）。 */
    readonly markEvidenceMissing: boolean;
    /** 拒绝理由（空＝通过）。 */
    readonly reasons: readonly MergeRefusal[];
}
/**
 * **条件①**：两点绑定的细节在时间上有没有中断。
 * 判据逐条见文件头「条件①」；本函数只读 `Store`，不读时钟、不看 `interrupted` 布尔。
 */
export declare function timeContinuityOf(store: Store, a: MemoryPoint, b: MemoryPoint): TimeContinuityReading;
/** 一次合并的三份覆盖读数（同一口径：前一点／后一点／合并后的点）。 */
export interface MergeCoverageSets {
    readonly a: readonly string[];
    readonly b: readonly string[];
    readonly merged: readonly string[];
}
/** 覆盖判据的读数。 */
export interface CoverageCheck {
    /** ⇔ `lost` 为空（**只判「少没少」**；多出的记 `gained`，不据此拒绝）。 */
    readonly ok: boolean;
    /** 旧覆盖里有、新覆盖里没有的细节（**负控制就看这一栏非空时 `ok === false`**）。 */
    readonly lost: readonly string[];
    /** 新覆盖比旧覆盖多出来的细节（读数；不是错误）。 */
    readonly gained: readonly string[];
}
/**
 * **条件②判据本体**：合并后覆盖是否**没少**。
 *
 * 输入是**显式覆盖集**（不做任何假设、不读 `Store`）⇒ 核验方可以拿任意三份集合直接复算，
 * 也可以喂一份「少了一条」的读数来证明这条判据**会真报错**（自测③a）。
 */
export declare function coveragePreserved(coverage: MergeCoverageSets): CoverageCheck;
/** 合并点文本的头：`连续 <N> 句：`（`N`＝覆盖细节条数；机械生成用，也可被外部仪器识别）。 */
export declare const MERGE_TEXT_HEADER_RE: RegExp;
/** 去掉一层合并头（嵌套合并保持扁平；只认本件自己生成的那一种形状）。 */
export declare function stripMergeHeader(text: string): string;
/** 机械生成合并点文本：`连续 <N> 句：<片段>／<片段>`（片段＝原文去头，按给定顺序拼接，不改写）。 */
export declare function mergedTextOf(detailCount: number, texts: readonly string[]): string;
/** 合并点的 id（**按给定顺序**；`merge:<前>+<后>`，确定性由调用方给的顺序决定）。 */
export declare function mergedPointIdOf(first: MemoryPoint, second: MemoryPoint): string;
/**
 * 造出「两点合并后」的那个点（**纯构造**，不判条件、不改输入）。
 * 逐字段口径见文件头「合并出来的点」；`level` 取 `first` 的层（跨层不合由判据拦，构造不掩）。
 */
export declare function buildMergedPoint(first: MemoryPoint, second: MemoryPoint, detailIds: readonly string[]): MemoryPoint;
/** 判一对点的完整读数（`allowed` ⇔ `reasons` 为空）。 */
export interface MergeVerdict {
    readonly allowed: boolean;
    /** 同层（`model.ts` §五「层内不跨层合并」）。 */
    readonly sameLevel: boolean;
    /** 条件①读数。 */
    readonly time: TimeContinuityReading;
    /** 条件②的三份覆盖读数。 */
    readonly coverage: MergeCoverageSets;
    /** 条件②判据读数。 */
    readonly coverageCheck: CoverageCheck;
    /** 不许合并的理由（**逐条**；空＝可以合）。 */
    readonly reasons: readonly MergeRefusal[];
    /** 合并后会得到的那个点（**即使不许合也给出**，供读数与抽查；不会写进任何 `Store`）。 */
    readonly merged: MemoryPoint;
}
/** 判据的可选项：覆盖口径（缺省 `touchpointCoverage`）。 */
export interface MergeOptions {
    readonly coverageOf?: CoverageOracle;
}
/**
 * 判一对点能不能合（两条条件都成立才 `allowed`）。
 * 输入点须**已在** `store.points` 里（否则抛：本件不猜未入库的点）。
 */
export declare function judgeMerge(store: Store, a: MemoryPoint, b: MemoryPoint, options?: MergeOptions): MergeVerdict;
/** 一次合并的记录（来源两点 → 合成点）。 */
export interface MergeStep {
    readonly fromIds: readonly string[];
    readonly intoId: string;
    /** 该次合并覆盖的细节（按出现序）。 */
    readonly detailIds: readonly string[];
    /** 该次合并的两条条件读数（外部仪器可逐条复算）。 */
    readonly verdict: MergeVerdict;
}
/** 局部合并的结果：**新 `Store`** ＋ 逐步记录（原 `Store` 不动）。 */
export interface MergeResult {
    readonly store: Store;
    readonly steps: readonly MergeStep[];
}
/** 一步重绑指令（`MergeStep` 的 `fromIds`／`intoId` 两格；`MergeStep` 结构相容，可直接喂）。 */
export interface PointRebindStep {
    readonly fromIds: readonly string[];
    readonly intoId: string;
}
/** 一次重绑的读数。 */
export interface PointRebindReading {
    readonly store: Store;
    /** 改写掉的 `{pointId}` 绑定条数（改前指向某步 `fromIds` 的）。 */
    readonly rewrittenBindingCount: number;
    /** 同键去重删掉的绑定条数。 */
    readonly dedupedBindingCount: number;
    /** 被改写了绑定的点 id（出现序；空 ⇒ 没动任何点，`store` 即入参同一引用）。 */
    readonly touchedPointIds: readonly string[];
}
/**
 * **入向绑定同步**：把全表每个点里指向各步 `fromIds` 的 `{pointId}` 绑定改写为该步 `intoId`，
 * 同键去重，按 step 顺序逐步应用；返回新 `Store`（没改写 ⇒ 入参同一引用）。
 * 结果必须过 `assertLayerBindings`：合并点换 id 的那一刻就红，不带悬空落盘、不拖到触点继承。
 */
export declare function rebindPointReferences(store: Store, steps: readonly PointRebindStep[]): PointRebindReading;
/** 一个候选对的读数（`aId`／`bId` 按出现序；`verdict` 含两条条件的全部读数）。 */
export interface PairVerdict {
    readonly aId: string;
    readonly bId: string;
    readonly verdict: MergeVerdict;
}
/**
 * **全部同层点对的判定读数**（共用一份缓存：每个点的覆盖只算一次）。
 * 只读、不合并；给外部仪器出「拒绝理由直方图／可合对数」用——逐个调 `judgeMerge` 会把覆盖重算 N 遍
 * （真 store 上百点 ⇒ 分钟级），故提供这一个批量口，判据与 `judgeMerge` 逐字相同。
 */
export declare function judgeAllPairs(store: Store, options?: MergeOptions): readonly PairVerdict[];
/**
 * **局部合并优化**：反复「能合就合」，直到没有可合（派单「反复直到没有可合」）。
 * 每一趟取**第一个**可合对（出现序），合并点落在两者中**较早**的位置（保持「出现顺序」），
 * 然后**整表重扫**（合并后新点的触点集变大，可合关系会变）⇒ 终止性由「每次合并点数 −1」保证。
 */
export declare function mergeOptimize(store: Store, options?: MergeOptions): MergeResult;
/** 一次合并（只做一对；不许合 ⇒ `null`；返回的 `Store` 是新对象，原对象不动）。 */
export declare function mergeOnePair(store: Store, a: MemoryPoint, b: MemoryPoint, options?: MergeOptions): {
    readonly store: Store;
    readonly step: MergeStep;
} | null;
/** 延迟合并的入参。 */
export interface DeferredMergeOptions {
    /** 与上一轮之间是否中断（布尔事实，调用方给）。`false` ⇒ 一步都不合。 */
    readonly interrupted: boolean;
    /** 活跃场次 id（不给 ⇒ 按 `activeSceneOf` 取「最后一条细节所在的云」）。 */
    readonly activeSceneId?: string;
    /** 覆盖口径（同 `MergeOptions`；不给 ＝ `touchpointCoverage`）。 */
    readonly coverageOf?: CoverageOracle;
}
/** 一个场次的合并读数（`active=true` 的那条就是活跃场次：它的点数前后必相等）。 */
export interface SceneMergeReading {
    readonly sceneId: string;
    readonly active: boolean;
    readonly pointCountBefore: number;
    readonly pointCountAfter: number;
    /** 落在本场次内的合并步数（`detailIds` 全在本云里的那些步）。 */
    readonly stepCount: number;
}
/** 一次延迟合并的结果：新 `Store` ＋ 逐步记录 ＋ 活跃场次的点数读数。 */
export interface DeferredMergeResult {
    readonly store: Store;
    readonly steps: readonly MergeStep[];
    /** 是否真的进了合并分支（`false` ⇔ `interrupted === false`）。 */
    readonly attempted: boolean;
    readonly activeSceneId: string | null;
    /** 活跃场次**内部**的点数（绑定细节全在活跃云里的点）——前后必相等。 */
    readonly activeScenePointCountBefore: number;
    readonly activeScenePointCountAfter: number;
    /** **碰到**活跃场次（绑定细节里有活跃云的细节）的点数——前后必相等（跨场次的点也不许动）。 */
    readonly activeSceneTouchingPointCountBefore: number;
    readonly activeSceneTouchingPointCountAfter: number;
    readonly scenes: readonly SceneMergeReading[];
}
/**
 * **当前活跃场次 id**（只读；口径见 `activeSceneIdRaw`）。给调用方／外部仪器对账用。
 */
export declare function activeSceneOf(store: Store): string | null;
/**
 * **延迟合并**：只在中断事件发生时，把**所有已中断场次**（含场内归拢）合一遍；活跃场次一点不合。
 * - `interrupted === false` ⇒ 直接返回原 `Store`（同一引用）、`steps = []`、`attempted = false`；
 * - `interrupted === true` ⇒ 候选点＝未绑定活跃场次细节的点，对候选子库跑**既有** `mergeOptimize`；
 * - 判据不复制：能不能合仍由 `judgeIn`（①时间连续 ②覆盖不损失）决定，本函数只圈候选点；
 * - 返回**新 `Store`**；原 `Store`／原点对象不动。
 */
export declare function mergeInterruptedScenes(store: Store, options: DeferredMergeOptions): DeferredMergeResult;
