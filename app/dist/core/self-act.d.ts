/**
 * core/self-act.ts —— **自主行动**（触发器；她自己开的口，产出 `intent` 信号）
 *
 * ## 改口：从「自主行动」到「自主行动」（`team/DECISIONS-xinyun.md` #70 ②③④ 逐字）
 * > ② 自主开口　改名「自主行动」，是**触发器**，下辖两个行为：发消息（一天可多次）／
 * >    写日记（下午或晚上、每天最多一篇、模型确认材料足够才写）
 * >    时机＝按当天她的状态，**两条腿：情绪腿 ＋ 时间腿**（原设计有，逻辑已随触发器改写）
 * > ③ 空闲阈值　不要固定间隔（改由状态腿决定）
 * > ④ 消耗时间　所有触发器同等地位（不为她做的事单列规则）
 *
 * 两件事因此**分开**（别在一处混着读）：
 * - **时机**（本件）：两条腿 `max(时间腿, 情绪腿)` 过闸 ⇒ 到点了；**没有任何「距上次满 N 秒」的固定间隔门**
 *   （旧触发器那一格的 `minGapSeconds` 1800 已删——它就是把「固定间隔」写进门的那个东西）。
 * - **做什么**（`core/idle/behaviors.ts` ＋ `core/idle/cycle.ts`）：下辖 `message`／`diary` 两个行为，
 *   日记三条件（下午或晚上／每天最多一篇／材料足够才写），上限＝候选数。
 *
 * ## 口径来源（两条腿＝**已载**，不是「未载」）
 * - 原文：`team/spec-proactive.md` §1「两条腿（触发源）」——**①衰减腿（时间/遗忘驱动）**＋**②情绪腿（激发驱动）**，
 *   逐字「**两条腿并列**，任一条满足即可开口；**频率由“哪条腿”决定，不设统一标准**」；
 *   `#70②` 又写了一次「时机＝按当天她的状态，两条腿：情绪腿 ＋ 时间腿」。
 * - 实现：`core/proactive-rate.ts`（`主动表达率 = max(时间腿, 情绪腿)`，纯函数、时钟注入）；
 *   本件**不重写**那两条算式，只拿它的两个读数（`timeLeg`／`emoLeg`）与本件的矛盾张力一起判。
 * - §2「料必须从断面里指得出来，指不出不许开口」／§3「同一件事不许重复主动提」／
 *   §7「判断是纯函数、时钟注入、不读系统时间、不调模型」照旧。
 * - 冷却 10 分钟（`app/data/lifecycle-params.json` 的 `proactiveCooldownMinutes`）——它不是「固定间隔门」：
 *   间隔门判「到点没有」，冷却是「刚说完别立刻再说」。`#70③` 删的是前者。
 *
 * ## 本件做什么（只有判定，不执行）
 * 1. **两条腿**：`core/proactive-rate.ts` 的 `timeLeg`（最淡一条记忆的淡化度，越淡越高）与
 *    `emoLeg`（逐维 `|当前 − 静息| / (high − low)` 取最大，静息时恒 0）——本件**两条都算**（旧口径传 `memory: []`
 *    把时间腿摁成 0，那等于只有一条腿；B-33 改掉：`memory` 由调用方给，给了就真算）。
 * 2. **矛盾张力**：断面 `character.derived[config.tension.derivedKey]`（VAD 值域 `[0,1]`）。读不到即**抛**。
 * 3. **开口压力**＝`max(率, 矛盾张力)`；**过闸**＝`压力 > config.gate.threshold`（阈值复用
 *    `app/data/proactive-config.json` 的 `heartbeat.rateFallback.threshold`，本件不新增数值）。

 * 4. **冷却**：距上次 `intent`（`state.lastIntentAt`）不足 `proactiveCooldownMinutes` ⇒ 不开口。
 * 5. **同话题去重**：`state.topics` 里同一 `topicKey` 在 `topicRepeatWindowMinutes` 内出现过 ⇒ 该话题本拍不可用；
 *    候选话题全被窗口挡下 ⇒ 不开口（不换一个编出来的话题）。
 * 6. **料**：`topics` 由调用方从断面／记忆／张力维指认后传入（本件**不造料**、不排序：按调用方给的优先级取第一条可用）。
 *    空候选 ⇒ 不开口（§2「指不出就不许开口」）。
 *
 * ## 产出
 * `IntentDecision`：`initiate`／三项读数（压力／情绪偏离／张力）／`payload`（`intent` 信号的载荷，含 `who`、`topicKey`、
 * `dedupeKey`）／`nextState`（纯函数，**不落盘**：谁持久化由调用方定）。`intentEmitOf()` 把它折成一条**待入队请求**
 * （`id='intent'`，`trigger='self-act'`）；真正的入队与分派表登记在 `core/main.ts`（本批归 T8）。
 * ⚠️ `intent` 目前**不在** `core/events.ts` 的 `SIGNAL_IDS` 里（那 19 条是 A3 的段信号＋生命周期；T8 接入时须登记）。
 *
 * ## 数值纪律（RULES §0.1／§2）
 * 本文件**没有一处产品数值**：冷却分钟数、闸门阈值、静息值、值域上下界全部由配置／断面给，**本件不补默认值**；
 * 缺字段／非有限数／越值域 ⇒ **抛**（消息带字段路径与数据件名）。
 * **同话题窗口（`topicRepeatWindowMinutes`）在数据件里尚无条目**——`app/data/lifecycle-params.json` 本批只定了 5 个键
 * （`offlineHibernateDays`／`catchUpMaxDays`／`proactiveCooldownMinutes`／`diaryIdleMinutes`／`diaryBacklogMaxDays`），
 * 没有「同话题窗口」。按「不自定数值」，本件**不留默认值**：调用方必须显式传入（`selfActConfigOf` 缺它就抛）。
 * 这条**缺依据**在此明写，不代所有者定数。
 *
 * 判据脚本：`_tmp/t5/selftest.mjs`；报告：`app/reports/t5-self.md`。
 */
import type { Snapshot } from './snapshot.js';
import { type ProactiveAxes, type ProactiveRateConfig, type RateMemory } from './proactive-rate.js';
/** 小抄 `who`（本批硬口径：主动意识时 `speaker='她'`、`kind='role'`）。 */
export interface IntentWho {
    readonly speaker: string;
    readonly kind: 'role';
}
/** 主动意识的发言人（唯一常量；不是产品数值——它是**口径**，来自小抄）。 */
export declare const INTENT_WHO: IntentWho;
/** 一条「料」（话题）：调用方从断面／记忆里指认后给出；`source` 只留档，不参与判定。 */
export interface IntentTopic {
    /** 去重键（同话题＝同 key；跨拍稳定，不随措辞变）。 */
    readonly topicKey: string;
    /** 人读标签（进载荷，供提示词指认「提的是哪一件事」）。 */
    readonly topicLabel: string;
    readonly source: 'memory' | 'emotion' | 'tension' | string;
}
/** 一次开口的留痕（供下一拍的冷却与话题窗口；落在调用方的持久层，本件不写盘）。 */
export interface IntentTopicRecord {
    readonly topicKey: string;
    /** 开口时刻（epoch 秒）。 */
    readonly at: number;
}
/** 判定所需的历史：上次开口时刻 ＋ 已开口过的话题（时刻）。 */
export interface IntentState {
    readonly lastIntentAt: number | null;
    readonly topics: readonly IntentTopicRecord[];
}
/** 还没有任何开口记录的初态（不是业务默认值：`null`＝从未开口，空表＝没提过话题）。 */
export declare const EMPTY_INTENT_STATE: IntentState;
/** 判定配置：每一格都来自数据件／断面，本件不补默认值。 */
export interface SelfActConfig {
    /** `app/data/lifecycle-params.json` 的 `proactiveCooldownMinutes`（本批硬口径 10）。 */
    readonly proactiveCooldownMinutes: number;
    /** 同话题窗口（分钟）——**数据件里尚无此键，缺依据**，调用方必须显式给（见文件头「数值纪律」）。 */
    readonly topicRepeatWindowMinutes: number;
    /** 开口闸：复用 `app/data/proactive-config.json` 的 `heartbeat.rateFallback.threshold`（不新增数值）。 */
    readonly gate: {
        readonly threshold: number;
    };
    /** 矛盾张力取断面的哪个派生键（`emo_ambivalence` 或 `ambivalence`，由断面源决定）。 */
    readonly tension: {
        readonly derivedKey: string;
    };
    /** 两条腿的唯一口径（`core/proactive-rate.ts`）；本件取它的 `timeLeg` 与 `emoLeg`。 */
    readonly rate: ProactiveRateConfig;
}
/** 判定入参（时钟注入：`now` 由调用方给，本件不读系统时间）。 */
export interface IntentInput {
    readonly snapshot: IntentSnapshot;
    readonly topics: readonly IntentTopic[];
    readonly state?: IntentState | null;
    /** 此刻（epoch 秒）。 */
    readonly now: number;
    readonly config: SelfActConfig;
    /** 〔B-39〕四根人格轴（`core/proactive-rate.ts:ProactiveAxes`；缺 ⇒ 抛，不按 0.5 顶）。 */
    readonly axes: ProactiveAxes;
    /**
     * 记忆面（时间腿的输入；`RateMemory`＝`{id, initialActivation, lastMentionedAt, level, intensity}`）。
     * 不给 ⇒ 时间腿恒 0（＝「没有记忆可淡」这句事实）；给了就**真算**（B-33 起不再强行摁成 0）。
     */
    readonly memory?: readonly RateMemory[];
}
/** 断面里本件要看的两格：`character.emotion`／`character.emotionResting`／`character.derived`。 */
export interface IntentSnapshot {
    readonly character: Snapshot['character'] & {
        readonly emotionResting?: Readonly<Record<string, number>>;
    };
}
/** `intent` 信号的载荷（不透明载荷里唯一被本件保证的键集；T8 原样塞进 `enqueue({id:'intent', payload})`）。 */
export interface IntentSignalPayload {
    readonly kind: 'intent';
    readonly who: IntentWho;
    readonly topicKey: string;
    readonly topicLabel: string;
    readonly source: string;
    /** 开口时刻（epoch 秒）。 */
    readonly at: number;
    /** 三项读数：压力＝max(偏离, 张力)、构成压力的两条腿、当时的闸门阈值。 */
    readonly pressure: number;
    readonly emoDeviation: number;
    readonly tension: number;
    readonly gate: number;
    /** 防重键：同一窗口内同一话题恒定（窗口桶按 `topicRepeatWindowMinutes` 对齐）。 */
    readonly dedupeKey: string;
    readonly reason: string;
}
/** 判定结果（纯函数产出；`payload=null` ⇔ `initiate=false`）。 */
export interface IntentDecision {
    readonly initiate: boolean;
    readonly pressure: number;
    readonly emoDeviation: number;
    readonly tension: number;
    readonly gate: number;
    readonly payload: IntentSignalPayload | null;
    readonly nextState: IntentState;
    readonly reason: string;
}
/** 待入队的一条 `intent`（形状对齐 `core/main.ts` 的 `EmitRequest`，但本件不依赖那个类型）。 */
export interface IntentEmit {
    readonly id: 'intent';
    readonly trigger: string;
    readonly payload: IntentSignalPayload;
}
/** `intent` 的触发者留档名（进 `signal.trace.trigger`）。 */
export declare const INTENT_TRIGGER = "self-act";
/** 配置面校验（见 `SelfActConfig` 各格来源）。 */
export declare function assertSelfActConfig(config: SelfActConfig): void;
/**
 * 从两份数据件 ＋ 两个调用方口径装出判定配置（纯搬运，不做判定）：
 * `lifecycle`＝`app/data/lifecycle-params.json` 的解析对象（每键 `{value, source|gap}` 信封，见该件 `_meta.shape`），
 * `proactive`＝`app/data/proactive-config.json` 的解析对象。
 * 缺 `proactiveCooldownMinutes`／`heartbeat.rateFallback.threshold` ⇒ 抛（不代填；信封与裸数都认）。
 */
export declare function selfActConfigOf(input: {
    readonly lifecycle: Readonly<Record<string, unknown>>;
    readonly proactive: Readonly<Record<string, unknown>>;
    /** 同话题窗口（缺依据，见文件头）；不给 ⇒ 抛。 */
    readonly topicRepeatWindowMinutes: number;
    readonly tensionDerivedKey: string;
}): SelfActConfig;
/**
 * **时机读数**：两条腿 ＋ 矛盾张力 → 到点没有（`#70②③`「时机＝按当天她的状态，两条腿」）。
 *
 * 判定面只有这一处：`压力 = max(时间腿, 情绪腿, 矛盾张力)`；`due = 压力 > 闸门阈值`。
 * **没有秒数**：本件不认「距上次多久」这种固定间隔（`#70③`「不要固定间隔」）。
 * 纯函数：`now` 注入、不读钟、不读盘、不调模型。
 */
export interface SelfActLegsReading {
    /** 到点了没有（`压力 > 闸门`）。 */
    readonly due: boolean;
    /** `max(时间腿, 情绪腿)`＝`core/proactive-rate.ts` 的率（两腿并列，`spec-proactive.md` §1）。 */
    readonly rate: number;
    /** 时间腿（记忆淡化度，越淡越高）。 */
    readonly timeLeg: number;
    /** 情绪腿（偏离静息的幅度）。 */
    readonly emoLeg: number;
    /** 矛盾张力（断面派生量）。 */
    readonly tension: number;
    /** 过闸用的压力＝`max(率, 张力)`。 */
    readonly pressure: number;
    /** 闸门阈值（`app/data/proactive-config.json` 的 `heartbeat.rateFallback.threshold`）。 */
    readonly threshold: number;
    /** 哪条腿占优（人读；进读数与片区）。 */
    readonly winner: '时间腿' | '情绪腿' | '矛盾张力';
    readonly reason: string;
}
/** 判一次「现在到点了吗」（两条腿；`#70③` 删掉了固定间隔，这里是它唯一替代品）。 */
export declare function selfActLegsOf(input: {
    readonly snapshot: IntentSnapshot;
    readonly memory?: readonly RateMemory[];
    readonly now: number;
    readonly config: SelfActConfig;
    readonly axes: ProactiveAxes;
}): SelfActLegsReading;
/**
 * **自主行动判定**（纯函数：不读钟、不读盘、不调模型；同一入参必得同一结果）。
 * 判据：`压力 = max(两条腿, 矛盾张力)`；过闸 ⇒ 压力 `>` 闸门阈值；再过**冷却**；再过**同话题窗口**；取第一条可用料。
 */
export declare function decideIntent(input: IntentInput): IntentDecision;
/** 把判定折成一条**待入队的 `intent` 请求**（不开口 ⇒ `null`；入队与分派表登记在 `core/main.ts`）。 */
export declare function intentEmitOf(decision: IntentDecision): IntentEmit | null;
