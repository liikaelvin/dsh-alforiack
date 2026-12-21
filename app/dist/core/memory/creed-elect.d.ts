/**
 * core/memory/creed-elect.ts —— 〔H316〕**选举：把该桩下的历史事实逐条投票（模型口注入，一次批量）**
 *
 * ## 口径
 * `team/spec-creed-induction.md` §二③「把**该桩下的历史事实**逐条投票：支持／反对／无关。征兆那一段也在其中，
 * 只算一票」——所以本件的输入是**该桩下的全部事实**（含征兆那段），不是只有征兆那段：
 * ```
 * 推荐只读征兆那一段（creed-recommend.ts）
 * 选举才读历史（本件）
 * ```
 * 一次调用批量出票（`"votes":[{"id","vote"}…]`），**每条事实都得给票**（规格逐字「必须每条都给」）。
 *
 * ## 票面与校验
 * ```
 * 支持 / 反对 / 无关   —— 三个票面（逐字取自规格）
 * 规律 / 某一次的事     —— 普适性（H317 追加：同一句断言说的是规律，还是某一次的事）
 * ① 每条事实恰好一票：漏一条、给两条、id 不在输入里 ⇒ 不合格
 * ② 票面只能是上面三个词（同义写法不归一，免得「赞同」这类自造票面悄悄通过）
 * ③ id 照抄事实编号：本件按输入顺序给每条事实编号 `f1…fn`，模型回的 id 必须落在其中
 * ④ 普适性字段 `generality` 每次回复都带，取值照抄「规律／某一次的事」；缺字段或取值非法 ⇒ 不合格
 * ```
 * 不合格 ⇒ 把不合格项原文写回下一次提示词（总次数 ≤ `params.maxAttempts`）；仍不合格 ⇒ **抛**并点名。
 * 为什么不静默当「无关」：选举是立不立信念的唯一判据，把错票洗成「无关」＝让一条信念凭错票立起来。
 * 普适性同理：它决定这条 creed 立不立（`creed-store.ts:applyElection`），洗成「规律」＝让一次具体的事冒充断言。
 *
 * ## 口径（H317 追加的「普适性」，逐条）
 * ```
 * 规律      ＝ 能复现、不依赖某一次的具体情形
 * 某一次的事 ＝ 指得出具体那一次
 * 它与逐票票面在**同一次调用**里落地（提示词加一问、输出加一个字段），不新增调用轮次。
 * ```
 *
 * ## 纪律
 * - 纯函数＋注入：不读文件／环境／时钟／随机；提示词正文与参数由调用方给。
 * - 计票不在这里：本件只交票（`votes`）；支持／反对的计数与落库归 `creed-store.ts`（§四「计票与落库」）。
 */
/** 三个票面（规格逐字）。 */
export declare const CREED_VOTES: readonly ["支持", "反对", "无关"];
export type CreedVoteKind = (typeof CREED_VOTES)[number];
/** 一条待投票的事实（`entryId` 是话题库里条目的派生键，见 `topic-store.ts:entryIdOf`）。 */
export interface ElectFact {
    readonly entryId: string;
    readonly summary: string;
    readonly at: number;
}
/** 一票。 */
export interface CreedVote {
    readonly id: string;
    readonly vote: CreedVoteKind;
}
/**
 * 〔H317〕普适性的两个取值（逐字）：
 * ```
 * 规律      ＝ 能复现、不依赖某一次的具体情形
 * 某一次的事 ＝ 指得出具体那一次
 * ```
 * 它判的是**断言本身**（不是某条事实），所以每次选举只出一个值，与逐票票面同一次调用返回。
 */
export declare const CREED_GENERALITIES: readonly ["规律", "某一次的事"];
export type CreedGenerality = (typeof CREED_GENERALITIES)[number];
/** 选举的可调参数（`app/data/creed.json:params.elect`）。 */
export interface ElectParams {
    readonly maxTokens: number;
    readonly temperature: number;
    readonly reasoningEffort: string;
    readonly maxAttempts: number;
    readonly promptVersion: string;
}
/** 选举的注入项（**核心不读文件、不发请求**）。 */
export interface ElectDeps {
    readonly askModel: (request: {
        readonly stage: 'elect';
        readonly prompt: string;
        readonly promptVersion: string;
        readonly maxTokens: number;
        readonly temperature: number;
        readonly reasoningEffort: string;
        readonly attempt: number;
    }) => Promise<string> | string;
    /** `prompts/creed-elect.v1.md` 正文（逐字）。 */
    readonly promptBody: string;
    readonly peg: string;
    /** 待选的断言（推荐出来的那一句）。 */
    readonly claim: string;
    /** 该桩下的全部事实（含征兆那段；顺序即票面编号顺序）。 */
    readonly facts: readonly ElectFact[];
    readonly params: ElectParams;
}
/** 选举的读数。 */
export interface ElectReading {
    readonly votes: readonly CreedVote[];
    /** 断言本身的普适性判定（`规律` 才可能立住；`某一次的事` ⇒ 记「一次猜想」）。 */
    readonly generality: CreedGenerality;
    readonly attempts: number;
    /** 每次尝试的模型原文（留档）。 */
    readonly raw: readonly string[];
}
/** 事实的票面编号（`f1…fn`；模型照抄它，别去猜 entryId 的格式）。 */
export declare function factLabelOf(index: number): string;
/** 拼选举提示词：正文 ＋ 断言 ＋ 逐条事实（编号＋摘要）。 */
export declare function buildElectPrompt(deps: {
    readonly promptBody: string;
    readonly peg: string;
    readonly claim: string;
    readonly facts: readonly ElectFact[];
    readonly errors: readonly string[];
}): string;
/**
 * **校验普适性**（纯函数）：`generality` 必须存在且逐字取自 `规律／某一次的事`。
 * 返回 `{ ok, generality, errors }`——缺字段与取值非法分开点名（各自的补法不同）。
 */
export declare function validateGenerality(raw: unknown): {
    readonly ok: boolean;
    readonly generality: CreedGenerality | null;
    readonly errors: readonly string[];
};
/**
 * **校验票面**（纯函数）：每条事实恰好一票、票面取自三个词、id 落在输入编号里。
 * 返回 `{ ok, votes, errors }`——`votes` 按事实顺序排好（与输入同序），`errors` 是逐条不合格原文。
 */
export declare function validateVotes(rawVotes: readonly unknown[], facts: readonly ElectFact[]): {
    readonly ok: boolean;
    readonly votes: readonly CreedVote[];
    readonly errors: readonly string[];
};
/**
 * **选举**（纯函数＋注入）：拼提示词 → `askModel`（一次批量）→ 解析 → 校验 → 不合格带错重下（≤`maxAttempts`）。
 *
 * @throws 参数缺失／回复不是 JSON／全部尝试都过不了校验 —— 抛并点名（不静默当「无关」）。
 */
export declare function electClaim(deps: ElectDeps): Promise<ElectReading>;
