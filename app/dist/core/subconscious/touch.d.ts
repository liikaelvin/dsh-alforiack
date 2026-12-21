/**
 * 匹配所需的**最小形状**（结构化输入，不要求完整的 `MemoryPoint`）。
 * 这样 T2 可以直接传 `Store.points`，也可以传只有 `{id, touchpoints}` 的新点草案。
 */
export interface TouchSource {
    readonly id: string;
    /** 字面触点集（由 T2 积累；本件只读，不扩写、不去同义）。 */
    readonly touchpoints: readonly string[];
}
/** 一条命中：哪个点的哪条触点串，在文本的哪里。 */
export interface TouchHit {
    readonly pointId: string;
    /** 命中的触点串（字面，原样回传，不改写）。 */
    readonly touchpoint: string;
    /** 触点串字符数（**排序键**，不是分数）。 */
    readonly length: number;
    /** 触点串在意群文本里的首次出现下标。 */
    readonly at: number;
}
/** 一次匹配的完整结果（全是新冻结对象；输入不被改动）。 */
export interface TouchMatch {
    /** 被匹配的意群原文。 */
    readonly text: string;
    /** 全部命中，按上述规则全序排序。 */
    readonly hits: readonly TouchHit[];
    /** 命中的点（按命中序首次出现，去重）。 */
    readonly pointIds: readonly string[];
}
/**
 * **公共字面片段的最短字数**（P2 订正；见文件头「订正 P2」末段）。2＝一个汉语词的最短形态，
 * 与 T1 把单字段记成 `short-standalone` 同向；**不是**「相似度阈值」，本件没有分数。
 */
export declare const MIN_LITERAL_FRAGMENT_CHARS = 2;
/**
 * **触点匹配**：字面包含即命中；一个意群可命中多个点；结果按触点串长度降序（长的优先）。
 *
 * 不排序前的命中顺序＝`points` 的遍历序 ⇒ 本函数对 `points` 的**数组顺序不敏感**（比较器是全序），
 * 因此「同一批点换个顺序传进来」得到逐字相同的 `TouchMatch`。
 */
export declare function matchTouchpoints(text: string, points: readonly TouchSource[]): TouchMatch;
/**
 * **有没有命中**（`true` ⇔ 至少一条触点串命中 `text`）——与 `matchTouchpoints(...).hits.length > 0`
 * **同一判据、同一份实现**（都走 `matchFragmentOf`），只是不排 `hits`、不去重、不造对象。
 *
 * 存在的意义：覆盖口径（`merge.ts:touchpointCoverage`）只要「碰没碰到」，不需要命中片段。
 * 判据不在这里另写一份（留一份私有判据＝多一处口径漂移点）。
 */
export declare function textHitsTouchpoints(text: string, touchpoints: readonly string[]): boolean;
/**
 * 从 `Store.points` 里取触点做匹配（薄封装：只读 `id`／`touchpoints`，**不碰**其它字段）。
 * 存在的意义是避免调用方自己 `map` 时把 `text` 误当触点（`MemoryPoint.text` 不是触点）。
 */
export declare function matchStoreTouchpoints(text: string, store: {
    readonly points: readonly TouchSource[];
}): TouchMatch;
/**
 * 断言一个值是**合法的匹配结果**：形状齐全、命中按规则全序、`pointIds` 与命中序一致且去重。
 * 负控制思路：把 `hits` 故意逆序或把 `length` 改错 ⇒ 必抛。
 */
export declare function assertTouchMatch(value: unknown): asserts value is TouchMatch;
/** 自检读数（每项都是**布尔事实**或清单，不含分数）。 */
export interface TouchInvariantCheck {
    /** 三项全过才为 `true`。 */
    readonly ok: boolean;
    /** 每条文本跑两遍，`JSON.stringify` 是否逐字相同（同输入同输出）。 */
    readonly deterministic: boolean;
    /** 每条文本的命中是否满足排序规则（长度降序）。 */
    readonly orderOk: boolean;
    /** 触点集为空的点被误命中的情形（`pointId@文本`；应为空数组）。 */
    readonly emptyTouchpointHits: readonly string[];
    /** 每次匹配的结果（供核验方抽查；与 `matchTouchpoints` 逐字相同）。 */
    readonly matches: readonly TouchMatch[];
}
/**
 * 断言级自检：同输入同输出 ＋ 排序合法 ＋ **触点集为空的点不会被自己命中**。
 * 注意：这不是「无损失」之类的结论，只是这三条不变式的读数。
 */
export declare function checkTouchInvariants(points: readonly TouchSource[], texts: readonly string[]): TouchInvariantCheck;
/** 词边界读数：命中的触点串是否**整个落在词序列的段边界上**（T1 责任面，本件只报不判红）。 */
export interface TouchAlignment {
    readonly ok: boolean;
    readonly checked: number;
    readonly unaligned: readonly TouchHit[];
}
/**
 * 复核「触点串长度下限由**词边界**保证」这条口径：命中的串若横跨词段边界，它就不是一个完整的词组合。
 * **只报不拦**——本件不因对齐失败丢弃命中（丢弃会改变匹配语义，且不是 T3 的判据）。
 * 词来源＝`segmentWords`（内置闭类表 ∪ 调用方 `lexicon`），不自造词表。
 */
export declare function checkTouchAlignment(text: string, points: readonly TouchSource[], lexicon?: readonly string[]): TouchAlignment;
