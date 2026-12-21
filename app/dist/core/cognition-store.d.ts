/**
 * core/cognition-store.ts —— **认知层**（语言经验：一个表述 → 它该怎么被认）
 *
 * 口径：`team/spec-cognition-layer.md`（v1，所有者裁定）。本件只做三件事：
 * - `normalize`：**归一化**（去标点／去空白 ＋ 繁简统一，最小映射表，**不引第三方库**）；
 * - `lookup`：**三级检索**（① 归一化精确 → ② 通配／前缀 → ③ 未命中），返回命中条目与命中方式；
 * - `patch`：**覆盖式** upsert（同 `id` 的旧条目被**替换**：层内不留旧版本、不追加、不并存）。
 *
 * 纪律（本件为**纯函数**，一行 I/O 都没有）：
 * - 不读盘、不写盘、不看时钟、不取随机数 ⇒ 同一入参逐位同一出参；
 * - 不接模型、不算情绪：条目里的 `effect` 是**写好的**（模型写，本件只读）；
 * - 层内不写「这句话的意思是……」，`read` 只写「他这么说时是什么意思（该怎么接）」（spec §二）。
 * - **审计不留在层内**（spec §四）：历史版本由外部轨迹记录，`patch` 之后旧条目直接不可见。
 *
 * 与 `core/cognition/**`（H78 四层结构／H94 材料）**不是同一个东西**：那套是「认知陈述／交集引用／槽位」，
 * 本件是「表述 → 读法」的语言经验表。名字相近，语义无关，互不 import。
 */
/** 条目类型（spec §五的清单，逐字）。**私人约定**只对该关系成立，`lookup` 需要 `audience` 才会给。 */
export declare const COGNITION_KINDS: readonly ["典故/文学", "热梗", "口语省略/倒装", "方言/俚语", "谐音/错字", "拟声/语气词", "行业/专业词", "私人约定"];
export type CognitionKind = (typeof COGNITION_KINDS)[number];
/** 触发强度（spec §六）：强＝直接认定；弱＝只提高警觉（记 `cognitionWeakHint`，**不产生推动**）。 */
export declare const TRIGGER_STRENGTHS: readonly ["strong", "weak"];
export type TriggerStrength = (typeof TRIGGER_STRENGTHS)[number];
/** `effect.emotion` 允许的键（＝`app/data/act-weights.json:acts[*]` 的键集合，本件不自立第二套口径）。 */
export declare const EMOTION_PUSH_DIMS: readonly ["d_joy", "d_sadness", "d_acceptance", "d_disgust", "d_fear", "d_anger", "d_relief", "surprise"];
/** 一个触发形式（`form` 可含通配：`{美|好}` 二选一、尾部 `*` 前缀通配）。 */
export interface CognitionTrigger {
    readonly form: string;
    readonly strength: TriggerStrength;
}
/** 进行为矩阵（`emotion`，直接给推动量）／只影响表达风格（`style`）／两者都有（spec §三）。 */
export interface CognitionEffect {
    readonly emotion?: Readonly<Record<string, number>>;
    readonly style?: string;
}
/** 一条认知（spec §三的形状，逐字段）。`privateWith` 只给 `kind='私人约定'` 用（spec §六⑤）。 */
export interface CognitionEntry {
    readonly id: string;
    readonly kind: CognitionKind;
    /** 一句人话：**他这么说时是什么意思**（不许写语义解释，spec §二）。 */
    readonly read: string;
    readonly tags: readonly string[];
    readonly triggers: readonly CognitionTrigger[];
    readonly effect: CognitionEffect;
    readonly source: 'model' | 'owner' | 'corpus';
    /** 覆盖写入的时间（epoch 秒）。 */
    readonly writtenAt: number;
    /** **私人约定**的归属：只对这个人成立（`kind` 非私人约定时不许给）。 */
    readonly privateWith?: string;
}
/** 认知层**状态**：只有当前认知（没有历史版本）。纯值，可由调用方自由持有／深拷贝。 */
export interface CognitionState {
    readonly entries: readonly CognitionEntry[];
}
/** 命中方式（三级检索里前两级的落点；第三级是 `miss`）。 */
export type CognitionHitBy = 'exact' | 'wildcard' | 'prefix';
/** 命中：整条条目原样 ＋ 命中的那个触发形式（`form`／`strength`）＋ 命中方式。 */
export interface CognitionHit {
    readonly status: 'hit';
    readonly entry: CognitionEntry;
    readonly form: string;
    readonly strength: TriggerStrength;
    readonly hitBy: CognitionHitBy;
}
/** 未命中：`reason` 说明为什么（空句／没有触发形式中／私人约定被关系挡掉）。 */
export interface CognitionMiss {
    readonly status: 'miss';
    readonly reason: string;
    /** 因 `kind='私人约定'` 且关系不符而被挡掉的条目 id（**不静默**：读数能看到它存在但不是给他的）。 */
    readonly privateSkipped: readonly string[];
}
export type CognitionLookupResult = CognitionHit | CognitionMiss;
/**
 * **归一化**（spec §六①）：小写化（拉丁）→ NFKC → 繁简统一 → **去标点与空白**。
 *
 * `keepPattern` 时保留 `{ } | *`（用于**触发形式**：通配语法不能被当标点删掉）；
 * 句子侧一律 `keepPattern=false`（句子里的花括号就是标点，删掉）。
 */
export declare function normalize(text: string, keepPattern?: boolean): string;
/**
 * **三级检索**（spec §六；纯字符串、微秒级、无模型）：
 * ① 归一化**精确**（整句＝触发形式，含通配式整句匹配）→ ② **通配／前缀**（句中出现）→ ③ 未命中。
 *
 * `options.audience`：**私人约定**只在同一个人际关系里生效（spec §六⑤）——
 * `kind='私人约定'` 的条目仅当 `entry.privateWith === options.audience` 时参与检索；
 * 给不出 `audience` ⇒ 一条私人约定都不参与（不做泛化外推），被挡下的 id 记进 `privateSkipped`。
 *
 * 命中只返回**一条**（最强的那条）：一条认知可挂多个触发形式，命中任一即生效（spec §九①）。
 */
export declare function lookup(state: CognitionState, text: string, options?: {
    readonly audience?: string;
}): CognitionLookupResult;
/** `patch` 的产出：**新状态**（旧状态不改）＋ 被覆盖掉的 id（没覆盖就是空表）。 */
export interface CognitionPatchResult {
    readonly state: CognitionState;
    readonly overwritten: readonly string[];
}
/**
 * 〔R67〕**装载期校验**：读盘／注入进来的**整层**也过 `assertEntry` 那一套形状判据。
 *
 * 为什么需要它：`patch` 只校验**要写的那一条**；而「从存储装载成 `deps.cognitionLayer`」这条路
 * 会把**盘上已有的每条**都带进评价层。坏条目（缺 `effect`／`strength` 认不出／id 重复）如果被静默收下，
 * 后面 `lookup` 要么永不命中、要么把「强」当「弱」——**不许默认弱**，也不许跳过。
 * ⇒ 任一条坏就**抛并点名**（第几条／哪个 id ＋ `assertEntry` 的原文原因）。
 *
 * 纯函数、零 I/O：只判形状，不读盘、不写盘。
 */
export declare function validateState(state: CognitionState, where?: string): void;
/**
 * **覆盖式 upsert**（spec §四／§九②）：同 `id` 的旧条目**被替换**——
 * 新状态里那个 id 只剩**一条**（新条目），旧条目连痕都不留（不是标记删除、不是追加版本）。
 * 其它条目**逐字照旧、顺序不动**（新条目落在被替换的那一格；全新 id 追加在末尾）。
 *
 * 纯函数：入参 `state` 一个字节都不改，返新对象。形状坏了 ⇒ **抛并点名**（不静默收下一条坏认知）。
 */
export declare function patch(state: CognitionState, entry: CognitionEntry): CognitionPatchResult;
/** 读一层里的某个 id（**没有就是没有**，不给替身）；`patch` 后用它证明旧条目真的消失了。 */
export declare function findById(state: CognitionState, id: string): CognitionEntry | undefined;
/** 一层的 id 清单（顺序＝层内顺序；审计／演示用）。 */
export declare function idsOf(state: CognitionState): readonly string[];
