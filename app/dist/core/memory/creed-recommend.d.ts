/**
 * core/memory/creed-recommend.ts —— 〔H316〕**推荐：从征兆那一段提一句断言（模型口注入，核心零 I/O）**
 *
 * ## 口径
 * `team/spec-creed-induction.md` §二②「推荐**只读征兆那一段的摘要**，提一句断言（提不出就答没有）」
 * ＋ §四 断言的形式约束（防金句病）：
 * ```
 * ① 能判对错（陈述句，不是描述）
 * ② 不出现具体日期／数字／专名（那是事实，不是断言）
 * ③ ≤25 字
 * ④ 不与桩的问句重复（复述不是归纳）
 * ```
 * **不设「几条事实才能推荐」的门槛**（所有者：「一句话深信不疑是能做到的」）：本件只判断言的**形式**，
 * 不看该桩下有几条事实，也不看票数——票数归 `creed-elect.ts` 与 `creed-store.ts`。
 *
 * ## 三种结果（读数里 `status`）
 * ```
 * claim    断言合格 ⇒ 交给选举
 * none     模型答空串 ⇒ 「没有断言」是合法答案（规格 §二「两种合法答案」之一），不重试、不记猜想
 * blocked  模型给了断言但形式不合格，带错重下 maxAttempts 次仍不合格 ⇒ 不立、不猜，读数里逐条给 blockedAt
 * ```
 * `blocked` 与 `none` 分开记：把「被约束拦下」混成「没有断言」是静默（那会让「断言写不成」这件事看不见）。
 *
 * ## 形式约束的判法（逐条可核；参数在 `app/data/creed.json:params.claimForm`）
 * | 条 | 判法 | 已知边界 |
 * |---|---|---|
 * | ① | 结尾是陈述标点（无 `？` `?`），且句内含**判断词表**里的词（`judgmentWords`，团队构造） | 判断词表是代理判据；「他是好人」靠「是」过，纯描写句靠词表拦 |
 * | ② | 命中 `datePattern`／`numberPattern`／注入的 `properNouns` 任一 ⇒ 拦，并把命中片段写进 `blockedAt` | 专名只认调用方注入的表（表外的专名拦不住） |
 * | ③ | 码点长度 ≤ `claimMaxChars`（25） | 标点计入长度（规格只说「≤25 字」） |
 * | ④ | 与桩的问句的字二元组包含度 ≥ `duplicateOverlap`（0.5）⇒ 拦 | 阈值与 H284 事实校验同档 |
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`askModel`／提示词正文／参数全由调用方注入。
 * - 提示词正文来自 `prompts/creed-recommend.v1.md`（装载口在适配层），本件不内联一份规则。
 * - 不重试成瘾：总次数 ≤ `maxAttempts`（默认 2：首次＋带错重下 1 次），仍不合格就报 `blocked`。
 */
/** 一次模型调用的请求（**本件造请求、调用方执行**：网络与密钥都在调用方）。 */
export interface CreedAskRequest {
    /** 推荐还是选举（调用方靠它分派日志／预算；本件两处各填各的）。 */
    readonly stage: 'recommend' | 'elect';
    readonly prompt: string;
    readonly promptVersion: string;
    readonly maxTokens: number;
    readonly temperature: number;
    readonly reasoningEffort: string;
    /** 第几次（1 起）。 */
    readonly attempt: number;
}
/** 模型口（注入）：返回模型原文，解析与校验归本件。 */
export type CreedAskModel = (request: CreedAskRequest) => Promise<string> | string;
/** 断言的形式约束参数（`app/data/creed.json:params.claimForm`）。 */
export interface ClaimFormLimits {
    readonly claimMaxChars: number;
    readonly judgmentWords: readonly string[];
    /** 日期词的正则源串。 */
    readonly datePattern: string;
    /** 数字／中文数字＋量词的正则源串。 */
    readonly numberPattern: string;
    /** 专名表（调用方注入；空数组＝这一类不判，**不是**「没有专名」）。 */
    readonly properNouns: readonly string[];
    /** ④ 的重叠阈值（字二元组包含度）。 */
    readonly duplicateOverlap: number;
    /** 该桩的问句（§四④ 的比对对象）。 */
    readonly pegQuestion: string;
}
/** 一次形式判定的读数。 */
export interface ClaimFormReading {
    readonly ok: boolean;
    /** 拦下的条目（`①`…`④` 前缀，附原文片段）；`ok` 时为空数组。 */
    readonly blockedAt: readonly string[];
    /** 码点长度（③ 的读数）。 */
    readonly chars: number;
}
/**
 * **判断言的形式**（纯函数，四条逐条判；不判内容对错——那要靠选举）。
 *
 * @throws 入参形状不对／正则源串非法 ⇒ 抛并点名（坏参数不静默当「通过」）。
 */
export declare function checkClaimForm(claim: string, limits: ClaimFormLimits): ClaimFormReading;
/** 推荐的可调参数（`app/data/creed.json:params.recommend`）。 */
export interface RecommendParams {
    readonly maxTokens: number;
    readonly temperature: number;
    readonly reasoningEffort: string;
    readonly maxAttempts: number;
    readonly promptVersion: string;
}
/** 推荐那一段（**只这一段**；`texts` 是逐句原文，供事实校验与读数）。 */
export interface RecommendEntry {
    readonly segmentId: string;
    /** 条目 id（`topic-store.ts:entryIdOf` 的派生键；有就拼进提示词，便于对账，没有就不拼）。 */
    readonly entryId?: string;
    readonly summary: string;
    readonly texts: readonly string[];
}
/** 推荐的注入项（**核心不读文件、不发请求**）。 */
export interface RecommendDeps {
    readonly askModel: CreedAskModel;
    /** `prompts/creed-recommend.v1.md` 正文（逐字）。 */
    readonly promptBody: string;
    /** 征兆那段（规格 §二②「只读征兆那一段的摘要」）。 */
    readonly entry: RecommendEntry;
    /** 该桩的问句（桩表 `topic`；§四④ 的比对对象，也拼进提示词的【乙】）。 */
    readonly pegQuestion: string;
    readonly claimForm: ClaimFormLimits;
    readonly params: RecommendParams;
}
/** 推荐的读数。 */
export interface RecommendReading {
    readonly status: 'claim' | 'none' | 'blocked';
    /** 合格的断言；`none`／`blocked` 时为 `null`。 */
    readonly claim: string | null;
    readonly attempts: number;
    /** 每次尝试的模型原文（留档，便于复核）。 */
    readonly raw: readonly string[];
    /** 每次尝试的形式判定（与 `raw` 同序）。 */
    readonly forms: readonly ClaimFormReading[];
    /** 最后一次的拦截条目（`claim`／`none` 时为空数组）。 */
    readonly blockedAt: readonly string[];
}
/** 拼【乙】段（只放征兆那一段的摘要与原文；不拼历史事实——那是选举的事）。 */
export declare function buildRecommendPrompt(deps: {
    readonly promptBody: string;
    readonly entry: RecommendEntry;
    readonly pegQuestion: string;
    readonly attempt: number;
    readonly errors: readonly string[];
}): string;
/**
 * **推荐**（纯函数＋注入）：拼提示词 → `askModel` → 解析 → 形式校验 → 不合格带错重下（≤`maxAttempts`）。
 *
 * 空串 ⇒ `status:'none'`（合法答案，不重试）；全部尝试都被形式约束拦下 ⇒ `status:'blocked'`（逐条给 blockedAt）。
 * 回复不是 JSON／缺 `claim` 键 ⇒ 抛（口径错与「断言不合格」不是一回事，混在一起就看不见了）。
 */
export declare function recommendClaim(deps: RecommendDeps): Promise<RecommendReading>;
