/**
 * core/memory/forget-ddl.ts —— 〔H312·ddl〕**遗忘 DDL 定档（含泛化程度 ties）**
 *
 * ## 为什么有这个件
 * `team/spec-forgetting-ddl.md` §二 只把「程度 → 四档」写成表（1 小时／1 个时段／5 天／30 天），
 * 代码里从来没有把「一条记忆该活多久」算出来的地方：`TidyPegEntry` 带 `ties` 字段，但落库后没人用它。
 * 所有者 H312 裁定逐字「哪里都接不上，不就说明这个记忆太泛化了吗」「接不上就是太泛」「泛化程度决定 DDL」
 * ⇒ 本件把定档落成**纯函数**：
 * ```
 * 具体（ties=0）  ⇒ 按关联级：核心线 30 天／直接 5 天／间接 1 个时段／挂不上核心 1 小时
 * 泛化+1（ties=1）⇒ 1 个时段（次短档）
 * 泛化+2（ties≥2）⇒ 1 小时（最短档）
 * 太泛（三跑打平／接不上任何桩）⇒ 1 小时（最短档）
 * ```
 * 表本体在 `app/data/forget-ddl.json`（逐行写依据）；本件的常量只是它的缺省快照，`app/scripts/h312-forget-ddl-check.mjs` 逐项比对。
 *
 * ## 「时段」的毫秒数
 * 时段表（`core/subconscious/daypart.ts:DAYPART_WINDOWS`）的段长是 2–4 小时（清晨 4／上午 3／中午 2／
 * 下午 4／晚上 4／睡前 4／熬夜 3）。DDL 取**最长段 4 小时**（14400000ms）：到期即删的尺子只能用上界，
 * 取短段会把「一整个时段还没过完」的记忆提早删掉。这是团队构造，写进数据件可调。
 *
 * ## 纪律
 * 纯函数（`parseForgetDdlTable`／`generalizationOf`／`forgetDdlOf`）：不读时钟／环境／随机，不发请求；
 * 入参不动、返回冻结新对象；表坏／档位引用不存在／ties 非法一律抛（不猜、不兜底）。
 * 唯一读盘入口是 `loadForgetDdlTable`（取料口，不在判定路径上；按进程缓存，先例＝`tidy-vote.ts:loadTidyVoteParams`）。
 *
 * ## 未接线（如实登记，不编造调用点）
 * 本件只给「一条记忆该活多久」的算法与表。**「到点删除」仍没有产品调用点**：`spec-forgetting-ddl.md` §五 说
 * 删除发生在睡眠结算，而睡眠结算链（`core/subconscious/sleep-settle.ts`）持有的是潜意识库 `Store`，
 * 里面既没有 tidy 库也没有桩 entries（H310／H311 已两次登记同一处缺口）。所以本单不新造删除路由，
 * 只把算法落地并由 `app/scripts/h312-forget-ddl-check.mjs` 用 H302 的 ties 读数逐条算出分布作证据。
 */
/** 数据件路径（取料口用；本件常量区不读文件）。 */
export declare const FORGET_DDL_PATH = "app/data/forget-ddl.json";
/** 关联级（`none`＝挂不上核心／与核心无任何关联）。 */
export declare const FORGET_RELATIONS: readonly ["core", "direct", "indirect", "none"];
export type ForgetRelation = (typeof FORGET_RELATIONS)[number];
/** 四档的缺省快照（与数据件 `ladder` 逐项同值；`h312-forget-ddl-check.mjs` T1 比对）。 */
export declare const FORGET_DDL_ONE_HOUR_MS: number;
export declare const FORGET_DDL_ONE_DAYPART_MS: number;
export declare const FORGET_DDL_FIVE_DAYS_MS: number;
export declare const FORGET_DDL_THIRTY_DAYS_MS: number;
/** 太泛池 TTL 的缺省快照（与数据件 `tooGeneric.ttlMs`／`tidy-vote.json:params.tooGenericTtlMs` 同值）。 */
export declare const FORGET_DDL_TOO_GENERIC_TTL_MS: number;
/** 档位顺序（rank 1..4；「降到次短」＝rank 2）。 */
export declare const FORGET_DDL_TIER_ORDER: readonly ["one-hour", "one-daypart", "five-days", "thirty-days"];
export type ForgetDdlTierId = (typeof FORGET_DDL_TIER_ORDER)[number];
/** 一个档位。 */
export interface ForgetDdlTier {
    readonly id: ForgetDdlTierId;
    readonly rank: number;
    readonly label: string;
    readonly ttlMs: number;
    readonly basis: string;
}
/** 定档表的一行（`relation:'*'`＝与关联级无关）。 */
export interface ForgetDdlRow {
    readonly id: string;
    /** 关联级；`'*'` 表示泛化行（不看关联）。 */
    readonly relation: ForgetRelation | '*';
    /** 泛化程度（0＝具体／1＝泛化+1／2＝泛化+2／3＝太泛）。 */
    readonly ties: number;
    readonly ttlTier: ForgetDdlTierId;
    readonly when: string;
    readonly basis: string;
}
/** 定档表（读出来就是冻结的、已校验的）。 */
export interface ForgetDdlTable {
    readonly kind: string;
    readonly version: number;
    readonly source: string;
    readonly tiers: readonly ForgetDdlTier[];
    readonly rows: readonly ForgetDdlRow[];
    readonly tooGenericTtlMs: number;
}
/** 定档入参。`tooGeneric:true` ⇒ 太泛（不看 relation／ties）。 */
export interface ForgetDdlInput {
    readonly ties: number;
    /** 关联级；泛化行（ties ≥1）与太泛行可不给。具体行（ties=0）不给 ⇒ 抛（不猜关联）。 */
    readonly relation?: ForgetRelation;
    readonly tooGeneric?: boolean;
}
/** 一次定档的读数（带来源行，读数可回溯到表）。 */
export interface ForgetDdlReading {
    /** 泛化程度：0 具体／1 泛化+1／2 泛化+2／3 太泛。 */
    readonly generalization: 0 | 1 | 2 | 3;
    readonly relation: ForgetRelation | null;
    readonly tierId: ForgetDdlTierId;
    readonly label: string;
    readonly ttlMs: number;
    readonly rowId: string;
    readonly basis: string;
}
/** 泛化程度：太泛 ⇒ 3；ties ≥2 ⇒ 2；ties = 1 ⇒ 1；ties = 0 ⇒ 0。 */
export declare function generalizationOf(ties: unknown, tooGeneric?: boolean): 0 | 1 | 2 | 3;
/**
 * **解析定档表**（纯函数）：档位必须 rank 1..4 齐全、`ttlMs` 沿 rank 严格递增、行引用的档位必须存在、
 * 行覆盖「具体×四个关联级 ＋ 泛化+1／+2 ＋ 太泛」全部情形；缺一即抛（不补默认）。
 */
export declare function parseForgetDdlTable(raw: unknown, source?: string): ForgetDdlTable;
/** **读取定档表**（取料口，不在判定路径上）：首次读盘后按进程缓存。 */
export declare function loadForgetDdlTable(file?: string): ForgetDdlTable;
/**
 * **定档**（纯函数）：`(relation, ties, tooGeneric)` ⇒ 该条记忆的 DDL。
 *
 * - `tooGeneric:true` ⇒ 太泛行（最短档）；`ties ≥2` ⇒ 泛化+2；`ties === 1` ⇒ 泛化+1；
 * - `ties === 0` ⇒ 具体行，**必须**给 relation（不给 ⇒ 抛：关联级猜不出来，不默认 core/direct）。
 */
export declare function forgetDdlOf(input: ForgetDdlInput, table?: ForgetDdlTable): ForgetDdlReading;
