/**
 * core/memory/field-hosts.ts —— 记忆碎片九字段在**存储记录**上的宿主投影（资产 `记忆系统.md` L207–216 ＋ L227–229）
 *
 * ## 出处（原样句）
 * - L203「每条记忆以**记忆碎片**(Memory Fragment)形式存储:」；L207–216 表行共 10 行（见 `schema.ts` 的照录与「九 vs 十」计数口径说明）。
 * - L227「**一个在存储侧,一个在输入侧。**」；L228–229「原设计只写了情感强度,**重要性从未进入记忆**——／而它恰恰是"值不值得记"的判据。**现在补上。**」
 * - 判定出处：`design-code-memory.md` 表行「存储九个字段…**部分**」；`design-code-pending-master.md` MEM 片
 *   `L204~L215︱P｜存储九个字段…`。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前：`schema.ts` 只有**字段名表**（字段⇄资产行号），`field-contract.ts` 只判「调用方**申报**的字段名集合」——
 *   两者都答不了「**这一条实际存储记录**上有哪些字段的宿主」。于是「缺哪几个字段」只能靠人读注释，
 *   代码里没有一处能把「表里要求的字段」与「记录上真有的键」对上。
 * 现在：`FIELD_HOSTS` 逐行投影（字段名 → 记录键），`judgeFragmentHosts()` 对**一条实际记录**给出
 *   「有宿主且有值／有宿主但本条未带／**根本没有宿主**」三态。第三态＝**缺口**，如实列名，**不悄悄补位**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：字段名一律取自 `schema.ts`（其源头＝资产 L207–216）；`hostKey` 只是记录上的键名。
 *
 * ## 缺口（本文件不填、只登记）
 * `情感标签`／`情感强度`／`遗忘度`／`巩固级别` 四项在**存储记录上没有键**：记录形状在 `app/src/types/memory.ts`
 * （`MemoryEntry`），**不在本单写域** ⇒ 加字段宿主＝改该件，属**越界**。本文件把这条缺口变成机检读数
 * （`missingHosts` 恰这四项），不另立影子表（影子表会造「两处真相」）。
 */
/** 一个字段在存储记录上的宿主。 */
export interface FieldHost {
    /** 字段名（资产 L207–216 表首列原样字面）。 */
    readonly field: string;
    /** 记录上的键名；`null` ＝ **该字段在存储侧没有宿主**（缺口）。 */
    readonly hostKey: string | null;
    /** 无宿主的**具体原因**（有宿主时必须为 `null`；不许两者皆空 === 沉默）。 */
    readonly missingHostReason: string | null;
}
/** 依据声明（随产出报出）。 */
export declare const FRAGMENT_HOST_CONTRACT_NOTE = "\u5B57\u6BB5\u5BBF\u4E3B\u6295\u5F71:schema.ts \u7684\u5B57\u6BB5\u8868(\u6E90\uFF1D\u8BB0\u5FC6\u7CFB\u7EDF L207\u2013216)\u9010\u884C\u5BF9\u5230\u5B58\u50A8\u8BB0\u5F55\u7684\u952E;\u65E0\u5BBF\u4E3B\uFF1D\u8D44\u4EA7\u8981\u6C42\u7684\u5B57\u6BB5\u5728\u5B58\u50A8\u4FA7\u6CA1\u6709\u952E(\u7F3A\u53E3\u5982\u5B9E\u5217\u540D);\u5206\u5217\u53E3\u5F84\u89C1 L227\u300C\u4E00\u4E2A\u5728\u5B58\u50A8\u4FA7,\u4E00\u4E2A\u5728\u8F93\u5165\u4FA7\u300D";
/**
 * **九字段宿主投影表**（顺序＝`schema.ts` 的行序；不得增删行、不得改字段名）。
 *
 * ⚠️ `hostKey` 只在**有宿主**时给；`missingHostReason` 只在**无宿主**时给 —— 二者互斥（`assertFieldHostTable` 判）。
 */
export declare const FIELD_HOSTS: readonly FieldHost[];
/**
 * 校验投影表与 `schema.ts` 的字段表**对齐**：
 * - 字段名**同序同集合**（少一行／多一行／改名／重复 ⇒ 抛错）；
 * - 有宿主 ⇒ `hostKey` 非空串且 `missingHostReason` 为 `null`；
 * - 无宿主 ⇒ `missingHostReason` 非空（**不许沉默地空着**）。
 */
export declare function assertFieldHostTable(rows?: readonly FieldHost[]): void;
/** 一条**实际存储记录**的宿主判定（三态分列，不合并）。 */
export interface FragmentHostReport {
    /** 有宿主、且本条**带值**的字段。 */
    readonly hosted: readonly {
        readonly field: string;
        readonly hostKey: string;
        readonly hasValue: boolean;
    }[];
    /** **根本没有宿主**的字段名（＝缺口，如实列名）。 */
    readonly missingHosts: readonly string[];
    /** 有宿主但**本条未带值**的字段名（≠ 没有宿主；不按「已带」处理）。 */
    readonly hostedWithoutValue: readonly string[];
    readonly contractNote: string;
}
/**
 * 判定一条存储记录带了哪些字段。
 * - 未知字段行（表外）由 `schema.ts` 的同一张表兜底：本函数只读 `FIELD_HOSTS`（已与 `schema.ts` 对齐）；
 * - 值为 `undefined`／`null` ⇒ **算「未带值」**（不按 0／空串顶）。
 */
export declare function judgeFragmentHosts(record: Readonly<Record<string, unknown>>): FragmentHostReport;
