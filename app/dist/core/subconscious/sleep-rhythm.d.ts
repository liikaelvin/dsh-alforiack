/**
 * core/subconscious/sleep-rhythm.ts —— H92·sl「睡眠节律」：浅睡 → 深睡 → 浅睡 ＋ 长睡眠判据
 *
 * ## 口径出处（不新造；本件一个数值都不带）
 * - `team/spec-memory-revision-01.md` §6：「引入生物节律后，**用睡眠代替日切**。确认一次**长睡眠**后，
 *   当天的记忆干两件事：清理和整理浓缩。」——「长睡眠」是一个**要确认的事实**，本件只回答「算不算」。
 * - `team/spec-clarity.md` §4 L80 逐字：「**未定**：两个时长各是多少（定值阶段）」⇒
 *   「一段睡眠有多长算长睡眠」**文档未载**；同件只给形状（§3 六档、§4 双向保底），不给秒数。
 * - 批简报（本卡）：「节律（浅睡→深睡→浅睡）＋长睡眠结算」——**段表（浅／深／浅各多长）与长睡眠判据秒数
 *   一个都不落**，必由调用方注入；缺项／非法 ⇒ **抛并点名**（体例同 `numeric/undetermined.ts` L5–L11
 *   与 `numeric/awareness.ts` 的 `AWARENESS_PENDING` 登记）。
 *
 * ## 纪律
 * - **零时钟／零 fs／零模型**：不读 `Date.now()`、不读环境、不取随机、不写盘、不调模型；
 * - **零数值**：本件出现的数只有调用方给的秒数与 `0`（下界）；
 * - **纯函数**：同输入逐字同输出，入参不改，返回冻结对象；
 * - **不静默**：缺注入／非有限数／非正数／负数一律抛（`[subconscious] …`），不兜底、不补默认值。
 *
 * ## 本件不做
 * - 不判「她此刻睡着还是醒着」——那是觉醒度（`numeric/awareness.ts`）与入睡判定（`core/hibernate.ts`）的事；
 * - 不读钟算「睡了多久」：`asleepSeconds` 由调用方给（本件不知道睡眠从哪一刻开始）；
 * - 不决定「睡得够不够长」以外的任何后果：结算在 `./sleep-settle.ts`。
 *
 * ## 团队构造·可调（设计件未给，逐条标出，供核验方复核／所有者裁）
 * 1. **段序固定为 浅 → 深 → 浅**（简报原话），故段表只有三个时长；不接受任意长度段序列。
 * 2. **超过段表总长 ⇒ 停在末段（浅睡）**：表里没有「是否循环」的依据，本件**不循环**、也不外推新段。
 * 3. **边界归属**：`elapsed === 浅睡1段长` ⇒ 进深睡（左闭右开）；`elapsed === 总长` ⇒ 仍算后段浅睡。
 */
/** 睡眠段（简报原话三段里的两种形态）。 */
export declare const SLEEP_SEGMENTS: readonly ["light", "deep"];
export type SleepSegment = (typeof SLEEP_SEGMENTS)[number];
/**
 * 一段睡眠的三段时长（秒）：浅睡 → 深睡 → 浅睡。
 * **三个数文档未载**（`spec-clarity.md` L80「两个时长各是多少未定」；段表更未载）⇒ 必注入。
 */
export interface SleepSegmentTable {
    /** 前段浅睡的时长（秒，> 0）。 */
    readonly lightBeforeDeepSeconds: number;
    /** 深睡的时长（秒，> 0）。 */
    readonly deepSeconds: number;
    /** 后段浅睡的时长（秒，> 0）。 */
    readonly lightAfterDeepSeconds: number;
}
/** 节律注入（段表 ＋ 长睡眠判据秒数；两格都必填，缺 ⇒ 抛）。 */
export interface SleepRhythmParams {
    readonly segments: SleepSegmentTable;
    /** 「长睡眠」判据：本次睡眠已过秒数 ≥ 它 ⇒ 算一次长睡眠（**秒数文档未载**）。 */
    readonly longSleepSeconds: number;
}
/** 待定项登记（只有 id／原因／出处／注入形式；**一个数值都不落**）。 */
export interface SleepPendingSpec {
    readonly id: string;
    readonly name: string;
    readonly reason: string;
    readonly source: string;
    readonly injectedAs: string;
}
/** 节律的两条待定项（集中一处；体例同 `numeric/awareness.ts:AWARENESS_PENDING`）。 */
export declare const SLEEP_RHYTHM_PENDING: readonly SleepPendingSpec[];
/** 待定项 id 全集（外部对账用）。 */
export declare const SLEEP_RHYTHM_PENDING_IDS: readonly string[];
/** 按 id 取登记项；取不到 ⇒ 抛（防止代码里出现**未登记**的「未定」来源）。 */
export declare function sleepPendingSpec(id: string): SleepPendingSpec;
/** 断言段表：三个键齐、皆正有限数。缺项 ⇒ 点名 `sleep.segment_table`。 */
export declare function assertSleepSegmentTable(value: unknown): asserts value is SleepSegmentTable;
/** 断言节律注入：段表 ＋ 长睡眠判据秒数；缺哪一格就**点名哪一格**（先点名，再查多键）。 */
export declare function assertSleepRhythmParams(value: unknown): asserts value is SleepRhythmParams;
/** 断言「本次睡眠已过秒数」：有限数、非负（`0`＝刚躺下，合法）。 */
export declare function assertAsleepSeconds(value: unknown, where?: string): number;
/**
 * **此刻在睡眠的哪一段**（浅睡 → 深睡 → 浅睡；边界左闭右开，超过总长停在末段）。
 *
 * 纯函数：不读时钟（`elapsedSeconds` 由调用方给「本次睡眠已过多少秒」）。
 */
export declare function sleepSegmentAt(elapsedSeconds: number, segments: SleepSegmentTable): SleepSegment;
/** **算不算一次长睡眠**：`elapsedSeconds ≥ longSleepSeconds`（判据秒数必注入）。 */
export declare function isLongSleep(elapsedSeconds: number, longSleepSeconds: number): boolean;
/** 一次节律读数（段 ＋ 是否长睡眠；外部仪器可逐项复算）。 */
export interface SleepRhythmRead {
    readonly elapsedSeconds: number;
    readonly segment: SleepSegment;
    readonly longSleep: boolean;
    /** 判据秒数（原样回交，便于对账；不是本件自定的数）。 */
    readonly longSleepSeconds: number;
}
/** 一次算完（段＋判据）：`sleepSettle` 的入口用的就是这一支，不另写第二份判定。 */
export declare function sleepRhythmOf(elapsedSeconds: number, params: SleepRhythmParams): SleepRhythmRead;
