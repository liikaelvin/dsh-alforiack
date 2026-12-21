/**
 * core/absence/activity-days.ts —— **活动日账本**（缺勤判定的抗清理底座）
 *
 * ## 为什么有这一件
 * 缺勤判定看的三处来源（轮档 `turns/`、`chat-log`、`memory.json:entries[]`）**都会被保留策略删**：
 * `TURN_RETENTION` 删旧轮档、`CHAT_LOG_MAX_LINES` 截断聊天记录。于是「有事件但记录已被删的那天」
 * 在扫描时看起来是零事件 ⇒ 被误判成缺勤。本件是一份**只增不删**的日级摘要：某天有过事件就一直记着，
 * 与那些会被清理的原档脱钩。判定时「账本里有这一天」等价于「这一天有事件」。
 *
 * ## 口径
 * - 单位仍是**整日历日**（日键由 `core/refresh.ts:dayKeyAt` 给，本件不另发明切点）；
 * - 一条 = 一天：`firstAt`／`lastAt`（该日最早／最晚一次事件的 epoch 秒）；
 * - **只增不减**：合并只补新日子、只把 `lastAt` 往后推，从不删旧日、从不清零（清理策略管不到它）；
 * - 幂等：同一天反复记，结果逐位相同；
 * - 不记「她做了什么」、不记次数（重复记同一批事件会把次数记假，故不设次数字段）。
 *
 * ## 不做
 * 本件是纯函数（零 I/O）。读盘／落盘在 `adapters/absence-activity-days-wire.ts`。
 */
/** 账本文件的 schema（与适配侧的读写口共用同一个字面）。 */
export declare const ACTIVITY_DAYS_SCHEMA = "absence-activity-days/1";
/** 一天的活动摘要（epoch 秒）。 */
export interface ActivityDay {
    readonly firstAt: number;
    readonly lastAt: number;
}
/** 账本：日键 → 摘要（日键为 `YYYY-MM-DD`，与 `core/refresh.ts:dayKeyAt` 同形）。 */
export interface ActivityDayLedger {
    readonly schema: typeof ACTIVITY_DAYS_SCHEMA;
    readonly days: Readonly<Record<string, ActivityDay>>;
}
/** 空账本。 */
export declare function emptyActivityDays(): ActivityDayLedger;
/**
 * 解析盘上的账本（容忍脏数据：坏日子丢、记进 `problems`；**不抛**——账本坏不该把门关死）。
 * 非对象／schema 不认识 ⇒ 返回空账本 ＋ 一条 problem（调用方决定要不要覆盖写）。
 */
export declare function parseActivityDays(raw: unknown): {
    readonly ledger: ActivityDayLedger;
    readonly problems: readonly string[];
};
/**
 * 记一天（幂等、只增不减 ⇒ 回新账本，不改入参）。
 * @throws `dayKey` 形状不对／`at` 不是有限数 ⇒ 抛（调用方给错就当场知道，不猜）
 */
export declare function noteActivityDay(ledger: ActivityDayLedger, input: {
    readonly dayKey: string;
    readonly at: number;
}): ActivityDayLedger;
/** 批量记（同一批里重复的日子按顺序合并；结果与顺序无关）。 */
export declare function noteActivityDays(ledger: ActivityDayLedger, inputs: readonly {
    readonly dayKey: string;
    readonly at: number;
}[]): ActivityDayLedger;
/** 这一天在账本里有没有（＝这一天有事件）。 */
export declare function isActiveDay(ledger: ActivityDayLedger, dayKey: string): boolean;
/** 账本里的全部日键（升序；判定用集合）。 */
export declare function activeDayKeys(ledger: ActivityDayLedger): readonly string[];
/** 序列化（键升序、两空格缩进、结尾换行；与别的数据件同形，diff 才读得懂）。 */
export declare function activityDaysText(ledger: ActivityDayLedger): string;
