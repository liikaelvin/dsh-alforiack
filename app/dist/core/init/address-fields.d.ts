/**
 * core/init/address-fields.ts —— 〔R56〕**两栏归属**：「TA是你的什么人」进档案，「你是TA的什么人」进认知层
 *
 * 依据：`team/spec-address-frame.md`（v2）§五「两栏的归属（不变）」：
 * ```
 * TA是你的什么人    档案（关系锚点）—— 她把他定位成什么
 * 你是TA的什么人    认知层（她的认知）—— 形如「他认为我是女仆」；可被推翻，不进心云、不进桩
 * ```
 *
 * ## 本件只做三件（不建库、不给清单、不做越界检查）
 * ① `readAddressFields`：把调用方给的两栏**校验成形状**（两侧都可空；前者标签式 ≤3 条；空串当没填，不留空条）；
 * ② `cognitionEntryOf`：后者 ⇒ **认知层的一条**（`text` 形如「他认为我是女仆」，`mutability:'stance'` ⇒ 一念可改）；
 * ③ `iAmWhoOfCognitionText`：从那条认知的 `text` 反取回那个词（表达层渲染关系句用它，**不从档案读**）。
 *
 * 纪律：
 * - **它不是称呼库**：没有候选词表、没有阈值、没有 requires；只有「归属」这一件事；
 * - 数字／`emo_` 一类注入脏字 ⇒ 抛（提示词不许带数字与维名；本件不替调用方改写）；
 * - 纯函数：无 I/O、无时钟、无随机。
 */
/** 两栏的**已校验**形状（都 trim 过；空数组／`null` ＝ 这一侧没填）。 */
export interface AddressFields {
    /** 「TA是你的什么人」——进档案。 */
    readonly taIsWho: readonly string[];
    /** 「你是TA的什么人」——进认知层；`null` ＝ 没填。 */
    readonly iAmWho: string | null;
}
/** 认知层条目的 id 前缀（作用：认得出「这条是 R56 建档时写的那一栏」，不是靠文案猜）。 */
export declare const IAM_WHO_ENTRY_PREFIX = "cog-r56-iam-who-";
/** 认知层条目原文的固定句式（spec §五逐字：「形如『他认为我是女仆』」）。 */
export declare const IAM_WHO_SENTENCE = "\u4ED6\u8BA4\u4E3A\u6211\u662F";
/**
 * 读两栏（**都可空**；`undefined`／`null`／空串／空数组一律当没填，不编默认值）。
 * 键名：`taIsWho`（「TA是你的什么人」）、`iAmWho`（「你是TA的什么人」）。
 */
export declare function readAddressFields(raw: unknown): AddressFields;
/** 认知层条目（`CognitionStatement` 的形状；`mutability:'stance'` ＝一念可改、可被推翻）。 */
export interface IAmWhoEntry {
    readonly id: string;
    readonly text: string;
    readonly mutability: 'stance';
    readonly basis: readonly string[];
}
/** 稳定 id（同一句话重跑 ⇒ 同一条 ⇒ 幂等）：`cog-r56-iam-who-<文本的 12 位十六进制>`。 */
export declare function iAmWhoEntryId(iAmWho: string): string;
/**
 * 「你是TA的什么人」⇒ **认知层的一条**：`text` ＝「他认为我是女仆」（spec §五逐字句式）。
 * 没填 ⇒ `null`（**不写空条目**；也不写占位）。
 */
export declare function cognitionEntryOf(fields: AddressFields): IAmWhoEntry | null;
/** 从认知层条目的 `text` 反取回那个词（「他认为我是女仆」⇒「女仆」）；句式不符 ⇒ `null`（不猜）。 */
export declare function iAmWhoOfCognitionText(text: string): string | null;
