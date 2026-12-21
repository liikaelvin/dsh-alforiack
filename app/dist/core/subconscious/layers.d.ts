/**
 * core/subconscious/layers.ts —— 分层：**整句层**与**概念层**（纯函数·零模型·零魔数·不落盘）
 *
 * ## 口径出处（不新造；本件是 H5-L 的落点）
 * - `team/memory-v2-structure.md` **§五「记忆点（钩子）」·分层独立维护**：
 *   - 「三层各自独立：**意群层**／**整句层**（常一起出现的意群组成一句的点）／**概念层**（跨情景反复出现的认定）」；
 *   - 「**每层内部自己自回归**：层内合并与淘汰只看本层的共现与命中，**不跨层合并**」；
 *   - 「**每层只向下一层负责**：概念层只绑整句层；整句层只绑意群层；意群层只绑原文里的意群。**任何一层都不跨级抓东西**」；
 *   - 「层与层之间只是**支撑**……**下层少了，上层只是少一个支撑，不会垮**」。
 * - **§十二-1「升级判据＝共现占优」**（比较，不设阈值）：
 *   `A 被点亮时 B 也被点亮 的比例 ＞ B 的总体点亮比例` ⇒ 二者视为同一个东西 ⇒ **在上一层长出一个点**（下层点保留，不吞）。
 * - **§十二-2「合并文本＝原文拼接**（按出现顺序），**不重写、不生成**」。
 * - **§六「注意力逐层、按需分配」**：`第一层：概念层——在若干整句点之间分配／要下钻 ⇒ 进整句层——在它的意群之间分配`；
 *   「**未被触发的层不分配**：概念层没被碰到，就不给它注意力；只有被点亮的那一层才开窗口（懒分配）」；
 *   「总注意力＝**1**（无量纲）；每个被点亮者占的份额＝**其强度占比**」。
 * - 数据结构与构造器全部来自 S1 `./model.ts`；强度口径 `pointStrength` 来自 T2 `./point.ts`；
 *   情景归属（点 → 它绑的句在哪几朵云里）**复用** `./prune.ts` 的 `scenesOfPoint`（同一把尺，不复制算法）。
 *
 * ## 纪律（逐条对应本批硬纪律）
 * - **零模型**：不 import 任何 model／adapter／网络／文件系统件；本件不调模型。
 * - **零魔数**：本件**没有**阈值、权重、容量常数、相似度分数。出现的数只有三类：
 *   ① `0`／`1`＝比例端点与计数起点（「一个都没有」「总共 1」）；
 *   ② 计数与比例（`litCount`／`observationCount`／`strength`／`share`）；
 *   ③ 数组下标（遍历用）。
 *   **观测序列由调用方给**（＝哪些时刻哪些点亮了）——本件不发明「多久算一次」「亮几次算多」。
 * - **纯函数**：不读时钟／环境／随机；同输入**逐字**同输出（排序键全序，含并列定序键，不用 `localeCompare`）；
 *   传入的 `Store` 与其内对象一个字段都不动，返回的全是新冻结对象。
 * - **不静默**：形状不对、引用悬空、跨级绑定**一律抛**（`[subconscious] …`），不兜底、不补默认值。
 * - **不自证结论**：本件导出的是**判据与读数**（`cooccurrenceRead`／`sceneEvidence`／`layerWindows`…）
 *   与**形状断言**（`assertLayerBindings`），不声明「无损失／无影响」之类的话。
 *
 * ## 判据（逐条，可被外部仪器独立复算）
 * 1. **整句层**：两个**意群层**点的共现**占优** ⇒ 在整句层长出一个点（判据实现＝`cooccurrenceRead`，见 `LAYER_CRITERIA.sentence`）。
 * 2. **概念层**：两个**整句层**点「共现占优」**＋「触点相通」＋「跨情景」** ⇒ 在概念层长出一个点。
 *    - **跨情景**才允许：同情景内**不**上升到概念（`sceneEvidence().crossScene === false` ⇒ 不长）；
 *      情景证据缺失（两侧任一情景集为空）⇒ **无证据 ⇒ 不长**（保守侧，不发明「算跨情景」）。
 * 3. **不跨级**：概念点只绑整句点、整句点只绑意群点、意群点只绑原文句。`assertLayerBindings` 逐条查引用的 `level`。
 * 4. **层内自回归**：`growLayers` 只在**同一对同层点**之间判共现（不跨层合并）；
 *    淘汰只按**本层**命中（`planLayerSink`）；下层点沉了 ⇒ 上层**只少一个支撑**（`sinkPoints` 只摘绑定，不删点）。
 * 5. **按需分配**：`layerWindows`——未被触发的层 `triggered=false`、`windowShare=0`、`entries=[]`；
 *    只有下钻（`drillDownFrom`）才开下一层的窗口。
 *
 * ## 团队构造·可调（设计件未定死、本件必须选一种写法，逐条标出来供核验方复核）
 * 1. **「观测」的形状**＝`{ at, litPointIds }`：一次观测＝**一次点亮事件**（哪一刻、哪些点被点亮）。
 *    §十二-1 的两条比例（`B 的总体点亮比例`／`A 亮时 B 也亮的比例`）都从这个序列直接数出来。
 *    **缺口申报**：`Store` 只记 `lastLitAt`（最近一次点亮），**不存历史** ⇒ 从库里**推不出**观测序列；
 *    本件因此**要求调用方给**（同 `now`／`arousal` 的处置：缺依据就不发明）。
 *    备选（可复算，但更弱）：按 `lastLitAt` 分组成「同一时刻一起亮的点」——本件**未**采用，理由＝会把历史压成一次，
 *    比例退化成 0/1；该备选已在报告未决节列出，请核验方／所有者裁。
 * 2. **占优的方向**：§十二-1 的式子写在**一个方向**上（`P(B|A) ＞ P(B)`）。本件把**两个方向都算出来**并打印
 *    （`condRateAToB`／`condRateBToA`），**任一方向成立**即判「二者视为同一个东西」——
 *    因为结论（在上层长出**一个**点）对称，而式子只在单方向上给出；两个方向读数都对外可见，可复核、可改判。
 * 3. **`不设阈值`的字面落实**：判据是**严格大于**（`condRate > rate`），**不是**「大于等于」、**不是**「大于 0.5」；
 *    相等 ⇒ **不**占优（无优势即不合并）。
 * 4. **同一对点只长一个点**：`layerPointIdOf()` 由「层＋成员 id（码位序）」派生 ⇒ 派生 id 已存在、
 *    或同层已有点的**支撑集完全相同** ⇒ 记 `exists`，**不重复长出**（幂等）。
 * 5. **新点的 `hitCount`／`seenCount`／`lastLitAt` 由观测直接数得**（不拍起始值）：
 *    `seenCount`＝观测次数（每次都碰了它一次）；`hitCount`＝**成员同时被点亮**的观测次数（＝它的「被点亮」）；
 *    `lastLitAt`＝最后一次「成员同时亮」的时刻（无则 `null`）。
 * 6. **触点集**＝成员点触点集的并集（按出现序去重；**只有字面说法**，不做同义词扩充——
 *    与 `point.ts` §五「触点集的来源＝积累，不是扩展」同一口径）。
 * 7. **「触点相通」的判据**＝两组触点里**存在一对**说法互为子串（`a ⊑ b` 或 `b ⊑ a`；
 *    与 `point.ts` 建点节流 ③「触点集重叠」同一把尺）。空触点集 ⇒ 不通（无「通」可言，也不许并吞一切）。
 * 8. **`planLayerSink` 只落端点**：§七.6「**长期**不被点亮且无贡献 ⇒ 沉掉」——「长期」在仓里**无依据**
 *    （没有日界数门槛、没有次数门槛）⇒ 本件**不自定**，只判**端点**「本层命中为零（从未点亮）」。
 *    非端点情形（亮过一次但很久没亮）**不判**，留待所有者给定「长期」的口径。
 * 9. **概念层三道判据的「序」**（L2 追加；先到先判、不做事后选择——代码序＝`growLayers` 里
 *    `dominates` → `touchpointLinked` → 情景）：情景那一道又分两级——**交集非空 ⇒ `same-scene`**
 *    （即使两点各自还另有不重叠的情景，也先判同情景：「同情景内不上升」取先到口径，**不是**
 *    「只要有一对情景不相交就算跨情景」）；交集为空且两侧都有情景 ⇒ 才 `crossScene`。
 *    该优先级是**团队构造**（设计件只写「跨情景反复出现」，没写「既相交又另有不相交部分」时怎么判）；
 *    要改判只动这一支，判据名与读数（`scene.shared`／`scene.crossScene`）不变。
 *
 * ## 本批**未接**（如实申报，不假装有依据）
 * - **`recall.ts` 的分层窗口未接线**：`recall` 仍按单层分配份额（它文件头「层分层窗口本批未分」一节照旧有效）。
 *   本件只提供 `layerWindows` 这一份判据与读数；接线要让 `recall` 的候选集按层推进，属另一处改动，未在本单做。
 * - **概念点的文本**按 §十二-2 **字面**执行＝成员整句点文本**原文拼接**（不重写、不插分隔符）。
 *   这会把「句 A 原文」与「句 B 原文」连成一段长文本；是否该去重／只说一句，设计件未给依据 ⇒ 未自定（见报告未决节）。
 * - **`▩`／日记分支**不在本单（属 `mechanism-diary.md`）。
 *
 * ## C2 追加（2026-10-27）：上层点**继承**下层触点〔旧文一字不删，以本段为准〕
 *
 * **要补的缺口**：上面「团队构造」第 6 条只说「新长出时触点集＝成员并集」⇒ 上层点的触点集**锁在产生它的那些句子**上；
 * 下层点后来按 §五「每次某个说法碰到这个点 ⇒ 把该说法记进触点集」积累出的新说法，上层一概不知道
 * ⇒ 用户句（同一件事的另一种认知表述）就碰不上概念层／整句层。所有者口径（`team/memory-v2-structure.md` §六）：
 * 「匹配顺序＝由抽象到具体（认知惯性）；上层命中即可用，不强求下层」——上层要能被碰到，触点就得**跟着下层长**。
 *
 * **两条规则（继承，不新造）**：
 * 1. `inheritLayerTouchpoints(store)`：概念点继承其**整句点**触点集的并集、整句点继承其**意群点**触点集的并集；
 *    只**抄**下层已有的字面说法（自身已有的排在前面，新继承的按下层出现序追加；去重），**不新造一条串**、
 *    不做同义词／模糊匹配／改写；层序下→上（概念点拿到的是已经继承过的整句集），幂等，只动 `touchpoints`。
 *    `growLayers` 内部**前后各跑一次**（前：让「触点相通」判据看继承后的集；后：新长出的点也继承）。
 * 2. `recordLitLayerSaying(store, {pointIds, saying})`：上层点被点亮时，把**这次碰到的说法**逐字记进它的触点集
 *    （§五的积累规则在**层点**上落地）；已在集里 ⇒ `already-present`；意群点 ⇒ `not-upper-level`（那半边归 `point.ts`）。
 *
 * **判据**：`assertTouchpointsInherited(store)` 逐点查「触点集 ⊇ 其下层点触点集的并集」⇒ 没继承／下层又长了却没再继承
 * ⇒ **必抛**（负控制：拿继承前的库跑它必须抛）。本件**不声明**这条规则「无损失」之类的话：它改变的是
 * **谁能点亮哪一层**，读数（每层命中数、探层序、短路点）由外部仪器复算。
 *
 * **与 §五「不跨层合并」的关系**：继承**不合并点、不删点、不改文本与绑定**，只把下层**已有的字面说法**抄进上层的触点集；
 * 「每层内部自己自回归」「每层只向下一层负责」照旧（只抄**直接**下一层，抄到的下层值本身也已经只抄它自己下一层）。
 *
 * **团队构造·可调（本段新增两条，供核验方复核）**
 * 10. 继承是**单向、逐级的**（概念←整句←意群），**不**反向下发（上层的新说法不会写回下层）；理由是 §五
 *     「每层只向下一层负责」，反向下发等于跨级抓东西。
 * 11. 规则 2 记进去的串＝调用方给的**那一句话原话**（`RecallRequest.clue` 可原样传）。备选读法「只记命中的那条触点串」
 *     结构上恒为空操作（能命中就说明它已在集里），故不取；另一备选「记命中位置所在的意群」需要本件重切意群
 *     （切分归 `sense-group.ts`），且 `recall` 不交出切分 ⇒ 未采用。两条备选都写在报告未决节，请核验方／所有者裁。
 *
 * ## 订正 G2（H15，2026-10-27）：跨情景关联 ⇒ **概念层长出关联点**，下层一个都不动〔上文一字不删，以本段为准〕
 *
 * **要补的缺口（P2 段末「本段没有做的」＋`app/reports/h15-on-demand.md` §4.1 的读数）**：
 * 概念层在生产路径上恒 **0**——`growLayers` 的判据要**观测序列**（`Store` 不存历史）⇒ 产品链上没人能交出它；
 * `growSameSceneSentences` 只管整句层，且它自己写明「概念层仍然不从此处长出」。于是 50 轮后
 * `sense=19／sentence=111／concept=0`：**跨情景的同一件事，在上一层没有落点**。
 *
 * **依据（`team/memory-v2-structure.md` §五，2026-10-27 设计变更原文）**：
 * 「点按需生成：够用就不加。能被已有点钩住 ⇒ 只强化／绑定／积累说法，**不新建**；钩不住且够格 ⇒ 才新建；
 * **跨情景高度关联 ⇒ 在上一层产生关联点，不合并下层**。」
 *
 * **本段落的判据（只用库里已有事实，不取时钟、不设阈值、不看模型）**：
 * 1. **候选对**＝两个**整句层**点（`level === 'sentence'`；概念点不再往上长，`LAYER_UP.concept === null`）。
 * 2. **跨情景**＝既有 `sceneEvidence(store, a, b).crossScene`（两侧情景非空且交集为空；证据缺失不算跨情景）。
 * 3. **相通**＝`touchpointsIntersect(a, b)`（触点集里存在一对说法**有字面交集**：整条命中 ∪ ≥ `MIN_LITERAL_FRAGMENT_CHARS`
 *    字的公共字面片段；判据**委托 T3** `matchTouchpoints`，与 G1 的「触点交集」同一把尺；C2 继承后的集）**或**
 *    **共用细节**＝两者经各自绑定的意群点取到的**句 id 有交集**。两条任一成立即算「关联」。
 *    旧尺 `touchpointLinked`（整条说法互为子串）**一行未改**（`growLayers` 仍用它），两把尺的差别以
 *    `strictTouchpointLinked` 读数逐对交出——由外部仪器判，不由本件下结论。
 * 4. **判据序（先到先判，不做事后选择）**：`exists`（同层已有支撑集完全相同的点／派生 id 已在库里）
 *    → `bound-to-existing`（既有概念点**能钩住这一对**：每个成员要么已是它的成员，要么与它触点相通
 *    ⇒ 按「够用就不加」只**绑上**，不新建）→ `created`。
 * 5. **不合并下层**：本函数**只读**意群层与整句层的点，不改它们的任何字段；概念点的 `bindings` 只绑**整句层**。
 *
 * **团队构造·可调（本段新增三条，供核验方复核）**
 * 12. **`bound-to-existing` 的「钩住」定义**（第 4 条）：成员**已是概念点成员** 或 **与该概念点触点相通**，两者全满足
 *     才绑；多个候选概念点都能钩住时取**已共享成员数多者**，同数取 `Store.points` 出现序在前者（计数与序，不是分数、不是阈值）。
 *     理由是 §五「够用就不加」——同一件事换个情景再说一次，应该并进**已有的那个认定**，而不是又长一个关联点。
 * 13. **`bound` 只做三件事**：`bindings` 并入新成员、`text` 按 §十二-2 **原文拼接（按出现序）重算**、触点集由
 *     `inheritLayerTouchpoints` 按新绑定补抄（不新造一条串）。`hitCount`／`seenCount`／`lastLitAt` **一个数都不动**：
 *     仓内没有「绑定算不算点亮」的依据，本件**不自定**（与 `recordLitLayerSaying` 只动 `touchpoints` 同一处置）。
 * 14. **新建概念点的计数**照 `growSameSceneSentences` 的既有取值：`hitCount=1`／`seenCount=1`／`lastLitAt=now`
 *     ——「这一次跨情景关联被确认」是唯一的观测事实，不发明历史次数（同 `团队构造`第 5 条的类推，不是新口径）。
 * 15. **「已被同一个概念点承载」先于关联判据（纯加速，不是第二套判据）**：两个整句点若都已在同一个概念点的支撑集里，
 *     就直接计数（`skipped.alreadyCovered`）跳过——它判的只是「**已经承载**」这件事实，不做任何关联／情景判断；
 *     未承载的对仍走完整判据。没有这一步时，末态量级（整句点 111 ＝ 6105 对）每轮都要重算一遍关联，
 *     实测 **8.7 s/轮**（`_tmp/h15c/probe-perf.mjs`）；加上之后同一量级 **416 ms（首轮）／约 77 ms（稳态）**。
 *     这是**耗时读数**，不是「无影响」之类的结论；判据结论仍以逐对 `decisions` 与 `skipped` 四档为准。
 *
 * **如实申报（不吞）**
 * 1. **`共用细节` 这一支在当前情景定义下与「跨情景」不能同时成立**（结构性说明）：`scenesOfPoint` 把点的情景算成
 *    「绑定句所在的云」，两个整句点共用同一句 ⇒ 那句所在的云同时出现在两侧 ⇒ `shared` 非空 ⇒ `crossScene === false`。
 *    故第 3 条的两支实际由**触点相通**起作用；本件仍把共用细节**写成判据**（简报原文要求），若情景定义改动它即刻生效；
 *    这一步的读数（`sharedDetailIds`）对外可见，核验方可复算。
 * 2. **概念点文本会变长**：按 §十二-2 原文拼接，被绑进来的成员越多文本越长（不去重、不摘要、不重写——设计件无此依据）。
 * 3. **本件不声称**「概念层因此收敛」：本段只给判据与逐对读数（`created`／`bound`／`skipped` 计数），
 *    收敛与否由外部仪器（G3/V）复跑判断。
 */
import { type MemoryLevel, type MemoryPoint, type Store } from './model.js';
/** 三层，**下→上**（§五：意群层 → 整句层 → 概念层）。 */
export declare const LAYER_LEVELS: readonly ["sense", "sentence", "concept"];
/** 注意力分配序，**上→下**（§六：「第一层：概念层……要下钻 ⇒ 进整句层……再下钻 ⇒ 进意群层」）。 */
export declare const LAYER_ORDER: readonly ["concept", "sentence", "sense"];
/** 上一层（顶层 ⇒ `null`）：升级判据只许**升一层**，不跳级。 */
export declare const LAYER_UP: Readonly<Record<MemoryLevel, MemoryLevel | null>>;
/** 下一层（底层 ⇒ `null`）：绑定只许**绑一层**，不跨级。 */
export declare const LAYER_DOWN: Readonly<Record<MemoryLevel, MemoryLevel | null>>;
/**
 * 每层「长出点」的判据名（外部仪器据此对账，不改判据）。
 * 意群层的判据＝触点命中，实现在 `./point.ts`（`THROTTLE_ORDER`），本件不复制、不重判。
 */
export declare const LAYER_CRITERIA: Readonly<Record<MemoryLevel, readonly string[]>>;
/** 层点 id 的前缀（`团队构造·可调`，见文件头第 4 条；外部仪器可用 `layerPointIdOf` 复算）。 */
export declare const DEFAULT_LAYER_ID_PREFIX = "lay";
/**
 * 层点 id 的派生规则：`<prefix>:<level>:<成员 id 码位序，`+` 连>`。
 * 由**成员**决定 ⇒ 同一对成员永远同一个 id（幂等，不取时钟、不取随机）。
 */
export declare function layerPointIdOf(level: MemoryLevel, memberPointIds: readonly string[], prefix?: string): string;
/**
 * 一次点亮事件：某一时刻**哪些点被点亮**。
 * 判据只依赖「谁在场」，不依赖 `at` 的数值大小（`at` 只用于取「最后一次同时亮」的序）。
 */
export interface LayerObservation {
    readonly at: number;
    readonly litPointIds: readonly string[];
}
/** 断言观测序列的形状（键齐、`at` 有限数、点亮集合无重复）。不合法 ⇒ 抛。 */
export declare function assertObservations(value: unknown): asserts value is readonly LayerObservation[];
/** 单点的点亮读数（**比例**；观测 0 次 ⇒ `rate = null`，不发明 0）。 */
export interface LitRateRead {
    readonly pointId: string;
    readonly observationCount: number;
    readonly litCount: number;
    readonly rate: number | null;
}
/** **某点的总体点亮比例**＝被点亮的观测次数 ÷ 观测次数（§十二-1 的右端）。 */
export declare function litRateOf(observations: readonly LayerObservation[], pointId: string): LitRateRead;
/**
 * **共现占优**的读数（§十二-1 判据本体；一个数都不拍）。
 * - `bRate`＝B 的**总体点亮比例**＝`bLitCount ÷ observationCount`；
 * - `condRateAToB`＝**A 亮时 B 也亮的比例**＝`bothLitCount ÷ aLitCount`（A 一次都没亮 ⇒ `null`）；
 * - `dominatesAToB`＝`condRateAToB > bRate`（**严格大于**；任一为 `null` ⇒ `false`：无证据不算占优）；
 * - `dominates`＝`dominatesAToB || dominatesBToA`（`团队构造`第 2 条：两个方向都打印，任一成立即判同一件事）。
 */
export interface CooccurrenceRead {
    readonly a: string;
    readonly b: string;
    readonly observationCount: number;
    readonly aLitCount: number;
    readonly bLitCount: number;
    readonly bothLitCount: number;
    readonly aRate: number | null;
    readonly bRate: number | null;
    readonly condRateAToB: number | null;
    readonly condRateBToA: number | null;
    readonly dominatesAToB: boolean;
    readonly dominatesBToA: boolean;
    readonly dominates: boolean;
}
/** 算一对点的共现读数（纯函数；**比较**，不设阈值）。 */
export declare function cooccurrenceRead(observations: readonly LayerObservation[], a: string, b: string): CooccurrenceRead;
/** 一对点**最后一次同时被点亮**的时刻（序；从未同时亮 ⇒ `null`，不发明哨兵数）。 */
export declare function lastBothLitAt(observations: readonly LayerObservation[], memberPointIds: readonly string[]): number | null;
/**
 * **合并文本＝原文按顺序拼接**：成员点文本按它们在 `Store.points` 里的**出现序**（插入序＝出现顺序）相连。
 * - **不插分隔符、不改写、不去重**（与 `point.ts` 建点节流 ③ 的并入同一口径）；
 * - 成员点不存在 ⇒ 抛（未知 id 不猜）。
 */
export declare function mergeTextInAppearanceOrder(store: Store, memberPointIds: readonly string[]): string;
/** 触点集的并集（按**出现序**去重；只有字面说法，不做同义词扩充——`团队构造`第 6 条）。 */
export declare function unionTouchpoints(points: readonly MemoryPoint[]): readonly string[];
/**
 * **触点相通**：两组触点里**存在一对**说法互为子串（`x.includes(y) || y.includes(x)`）。
 * 口径与 `point.ts` 建点节流 ③「触点集重叠」同一把尺；空触点集 ⇒ `false`（无「通」可言）。
 *
 * 〔G2〕本函数是**旧尺**（整条说法互为子串），`growLayers` 的概念层判据仍用它、读数一字未改；
 * `growCrossSceneConcepts` 改用下面的 `touchpointsIntersect`（公共字面片段尺，与 G1 的「有交集」同一把尺）。
 * 两把尺的差别在 `layers.ts` 的逐对读数里对外可见（`strictTouchpointLinked`），不由本件下结论。
 */
export declare function touchpointLinked(a: MemoryPoint, b: MemoryPoint): boolean;
/**
 * **触点相通（G2 口径）**：两组触点里存在一对说法**有字面交集**——判据不本件自写，委托 T3 的
 * `matchTouchpoints`（整条命中 ∪ ≥ `MIN_LITERAL_FRAGMENT_CHARS` 的公共字面片段；常数的来历在 `touch.ts` 文件头）。
 *
 * 与 `touchpointLinked` 的差别：后者要求**一条说法整条包住另一条**（自然语言里极少发生），本函数只要求
 * 「说法之间有公共字面」——与 `point.ts` G1 订正的「触点交集」同一把尺（同一件事用同一把尺，不另立一套）。
 * 仍是纯字面：无同义词表、无词干化、无相似度分数。
 */
export declare function touchpointsIntersect(a: MemoryPoint, b: MemoryPoint): boolean;
/** 一次「触点继承」的逐点读数（外部仪器可独立复算：`before`／`after`／`inherited` 全是字面说法）。 */
export interface TouchpointInheritRead {
    readonly pointId: string;
    readonly level: MemoryLevel;
    readonly before: readonly string[];
    readonly after: readonly string[];
    /** 本次**从下层继承**来的说法（顺序＝下层点出现序；没有一条是新造的，见 `assertTouchpointsInherited`）。 */
    readonly inherited: readonly string[];
}
/** 一次「触点继承」的结果（原 `Store` 不动；`reads` 覆盖**每一个有下一层的点**，不静默）。 */
export interface TouchpointInheritResult {
    readonly store: Store;
    readonly reads: readonly TouchpointInheritRead[];
    /** 真发生了继承的点（`inherited` 非空者）；其余点在 `reads` 里读数为空数组。 */
    readonly changed: readonly TouchpointInheritRead[];
}
/**
 * **上层点继承下层触点**（C2 的唯一实现；纯函数，原 `Store` 与传进来的点对象一个字段都不动）。
 *
 * 规则（**继承，不新造**）：
 * - **整句点**继承它绑的**意群点**触点集的并集；**概念点**继承它绑的**整句点**触点集的并集；
 * - 只**抄**下层已经有的字面说法：`after = 自身已有（去重保序）＋ 下层并集里自身还没有的（去重保序）`；
 * - **层序＝下→上**（`LAYER_LEVELS`）：先算整句层再算概念层 ⇒ 概念点拿到的是**已经继承过意群层**的整句集，
 *   因此「概念 ⊇ 整句 ⊇ 意群」在一次调用内成立，**不需要**第二遍；
 * - **幂等**：再调一次 `changed = []`、`store` 逐字相同；
 * - **只动 `touchpoints`**：文本／绑定／计数／`lastLitAt` 一字不改（继承不是点亮、不是合并、不建点）。
 *
 * 结构性说明（不是「无影响」之类的断言）：这条规则补的是**用户句碰不上**的缺口——上层点原先把触点集
 * 锁在「产生它的那些句子」上，下层后来积累的说法它一概不知道；继承之后上层能用的仍**只有下层已有的字面说法**
 * （无同义词、无模糊匹配、无改写），与 `point.ts` §五「触点集的来源＝积累，不是扩展」同一把尺。
 */
export declare function inheritLayerTouchpoints(store: Store): TouchpointInheritResult;
/**
 * **断言「继承已经补齐」**：每个有下层的点，其触点集必须**含住**它绑的下层点触点集的并集。
 *
 * 这是继承的**判据**（不是结论）：未跑过 `inheritLayerTouchpoints` 的库、或下层后来又积累了新说法而没再继承
 * ⇒ **必抛**（负控制思路：拿继承前的库跑它，必须抛）。层约束（只绑下一层、不悬空）同时被逐条检查。
 */
export declare function assertTouchpointsInherited(store: Store): void;
/** 上层点被点亮时，这次说法进触点集的三种结局（外部仪器按它对账；**不静默**）。 */
export declare const LAYER_SAYING_OUTCOMES: readonly ["recorded", "already-present", "not-upper-level"];
export type LayerSayingOutcome = (typeof LAYER_SAYING_OUTCOMES)[number];
/** 一次「把命中的说法记进触点集」的输入（**全部由调用方给**；本件不取时钟、不猜说法）。 */
export interface LayerSayingRequest {
    /** 本次被点亮的点 id（`recall` 的 `lit[].pointId` 即可直接传；顺序无关）。 */
    readonly pointIds: readonly string[];
    /** 这次**碰到的那个说法**（逐字原话，不改写、不切分、不扩词）。 */
    readonly saying: string;
}
/** 逐点读数。 */
export interface LayerSayingRead {
    readonly pointId: string;
    readonly level: MemoryLevel;
    readonly saying: string;
    readonly outcome: LayerSayingOutcome;
}
/** 一次「说法进触点集」的结果（原 `Store` 不动）。 */
export interface LayerSayingResult {
    readonly store: Store;
    readonly reads: readonly LayerSayingRead[];
    /** 真记进去的点 id（`outcome === 'recorded'`）。 */
    readonly recordedPointIds: readonly string[];
}
/**
 * **上层点被点亮时，把这次命中的说法也记进它的触点集**（C2 第 2 条；§五「每次某个说法碰到这个点 ⇒
 * 把该说法记进触点集」在**层点**上的落地）。
 *
 * - 只对**上层点**（`sentence`／`concept`）生效：意群层的积累归 `point.ts:growPoints`（输入单位＝意群），
 *   本件**不代做**（同一条规矩不写第二遍）——意群点传进来记 `not-upper-level`，如实回传、不静默；
 * - 记进去的串＝调用方给的 `saying` **逐字**（同 §五「只有字面触点」：不改写、不加同义词、不做模糊匹配）；
 * - 已在集里 ⇒ `already-present`（幂等，不重复追加）；
 * - 未知点 id ⇒ **抛**（不猜、不跳过）；
 * - **只动 `touchpoints`**：`hitCount`／`seenCount`／`lastLitAt`／绑定一律不动（那些是"点亮/绑定"的账，
 *   本件只做触点积累；见报告未决节）。
 */
export declare function recordLitLayerSaying(store: Store, request: LayerSayingRequest): LayerSayingResult;
/**
 * 两个点的情景读数（`团队构造`第 2 条「跨情景」的落地）：
 * - `aScenes`／`bScenes`＝它们各自绑定的句**在哪几朵云里**（`prune.scenesOfPoint`，经 `{pointId}` 传递）；
 * - `shared`＝交集（同情景的证据）；
 * - `crossScene`＝**两侧都非空且交集为空**。证据缺失（任一侧空集）⇒ `false`：**不发明「算跨情景」**。
 */
export interface SceneEvidence {
    readonly a: string;
    readonly b: string;
    readonly aScenes: readonly string[];
    readonly bScenes: readonly string[];
    readonly shared: readonly string[];
    readonly crossScene: boolean;
}
/** 算一对点的情景证据（纯读；不改 `Store`）。点不存在 ⇒ 抛（由 `scenesOfPoint` 兜住）。 */
export declare function sceneEvidence(store: Store, a: string, b: string): SceneEvidence;
/** 一次「想长点」的处置结论（**每一对都有一条**，不静默）。 */
export declare const LAYER_DECISION_REASONS: readonly ["created", "exists", "no-dominance", "touchpoints-not-linked", "same-scene", "not-cross-scene-evidence"];
export type LayerDecisionReason = (typeof LAYER_DECISION_REASONS)[number];
/** 一对同层点的处置读数（外部仪器可逐对复算）。 */
export interface LayerDecision {
    /** 想长点的那一层（`sentence`／`concept`）。 */
    readonly level: MemoryLevel;
    /** 参与的那一对同层点的 id（顺序＝`Store.points` 出现序）。 */
    readonly memberPointIds: readonly string[];
    readonly created: boolean;
    readonly reason: LayerDecisionReason;
    /** 派生 id（未长出时也给，便于对账；`created=false` 时它不代表库里有点）。 */
    readonly pointId: string;
    /** 共现读数（§十二-1 的两个比例）。 */
    readonly read: CooccurrenceRead;
    /** 情景读数（只对 `concept` 层算；`sentence` 层为 `null`）。 */
    readonly scene: SceneEvidence | null;
    /** 触点是否相通（只对 `concept` 层算；`sentence` 层为 `null`）。 */
    readonly touchLinked: boolean | null;
}
/** 长点输入：**观测序列由调用方给**（缺口见文件头第 1 条）。 */
export interface LayerGrowRequest {
    readonly observations: readonly LayerObservation[];
    /** 层点 id 前缀（缺省 `DEFAULT_LAYER_ID_PREFIX`；给了就必须是同一口径，不取随机）。 */
    readonly idPrefix?: string;
}
/** 长点结果：**新 `Store` ＋ 新长出的点 ＋ 逐对读数**（原 `Store` 不动）。 */
export interface LayerGrowResult {
    readonly store: Store;
    readonly created: readonly MemoryPoint[];
    readonly decisions: readonly LayerDecision[];
}
/**
 * **长出上一层点**（§十二-1 的唯一实现）：只升**一层**，下层点保留（不吞、不改）。
 *
 * 判据序（先到先判；不做事后选择）：
 * ① 逐对同层点（`Store.points` 出现序的两两组合）算共现读数 `cooccurrenceRead`；
 * ② **不占优**（两个方向都不严格大于）⇒ `no-dominance`，不建；
 * ③ **概念层额外两道**：触点不相通 ⇒ `touchpoints-not-linked`；情景证据不成立/同情景 ⇒ `same-scene`／`not-cross-scene-evidence`；
 * ④ 派生 id 已存在、或同层已有点支撑集完全相同 ⇒ `exists`（幂等，不重复长）；
 * ⑤ 否则 ⇒ **建**：`text`＝成员原文按出现序拼接（§十二-2）、`touchpoints`＝成员触点并集、
 *    `bindings`＝逐个成员 `{pointId}`（**只绑下一层**）、`hitCount`＝成员同时亮的观测数、
 *    `seenCount`＝观测数、`lastLitAt`＝最后一次同时亮的时刻。
 *
 * 层的推进顺序＝`LAYER_LEVELS`（整句层先于概念层）：本次调用刚长出的整句点**可以**成为概念点的支撑，
 * 但概念点仍然只绑**整句层**——不跨级、不跳级。
 */
export declare function growLayers(store: Store, request: LayerGrowRequest): LayerGrowResult;
/**
 * **断言「任何层都不跨级」**（§五）：
 * - `concept` 点只许 `{pointId}`，且目标点必须是 `sentence`；
 * - `sentence` 点只许 `{pointId}`，且目标点必须是 `sense`；
 * - `sense` 点只许 `{detailId}`（原文里的意群所在句），**不得**绑点；
 * - `{pointId}` 指向不存在的点 ⇒ 悬空引用 ⇒ 抛（下沉后应把绑定一并摘掉，见 `sinkPoints`）。
 *
 * 负控制思路：造一个概念点直绑意群点（或让整句点直绑原文句）⇒ 必抛。
 */
export declare function assertLayerBindings(store: Store): void;
/** 一次下沉的读数（外部仪器可对账：沉了谁、谁还在、摘了几条绑定）。 */
export interface LayerSinkResult {
    readonly store: Store;
    readonly sunkPointIds: readonly string[];
    /** 被摘掉的「指向已沉点」的绑定（条数＝上层少掉的支撑数）。 */
    readonly strippedBindingCount: number;
    /** 下沉之后**仍然在**的上层点（`{id, level, bindingCount}`；只用来说明「不连带删」，不是结论断言）。 */
    readonly keptUpperPoints: readonly {
        readonly id: string;
        readonly level: MemoryLevel;
        readonly bindingCount: number;
    }[];
}
/**
 * **沉掉指定的点**（§五「下层少了，上层只是少一个支撑，不会垮」＋§七.6「淘汰」）。
 *
 * - **只删被点名的点**：不连带删任何别的点（上层点一个都不动）；
 * - **摘掉指向它们的绑定**（`{pointId}` 支）＝下层的支撑少了；绑定被摘空的上层点**仍然存在**（不删）；
 * - **不判「该沉谁」**：判据由调用方给（`planLayerSink` 只给端点那一种，见文件头 `团队构造`第 8 条）；
 * - 未知 id ⇒ 抛（不猜、不静默跳过）。
 */
export declare function sinkPoints(store: Store, pointIds: readonly string[]): LayerSinkResult;
/** 一层「该沉谁」的清单（**只落端点**，见文件头 `团队构造`第 8 条）。 */
export interface LayerSinkPlan {
    readonly level: MemoryLevel;
    /** 本层**命中为零**（从未点亮：`hitCount === 0` 且 `lastLitAt === null`）的点 id。 */
    readonly neverLitPointIds: readonly string[];
    /** 本层其余点的 id（判据不成立 ⇒ 不沉）。 */
    readonly keptPointIds: readonly string[];
    /** 判据名（外部仪器据此对账）。 */
    readonly criterion: string;
}
/**
 * **本层的淘汰端点**：只看**本层命中**（不看他层、不连带）——`hitCount === 0 && lastLitAt === null` ⇒ 从未点亮 ⇒ 该沉。
 *
 * **缺口申报**：§七.6 的「**长期**不被点亮」在仓里**没有**依据（无日界数门槛、无次数门槛）⇒
 * 本件**不自定年限**，只给端点。亮过一次但很久没亮的**不判**（留给所有者给「长期」的口径）。
 */
export declare function planLayerSink(store: Store, level: MemoryLevel): LayerSinkPlan;
/** 窗口里的一条：哪个点、强度多少、在本层占多大份额。 */
export interface LayerWindowEntry {
    readonly pointId: string;
    readonly level: MemoryLevel;
    /** 强度＝`hitCount ÷ seenCount`（`seenCount === 0` ⇒ 按 `0` 计，见 `strengthOf`）。 */
    readonly strength: number;
    /** 层内份额＝强度 ÷ 本层强度之和（Σ＝1；本层强度全 0 ⇒ 按条数均分）。 */
    readonly share: number;
    readonly lastLitAt: number | null;
}
/** 一层的窗口。 */
export interface LayerWindow {
    readonly level: MemoryLevel;
    /** **这一层这次有没有被触发**；`false` ⇒ 窗口不分配（`windowShare=0`、`entries=[]`）。 */
    readonly triggered: boolean;
    /** 触发来源：`clue-lit`＝本层有点被点亮；`drill-down`＝从上一层下钻下来；未触发 ⇒ `null`。 */
    readonly triggeredBy: 'clue-lit' | 'drill-down' | null;
    /** 本层分到的注意力份额（被触发的层之间**Σ＝1**；未触发 ⇒ **0**）。 */
    readonly windowShare: number;
    /** 层内的点（按份额降序 → `lastLitAt` 降序 → id 码位升序；未触发 ⇒ 空数组）。 */
    readonly entries: readonly LayerWindowEntry[];
}
/** 一次按层分配的输入。 */
export interface LayerWindowRequest {
    /** 这一次**被点亮**的点 id（顺序无关；不在 `Store` 里的 id 忽略——不猜、不报错）。 */
    readonly litPointIds: readonly string[];
    /** **下钻起点**：该层被触发时，开它**下一层**的窗口（§六「要下钻 ⇒ 进整句层」）；`null`／缺省 ⇒ 不下钻。 */
    readonly drillDownFrom?: MemoryLevel | null;
}
/**
 * **注意力逐层、按需分配**（§六）：
 * - 一层的「触发」＝**本层有点被点亮**（`clue-lit`），或被上一层**下钻**到（`drill-down`）；
 * - **未被触发的层不分配**：`triggered=false`、`windowShare=0`、`entries=[]`（懒分配，不是「分到 0 份额」的巧合）；
 * - **被触发的层之间**：`windowShare`＝本层强度之和 ÷ 各触发层强度之和（总注意力＝**1**；全为 0 ⇒ 按层数均分）；
 * - **层内**：份额＝该点强度 ÷ 本层强度之和（Σ＝1）；
 * - 下钻：`drillDownFrom = L` 且 L 被触发 ⇒ 开 `LAYER_DOWN[L]` 的窗口，条目＝**L 层被点亮的点所绑的下一层点**；
 *   该层自己也有点被点亮时，以自己被点亮的那批为准（`clue-lit` 优先，不合并两批）。
 */
export declare function layerWindows(store: Store, request: LayerWindowRequest): readonly LayerWindow[];
/**
 * 订正 P2〔本段之前的所有条文一字未删，冲突处以本段为准〕
 *
 * **症状**：20 轮真跑里三层点数恒为 `sense=55..65／sentence=0／concept=0`——整句层、概念层**一个点都没长出来**。
 * 真因（`growLayers` 头注自己写明的缺口）：它的判据要**观测序列**（每轮「谁被点亮」的历史），
 * 而 `Store` 只存 `lastLitAt`（每点一个时刻）、不存历史 ⇒ 产品链上**没有任何调用方**能交出一份真实的观测序列，
 * 于是 `growLayers` 在产品路径上从来没被调用过。
 *
 * **本段给的是「同情景也升整句层」那支（批任务 P2 简报原文允许）**，判据全部落在库里已有的事实上：
 * - **共现的证据**＝`lastLitAt` **相同且非 `null`**：写入侧每一轮只用一个 `now`（`turn-write.ts` 的 `now`），
 *   同一轮被碰到的点因此共享同一个 `lastLitAt` ⇒「同一时刻亮过」＝同一轮共现。**判据是相等，不是阈值**。
 * - **同情景的证据**＝两个点**绑同一句原文**（`{detailId}` 相同）：同一句必然落在同一朵云／同一情景里
 *   （§四「情景只做一件事：把细节吸成一朵云」），故不必再查 `Store.scenes`；这也让**共现**与**同情景**
 *   两条合一为「同一句里被同时点亮」。
 * - 长出的点（§十二-1／§十二-2 的既有装配口径，不新造）：
 *   `text`＝成员原文按出现序拼接（`mergeTextInAppearanceOrder`）、`touchpoints`＝成员触点并集（`unionTouchpoints`）、
 *   `bindings`＝逐个成员 `{pointId}`（只绑下一层，`assertLayerBindings` 落盘前自证）、
 *   `id`＝`layerPointIdOf('sentence', 成员)`（同一对成员永远同一 id ⇒ 幂等）、
 *   `hitCount`＝`1`／`seenCount`＝`1`（**这一次**共现是唯一的观测事实；不发明历史次数）、
 *   `lastLitAt`＝`now`（就是它们一起亮的那一刻）。
 * - **幂等**：同一对成员已有整句点（`findSameSupport`／id 已存在）⇒ 不重复长，读数记 `exists`。
 * - **不碰下层**：只读意群层点，不改它们的任何字段（`growPoints` 的强化走它自己那份判据）。
 *
 * **本段没有做的（如实申报）**：概念层**仍然不从此处长出**——概念层的既有判据还要求「触点相通 ＋ 跨情景」，
 * 而整句点的 `lastLitAt` 在产品写口里**不会随读口更新**（写口只强化意群层点，见 `point.ts` 的层过滤），
 * 故概念层在产品链上仍是 0（属未决，交所有者／下一批，不在本段偷偷放宽第二层判据）。
 */
/**
 * 〔H168〕上面「整句层＝同一句里同时被点亮的两个意群点两两配对、文本按出现序拼接」这一整套
 * （`SAME_SCENE_GROW_REASONS`／`SENTENCE_MERGE_WHYS`／`SameSceneGrow*`／`sameSceneSentenceHostOf`／
 * `coveringSentenceHostOf`／`absorbSentencePoint`／`growSameSceneSentences`）**已从本文件移除**，
 * 因为拼接出来的整句点正是「连续 N 句：一／说／…」文本的来源（`merge.ts:MERGE_TEXT_HEADER_RE` 那一支）。
 *
 * 现在的整句层由 **`./event-points.ts`** 长出：`growSceneEvents` —— 一朵云内按冻结规则连边、
 * 按「起（问／承诺）→ 承（回应／执行）→ 合（认同／落空／兑现）」切事件、按模板成句、每云 ≤5 个。
 * 它仍然只写 `level='sentence'` 的点、仍然只绑意群层点，故 `assertLayerBindings`／`sinkPoints`／
 * `assertLayerBindings` 这三把尺一个都不变；`retireContributionlessPoints` 照旧对事件点生效。
 *
 * 追溯：退役前的行为单测 `app/scripts/h161-sentence-merge-check.mjs` 的 8 条不回归点，对应关系见
 * `app/reports/h168-event-points.md` §3（旧判据「并入优先」不再适用，行为由 `h168-event-points-check.mjs` 接管）。
 */
/**
 * ## 订正 H31·E3〔上文一字未删；冲突处以本段为准〕
 *
 * **口径＝所有者裁定（原话）**「点:细节比必须 < 0.5（上一轮 4.43，严重发散）」；手段（简报原文）
 * 「同一情景内，若新意群与本情景任一已有点有**任意触点交集**（**不是全库比较**），即**并入不新建**；
 * 同时启用『**无边际贡献淘汰**』（挂了 0 条可读细节的点直接沉）」；**不许人为上限**。
 *
 * ### ① 整句层的「够用就不加」＝并入既有整句点（不新建）
 * 症状：整句点由「同一句里同时被点亮的意群点**两两配对**」长出，一对一个新点 ⇒ **随每句命中的意群点数平方增长**。
 * 本段在**建点那一刻**加一道门（不是事后删）：配对得到的**候选整句点**先拿去碰**本情景已有的整句点**——
 * 触点**有任意交集**（判据委托 T3 `touchpointsIntersect`，与 `point.ts` G1「触点交集」同一把尺）⇒
 * **并入**那一个（触点并集、绑定并集、文本按成员出现序重拼），**不新建**；没有交集 ⇒ 才按原样新建。
 * - **同情景的判据**：`prune.ts:scenesOfPoint`（点绑的句在哪几朵云里）与**本句所在的云**相交即同情景；
 *   交不出 ⇒ 不并入（保守侧）。**不做全库比较**（跨云/跨情景不并，交概念层长关联点）。
 * - **并入取哪一个**：`Store.points` 出现序的第一个（序，不用分数）；**不是**按强度挑。
 * - **并入不是点亮**：`hitCount`／`seenCount`／`lastLitAt` 一个字段都不动（与 `point.ts` 建点节流③ 同口径）。
 * - 新结局名 `merged-into-existing`（**追加**进 `SAME_SCENE_GROW_REASONS`，旧三项一字未动）。
 *
 * ### ② 无边际贡献淘汰＝挂了 0 条可读细节的点直接沉
 * - **可读细节**判据：该句的意群里有**至少一个**没烂透——三态问 `erode.ts:erosionStateByReadable`
 *   （`readable = 1 − SenseGroup.f`，`f` 是 `erode-settle` 在日界写回的侵蚀比例；**与 `prune.ts` 的「读不出」同一入口**）。
 * - **贡献**＝该点经 `{pointId}` 传递后绑到的句里**有可读细节**（`prune.ts:boundDetailIds` 同一把尺，悬空绑定不猜）。
 *   没有 ⇒ 沉（从 `points` 移除）。~~**收窄处**：被上层点绑着的点**不沉**（否则上层 `{pointId}` 悬空 ⇒ 层约束被破坏）；~~
 *   ~~这与设计件「下层少了，上层只是少一个支撑，不会垮」不同向，**如实申报**（见报告未决节）。~~
 *   〔**订正 ②b 已废止本收窄**：现在是**真沉**——`sinkPoints` 摘掉上层指向它的 `{pointId}` 绑定，上层只少一个支撑、不删点。
 *   废止理由与实测见下一节「②b 订正」。〕
 * - **判据里没有阈值、没有时长、没有上限**：只有「有没有可读细节」这个布尔事实与出现序（迭代到不动点）。
 * - **不动产**：被沉的点上绑的句（`details`／`senseGroups`）一个都不删——淘汰只动 `points`（删除／归档属 `prune.ts`）。
 *
 * ### ②b 订正（同一批内，见下「订正 ②b」）：沉点改为**真沉**（`sinkPoints` 摘掉上层指向它的绑定）
 *
 * 旧写法留了「被上层点绑着的点**不沉**」这道收窄。实测（`_tmp/h31t/e3-throttle.mjs` 的见证树）：
 * 85% 的意群层点都被整句点托着 ⇒ 这道收窄让「无边际贡献淘汰」**恒不触发**（等于只落结构没启用）。
 * 所有者裁定原文是「挂了 0 条可读细节的点**直接沉**」，故按 `sinkPoints` 的既有口径改：
 * 沉点 + 摘掉上层 `{pointId}` 绑定（＝上层少一个支撑，上层**不删**；层约束由 `assertLayerBindings` 自证）。
 * 迭代到不动点：支撑被摘空的整句点自己也可能变成「无贡献」⇒ 同一轮内继续沉。
 *
 * ### ③ 与旧条文的关系
 * ①只**加一道门**，不删旧判据（`exists`／`too-few-co-lit` 两条照旧先判）；②是**新启用的**淘汰（旧件未接）。
 * 两处都**不自证**「无损失」，读数见 `app/reports/h31-throttle.md`（覆盖不变式由外部仪器另测）。
 */
/**
 * ## 订正 H161〔上文一字未删；冲突处以本段为准〕
 *
 * 症状（H160 诊断，`app/reports/h160-layer-diag.md`）：整句层 472 点 / 意群层 489 点 ≈ 1:1
 * ⇒ 几乎每句都新建、没并过。根因是旧判据要求「同层 ＋ 同情景 ＋ 触点交集」三件同时成立
 * （`sameSceneSentenceHostOf`），跨情景的对永远走新建。
 *
 * **判据（本段口径，判据序先到先判）**：
 * ① **结构覆盖**（新增）：候选对 `(left,right)` 的两个意群层点里，**已有整句层点覆盖其中任一** ⇒
 *    **并入**该点、扩其绑定，不新建。覆盖＝二者任一：
 *    〔成员〕该点的成员集（`bindings` 的 `{pointId}` 支）含 `left` 或 `right`；
 *    〔共享细节〕该点传递绑到的句与这一员绑的句有交集。
 *    **不限情景**。
 *    〔本段**废止** H31·E3 ①「同情景内／不做全库比较／跨情景不并」这条限制（上一节「同情景的判据」一段）：
 *    它使 `_tmp/h159` 那批 472/489 ≈ 1:1 的比值收敛不了。概念层 G2 判据不动。〕
 *    〔**不收「触点相交」**：实测把它放进①（`_tmp/h161/diag200c`／`after600`）会把 79–213 个意群点
 *    坍成 **5** 个整句枢纽（成员中位 41–168、单点覆盖 56–80% 细节）＝为压点数硬并，与第③条冲突。
 *    触点相交仍走②（同情景），行为不减。〕
 * ② **同情景＋触点交集**（旧判据保留为**次选**）：①未命中时照旧判，命中则并入（行为不减）。
 * ③ ①、②都不命中 ⇒ 新建。**新建的正当性**：两者都无宿主、不同情景、无共享支撑——**不许为压点数硬并**。
 * - **并入取哪一个**：命中者中取**成员数最少**者（同数取覆盖细节数最少者，再同取 `Store.points` 出现序
 *   在前者；**序，不用分数**）。
 *   理由＝防枢纽坍缩（成员最多的那个会把全场吞成一个枢纽）；**不引入任何数值上限**（见上节 1307 行裁定）。
 * - **判据里没有阈值、没有时长、没有上限**：只有「成员集含不含这对里的一员」这个布尔事实与出现序。
 * - **留痕**：结局名不新增（仍是 `merged-into-existing`），决策记录**追加** `why`
 *   （`member-covered`／`scene-touch`）与 `hostMemberCount`（并入后该宿主的成员数），
 *   供外部仪器数「哪条判据生效了几次」。
 * - **不碰退役**：`retireContributionlessPoints` 一字未动（H160 已证「退役对单支撑点无效」属另一问题，本段不碰）。
 * - **不自证**：本段不声明「无损失／等价」，读数见 `app/reports/h161-sentence-merge.md`（由外部复核）。
 */
/** 一次「并入既有整句点」的读数（外部仪器可复算：幸存者 ＋ 这一对成员）。 */
export interface SentenceMergeDecision {
    readonly level: 'sentence';
    readonly survivorPointId: string;
    readonly memberPointIds: readonly string[];
    readonly detailId: string;
}
/** 一个被「无边际贡献淘汰」沉掉的点（读数：它传递后绑到的句，全是不可读／没有）。 */
export interface ContributionRetireDecision {
    readonly pointId: string;
    readonly level: MemoryLevel;
    readonly boundDetailIds: readonly string[];
}
/** 淘汰结果：**新 `Store` ＋ 被沉的点的读数**（原 `Store` 不动）。 */
export interface ContributionRetireResult {
    readonly store: Store;
    readonly retired: readonly ContributionRetireDecision[];
    /** 判据用的可读细节集（读数；外部仪器可用同一批 `SenseGroup.f` 复算）。 */
    readonly readableDetailIds: readonly string[];
}
/**
 * **无边际贡献淘汰**（订正 H31·E3 第②条）：绑着 0 条可读细节的点直接沉（见上面「订正 ②b」）。
 * 迭代到不动点：沉掉的点会把上层指向它的 `{pointId}` 绑定一并摘掉（`sinkPoints` 口径），
 * 支撑被摘空的整句／概念点若自身也无贡献 ⇒ 同一轮内继续沉；上层点本身**不连带删**。
 */
export declare function retireContributionlessPoints(store: Store): ContributionRetireResult;
/** 一对跨情景整句点的处置结论（**每一对过关的都有一条**，不静默；过关前的两档只计数，见 `ConceptLinkSkipped`）。 */
export declare const CONCEPT_LINK_REASONS: readonly ["created", "exists", "bound-to-existing"];
export type ConceptLinkReason = (typeof CONCEPT_LINK_REASONS)[number];
/** 逐对读数（外部仪器可用同一批点独立复算：情景／相通／共用细节全是字面事实）。 */
export interface ConceptLinkDecision {
    /** 参与的那一对**整句层**点（顺序＝`Store.points` 出现序）。 */
    readonly memberPointIds: readonly string[];
    readonly created: boolean;
    readonly reason: ConceptLinkReason;
    /** 承载这一对的概念点 id（`created`／`bound-to-existing` 时是库里真有的那个；`exists` 时＝已承载者）。 */
    readonly pointId: string;
    /** 情景读数（`crossScene === true` 才可能走到这里）。 */
    readonly scene: SceneEvidence;
    /** 关联判据：触点**有字面交集**（G2 口径，`touchpointsIntersect`）或共用细节，任一成立。 */
    readonly touchLinked: boolean;
    /** 旧尺读数（整条说法互为子串，`touchpointLinked`）：只作对账用，不参与本函数的判据。 */
    readonly strictTouchpointLinked: boolean;
    /** 两者共用的句 id（经各自绑定的意群点取；空数组＝不共用细节）。 */
    readonly sharedDetailIds: readonly string[];
}
/** 过关前/已承载的三档（只计数，不逐对留痕：量级是「整句点数的平方」，逐条留痕会淹掉读数）。 */
export interface ConceptLinkSkipped {
    readonly pairCount: number;
    readonly notCrossScene: number;
    readonly noLink: number;
    /**
     * **已被同一个概念点承载**的对数（两个成员都在同一个概念点的支撑集里）——按「够用就不加」直接跳过，
     * 连关联判据都不必再过一遍（`团队构造`第 15 条：这是加速路径，不是第二套判据：它在判据**之前**只判「已经承载」这件事实）。
     */
    readonly alreadyCovered: number;
    /** 通过「跨情景 ＋ 关联」两道、且不是「已承载」的对数（＝`decisions.length`）。 */
    readonly linkedPairs: number;
}
/** 长关联点的输入（`now`＝本轮时刻，由调用方给；本件不读时钟）。 */
export interface ConceptLinkRequest {
    readonly now: number;
    /** 层点 id 前缀（缺省 `DEFAULT_LAYER_ID_PREFIX`）。 */
    readonly idPrefix?: string;
}
/** 长关联点的结果：**新 `Store` ＋ 新长出的点 ＋ 逐对读数**（原 `Store` 不动）。 */
export interface ConceptLinkResult {
    readonly store: Store;
    readonly created: readonly MemoryPoint[];
    readonly decisions: readonly ConceptLinkDecision[];
    readonly skipped: ConceptLinkSkipped;
}
/**
 * **跨情景关联 ⇒ 概念层长出关联点**（订正 G2 的唯一实现；纯函数，原 `Store` 不动）。
 *
 * 判据序（先到先判，逐对**整句层**点）：① 跨情景；② **已被同一个概念点承载** ⇒ 只计数（`alreadyCovered`）；
 * ③ 触点相通 **或** 共用细节（否则 `noLink`）；④ 同层已有点支撑集完全相同／派生 id 已在库 ⇒ `exists`；
 * ⑤ 既有概念点能钩住这一对 ⇒ `bound-to-existing`（只绑不建）；⑥ 否则 ⇒ `created`。
 *
 * - **不合并下层**：只读意群层／整句层的点，一个字段都不改；概念点只绑整句层（`assertLayerBindings` 落盘前自证）；
 * - **幂等**：同一对成员不重复长（已承载／支撑集相同／派生 id 已在库 ⇒ 不新建；能钩住 ⇒ 绑上后再跑一次 `changed=false`）；
 * - **不取时钟、不取随机、不设阈值**：唯一的数是计数（`skipped` 四档）与 `now`（调用方给）；
 * - **判据不复制**：跨情景的结论仍由 `sceneEvidence` 交读数（每个要出结论的对都真跑一次）；本件只用**预先算好的情景集**
 *   做「显然不跨情景」的快速筛，两者不一致即**抛**（不静默、不将就）。
 */
export declare function growCrossSceneConcepts(store: Store, request: ConceptLinkRequest): ConceptLinkResult;
