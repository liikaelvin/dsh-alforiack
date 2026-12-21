/**
 * core/expectation-relapse.ts —— 〔H233·单C〕**期待落空**（跨轮）
 *
 * 出处（H233 简报逐字）：「写 `app/src/core/expectation-relapse.ts`：给定 `expectations[]` ＋ 当前轮时间，
 * 判定每条期待是否**落空**（判据自定但必须可解释、可复现、无随机）；输出 `{ relationPush: { d_distance,
 * d_acceptance, d_fear } }`（落空 ⇒ 疏离↑、接纳↓、惧↑）」；「**不接 pipeline**（只出模块＋自检脚本＋3 条样例）」。
 *
 * ## 期待是什么（不新造口径）
 * `subconscious/event-segmenter.ts`：事件没见到「合」就被关掉 ⇒ 生成一条 `Expectation`（`at`＝该事件末句时刻）。
 * 所以「期待」＝**一句还没等到回应的启**。切分器只负责「产生」，**没有**任何东西判它后来有没有等到；
 * 本件补的就是这一步。
 *
 * ## 判据（三道，逐条只在上一道不命中时才算；全部是确定性算术）
 * 1. **被顶掉（`superseded`）**：同一 `topicId`（非 `null`）在表里有 `at` 更晚的另一条期待
 *    ⇒ 这一条已经不是「还在等的那个」，记 `superseded`，**不推**（替换不是伤害）。
 * 2. **到期未合 ⇒ 落空（`relapsed`）**：期待自带一个**兑现窗口**（见 `WINDOW_TABLE`，按原文时间词取；
 *    一条文本命中多个定时词时取**最晚**那个＝这条期待最晚该兑现的时点，例：「明天…不认今晚的话」里的
 *    「今晚」是内容、兑现时点是「明天」；只有远期词 ⇒ 无期限；一个都没有 ⇒ 默认 1 小时）。
 *    `now − at > 窗口` ⇒ 落空。窗口只由**期待原文**决定，不读时钟、不看句子内容，所以同一条期待在任何
 *    两次运行里得到同一个窗口。
 * 3. **其余 ⇒ `pending`**（还没到期；远期词 ⇒ 只要没被顶掉就一直 `pending`，本件不发明期限）。
 *
 * 「可解释」的落点：每条判定都带 `reason` 一句人话 ＋ `windowSeconds`／`waitedSeconds`／`ratio` 三个数，
 * 拿这几个数能手工复算出同一个结论；本件**不判兑现**（「合」句是否真的出现由事件层管，见文末「不做什么」）。
 *
 * ## 数值（全部**团队保底·待所有者裁**，只此一处）
 * - 落空基准推动量：疏离 `+0.10`／接纳 `−0.12`／惧 `+0.06`（依据：简报「落空 ⇒ 疏离↑、接纳↓、惧↑」；
 *   三者幅度不等是因为「不再靠近」比「害怕」更直接由落空导致，惧要经由「下次还会不会这样」才来）。
 * - 超期倍数 `1.0 / 1.25 / 1.5`（ratio ≤2／≤4／>4）：等得越久越坐实，但一过点就满格会太陡。
 * - 强承诺（「一定／保证／答应／说好／发誓／务必」）再 `×1.2`：被明确许诺过的事落空，比模糊约定更重。
 * - 合计饱和：疏离 ≤ `0.60`、接纳 ≥ `−0.60`、惧 ≤ `0.45`（一轮里落空好几条也不许把关系一把推到底）。
 *
 * ## 纪律
 * 不读时钟（`now` 由调用方给）、不读文件、不取随机、不写全局状态；纯函数：同样入参 ⇒ 逐字同样的输出
 * （对象键顺序＝本文件字面顺序）。非法入参**抛错点名**，不按 0 顶、不静默去重。
 *
 * ## 不做什么（如实登记）
 * - **不接 pipeline**（简报逐字：只出模块）。
 * - **不判兑现**：本件拿不到「本轮有没有合上」，只判「等到期」。真要销账得由事件层把 `closed` 事件
 *   对回期待，那是接线那一步的事，不在本件里假装做到。
 * - **不改** `event-segmenter.ts`／`model.ts`／`emotion9/10`；不改任何 JSON 数值件。
 */
import type { Expectation } from './subconscious/model.js';
/** 关系向度推动量（落空 ⇒ 疏离↑、接纳↓、惧↑）。 */
export interface RelationPush {
    readonly d_distance: number;
    readonly d_acceptance: number;
    readonly d_fear: number;
}
/** 每条期待的判定。 */
export interface ExpectationVerdict {
    readonly id: string;
    readonly state: 'pending' | 'relapsed' | 'superseded';
    /** 兑现窗口（秒）；`null`＝远期词，不按时间判落空。 */
    readonly windowSeconds: number | null;
    /** `now − at`（秒；≥0）。 */
    readonly waitedSeconds: number;
    /** `waitedSeconds ÷ windowSeconds`；窗口为 `null` ⇒ `null`。 */
    readonly ratio: number | null;
    /** 原文是否带强承诺词（落空时 `×1.2`）。 */
    readonly strongPromise: boolean;
    /** 落空时的倍数（`pending`／`superseded` ⇒ `0`，即不推）。 */
    readonly weight: number;
    /** 一句人话，能照着复算。 */
    readonly reason: string;
    /** 这一条贡献的推动量（`pending`／`superseded` ⇒ 三个 0）。 */
    readonly push: RelationPush;
}
/** 本件入参。 */
export interface RelapseInput {
    readonly expectations: readonly Expectation[];
    /** 当前轮时刻（epoch 秒；与 `Expectation.at` 同一把尺）。 */
    readonly now: number;
}
/** 判定结果。 */
export interface RelapseResult {
    readonly relationPush: RelationPush;
    readonly verdicts: readonly ExpectationVerdict[];
    readonly counts: Readonly<{
        total: number;
        pending: number;
        relapsed: number;
        superseded: number;
    }>;
}
interface WindowRule {
    readonly keys: readonly string[];
    readonly seconds: number;
    readonly label: string;
}
/**
 * 定时窗口（**从短到长**排；一条文本命中多个时取**最大**那个＝最晚必须兑现的时点）。
 * 依据：这些是中文里能兑现的最短时距；再长就落进「远期词」。
 */
export declare const WINDOW_TABLE: readonly WindowRule[];
/**
 * 远期词：**没有兑现时点**（「回头」「改天」没说是哪一天）⇒ 窗口 `null`，不按时间判落空。
 * 不发明期限：给它拍一个「三天」就是把「没说」说成「说了」。
 */
export declare const OPEN_ENDED_KEYS: readonly string[];
/** 原文一个时间词都没有 ⇒ 默认窗口（团队保底：一次相处之内没合上就落空）。 */
export declare const DEFAULT_WINDOW_SECONDS = 3600;
/** 强承诺词（落空时再 `×1.2`）。 */
export declare const STRONG_PROMISE_KEYS: readonly string[];
/** 基准推动量（团队保底·待所有者裁；见文件头）。 */
export declare const BASE_PUSH: RelationPush;
/** 超期倍数分档（上界含）；`>4` ⇒ `WEIGHT_TIERS` 最后一项。 */
export declare const WEIGHT_TIERS: readonly (readonly [number, number])[];
/** 强承诺倍数。 */
export declare const STRONG_PROMISE_FACTOR = 1.2;
/** 合计饱和（一轮最多推到这儿）。 */
export declare const PUSH_CAPS: RelationPush;
/** 期待原文的时间词 ⇒ 兑现窗口（秒）；命中多个定时词取**最大**（最晚兑现时点）。
 * 远期词（且无定时词）⇒ `null`；都没有 ⇒ 默认窗口。 */
export declare function windowOf(text: string): {
    readonly seconds: number | null;
    readonly label: string;
};
/** 原文是否带强承诺词。 */
export declare function strongPromiseOf(text: string): boolean;
/** 超期倍数：ratio 落在哪一档（`ratio > 1` 才有倍数，调用点已保证）。 */
export declare function weightOf(ratio: number): number;
/**
 * 判定一批期待是否落空，并给出关系向度推动量。
 *
 * 纯函数：同样入参 ⇒ 逐字同样的输出（键顺序＝本文件字面顺序；`verdicts` 保持入参顺序）。
 */
export declare function judgeRelapse(input: RelapseInput): RelapseResult;
export {};
