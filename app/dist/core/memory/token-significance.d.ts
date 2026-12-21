/**
 * core/memory/token-significance.ts —— **显著性只分档、不给数值**（H102）
 *
 * ## 口径出处（逐条，不新造）
 * - `team/spec-token-groups.md:37-41`：每个 token 有一个「多容易被注意到」的权重，个性化在这里；
 * - **本轮所有者裁定**（派发简报逐字，`team/**` 未载 ⇒ 文档未载，见 `app/reports/h102-lexicon-two-tier.md`）：
 *   「显著性只分档不给数值：虚词无／实词低／关键帧中高／赋义最高」。
 *
 * ## 与 H100 的关系（不碰旧件、不破旧门）
 * H100 的词元条目里有 `salience: number | null`，且 `assertTokenLexicon` 见非 `null` 直接抛
 * （`token-lexicon.ts:114-121`，判据件 `h100-token-check.mjs:177-190` A4）。本轮裁定要求「只分档」，
 * 若把该字段改成档位就会把 H100 的 A4 打成假绿 ⇒ **本件另立并列表**（`form → tier`），
 * `token-lexicon.ts` 一字不改；「显著性数值来源」仍为 pending（`mem.token_salience_source`）。
 *
 * ## 数值纪律
 * - 档位是**四个字符串**，不是数。`assertTier` 见数（`0.5`／`3`）即抛并点名。
 * - `SALIENCE_TIER_ORDER` **只作序**（`tierRank` 返回下标 0–3），**不是分值**；
 *   本件**不建**「档→数值」换算，也不引用 `team/SPEC.md:45` 的 SP-18 五档（未决项，见报告）。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；不 import `node:fs`；不写盘；入参不动；返回冻结新对象。
 * - **不静默**：形状不合／档位不是那四个字符串／词形重复 ⇒ 抛并点名，不兜底、不猜档。
 */
/** 四档（**枚举**；顺序即「从低到高」，见 `SALIENCE_TIER_ORDER`）。 */
export declare const SALIENCE_TIERS: readonly ["none", "low", "keyframe", "assigned"];
/** 档位类型：只可能是这四个字符串（数字在类型层与运行层都不收）。 */
export type SalienceTier = (typeof SALIENCE_TIERS)[number];
/** 档位的中文名（用者观感；不参与任何计算）。 */
export declare const SALIENCE_TIER_LABELS: Readonly<Record<SalienceTier, string>>;
/** 档位语义（本轮裁定逐字；只描述顺序高低，不给数值）。 */
export declare const SALIENCE_TIER_SEMANTICS: Readonly<Record<SalienceTier, string>>;
/**
 * 档位序（**只作序**）：`none < low < keyframe < assigned`。
 * 不是分值表——本件不提供 `tier → 0–1` 的换算（那是配额，归所有者）。
 */
export declare const SALIENCE_TIER_ORDER: readonly SalienceTier[];
/** 本件的口径元数据（供核验方对账；不含任何自定数值）。 */
export declare const SIGNIFICANCE_RULE: Readonly<{
    id: "mem.token_significance_tier";
    /** 档位是枚举，不是数（本轮裁定）。 */
    kind: "enum";
    tiers: readonly ["none", "low", "keyframe", "assigned"];
    /** 数值换算：本件**不给**（未决项见报告「未决」节）。 */
    numericMapping: null;
    /** 未载项（如实登记，不由本件代填）。 */
    pending: readonly ["mem.token_salience_source", "mem.token_tier_numeric_mapping"];
}>;
/** 断言一个值确实是**档位**：只认四个字符串，数一律抛并点名。 */
export declare function assertTier(value: unknown): asserts value is SalienceTier;
/** 档位的**序**（0–3；只用于比较高低，不参与加权、不做换算）。 */
export declare function tierRank(tier: SalienceTier): number;
/** 两档取较高者（序高者胜；同档原样返回）。 */
export declare function higherTier(a: SalienceTier, b: SalienceTier): SalienceTier;
/** 一条档位登记（`form → tier`），两个键就是全部字段。 */
export interface SalienceRecord {
    readonly form: string;
    readonly tier: SalienceTier;
}
/** 档位表＝登记序列（顺序＝登记序；同词形只许一条）。 */
export interface SalienceTable {
    readonly records: readonly SalienceRecord[];
}
/** 断言一个值确实是**档位表**：键集齐、词形非空且不重复、档位 ∈ 四字符串。 */
export declare function assertSalienceTable(value: unknown): asserts value is SalienceTable;
/** 建档位表（词形重复／档位非法 ⇒ 抛并点名）。 */
export declare function makeSalienceTable(records: readonly SalienceRecord[]): SalienceTable;
export declare function tierOf(table: SalienceTable, form: string): SalienceTier | undefined;
