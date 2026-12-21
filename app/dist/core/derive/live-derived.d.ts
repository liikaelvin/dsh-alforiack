/**
 * core/derive/live-derived.ts —— **s3 派生表的现算入口**（读侧不再从断面读派生表）
 *
 * ## 为什么有本件（断点 `x1-step-debug`，实跑取证）
 * 断面瘦身（`derive/slim.ts:DERIVED_SNAPSHOT_BLOCKS`）之后盘上没有派生块，而 `core/pipeline.ts` 的 s3
 * 仍**只吃调用方直通的 `derived.slots`**（一张派生表）⇒ 产品入口从不给 ⇒ `s3` 恒 `missing`
 * （`派生量槽位：derived.slots`）⇒ 组话 `app/src/core/reply.ts` 的 `derivedText` 抛「组话缺派生量」⇒ `/turn` 500。
 *
 * ## 本件的口径（**只改读取路径，不改任何数值**）
 * - **三量**（`emo_valence` 净值／`emo_ambivalence` 矛盾度／`emo_arousal` 唤醒）＝**本轮现算**，逐量调产品件
 *   （`numeric/vad.ts` 的 `mass`／`valenceOf`／`ambivalenceOf`／`arousalWithBaseline`，与
 *   `compile/derived-current.ts:vadRows`／`derivedThreeOfRound` 同一算式、同一登记 id、同一行形）；
 *   驱动＝本轮十维当前值，P/N 权重缺省＝`CONSTRUCTED_PN_WEIGHTS`（与 `vadRows` 同一把尺子），
 *   唤醒的负载／静息基线来自单一事实源 `app/data/vad-loads.json`（`core/numeric/vad-loads.ts:readVadLoads`）。
 *   逐量算的理由与 `numeric/emotion-round.ts` 同：「待定维只挡依赖它的量，其余照算」——算不出的那一行
 *   原样 `undetermined` ＋ `reason` 点名「由哪个输入算不出」＋ 登记 id（`vad.pn_weights`／`vad.arousal_loads`），
 *   **不按 0 顶、不拿旧式静息 0 顶、不静默跳过**。
 * - **其余行**（感情基础值 #1–#6／情绪静息值 #10–#19／依恋安全 #5×#6／未定参数 #20·#21·#29）**沿用**
 *   `deriveCurrentValues` 的口径，但**槽位源不代拟**：S4 的 29 槽随「按类查表」一起删除后，产品侧没有槽位
 *   来源 ⇒ 本件**空槽表**原样交给 `deriveCurrentValues`（那些行如实 `undetermined` 并点名「初值表缺 #N 槽」）。
 *   **不取带中点、不拿静息值冒充初值槽、不按 0 顶。**
 * - 调用方**显式给了 `slots`**（`body.pipeline.derived` 直通）⇒ 走 `deriveCurrentValues` 的**原路**，
 *   本件一个数都不改、也不覆盖（对照口保留）。
 *
 * ## 缺项纪律
 * - 十维当前值**整份缺** ⇒ 返回 `status:'missing'`（点名缺哪条派生量、由哪个输入算不出）——那一段没有上游，
 *   由调用方记 `missing`（与 `core/pipeline.ts` 的段契约一致，不按 0 顶）；
 * - 十维在、但某条派生量**算不出**（缺维／缺唤醒负载／缺静息基线）⇒ 该行 `undetermined` ＋ reason 点名缺的输入
 *   ＋ 登记 id（不改数、不硬上）；组话侧对**任何**未定行都抛（`core/reply.ts:derivedText`，单一口径「缺一即抛」，
 *   不再按登记表分「放行／抛」两支）。
 * - 负载／静息基线**数据件缺或坏** ⇒ `readVadLoads` 原样抛（缺文件不补默认值）。
 */
import { type VadLoads } from '../numeric/vad-loads.js';
import { type DerivedCurrentRow, type DerivedInputs, type DerivedSlot } from '../compile/derived-current.js';
/** 现算入参：本轮十维当前值（唯一驱动）＋可选直通槽位＋可选 VAD 输入（权重／负载／静息基线）。 */
export interface LiveDerivedInput {
    /** 本轮十维当前值（`emotion.current` 或状态文件的 `emotion`）；缺 ⇒ `status:'missing'`。 */
    readonly values?: Readonly<Record<string, number>> | undefined;
    /** 直通槽位（给了 ⇒ 走 `deriveCurrentValues` 原路，不覆盖）。 */
    readonly slots?: readonly DerivedSlot[];
    /** 派生输入（`derived.inputs`：VAD 权重／负载／静息基线；表达选项）。缺的负载／基线才读数据件。 */
    readonly inputs?: DerivedInputs;
}
/** 现算结果：一张表（`rows`）或「上游整份缺」（`missing`，逐条点名）。 */
export type LiveDerivedResult = {
    readonly status: 'rows';
    readonly rows: readonly DerivedCurrentRow[];
    readonly source: string;
} | {
    readonly status: 'missing';
    readonly missing: readonly string[];
};
/** 现算依赖（只给自测换数据源；缺省＝产品单一事实源 `app/data/vad-loads.json`）。 */
export interface LiveDerivedDeps {
    /** VAD 负载／唤醒静息基线的读入口（缺省 `readVadLoads`；注入即零读盘）。 */
    readonly readVad?: () => VadLoads;
}
/**
 * **现算 s3 派生表**：见文件头注。
 * 同一份入参必得逐字同输出（除缺省读数据件外无 I/O；`deps.readVad` 可注入）。
 */
export declare function derivedRowsLive(input: LiveDerivedInput, deps?: LiveDerivedDeps): LiveDerivedResult;
