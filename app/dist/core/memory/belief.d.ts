/**
 * core/memory/belief.ts —— 〔memory-v2 覆盖版·R4／R5〕**信念：代码门 → 汇总材料 → 替换留痕（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计唯一权威 `docs/memory-v2.md`：
 * ```text
 * §1  Belief：id, peg, text, at, replacedBy?          「桩当前的结论，可替换」
 * §2  整理挂桩 ──代码判「可能产生信念」──▶ 模型汇总该桩全部条目
 *              （内容＋情绪＋标记＋被回忆次数＋已闭合期待链）
 *              ├─桩有信念 → 决定是否替换
 *              └─桩无信念 → 直接产生            ──▶ 信念 ─▶ 认知层／成长
 * §3-R4 信念门（代码）：出现「可能产生信念」的信号（新挂桩／条目变化／期待链闭合）→ 交模型。
 * §3-R5 信念汇总（模型）：汇总该桩下全部条目；输入＝内容＋情绪＋主动标记＋被回忆次数＋是否完成期待链。
 *       桩有信念→决定是否替换；无→直接产生。产出→认知层／成长。
 * §4    信念门：桩条目变化、期待链闭合、或回忆次数跨档时触发；模型负责汇总与是否替换。
 * §8    信念：汇总输入齐全（内容／情绪／标记／次数／期待链）；有信念时替换留痕。
 * ```
 * ⇒ 本件只做三件事（模型那一段在外面，见 `adapters/belief-wire.ts`）：
 * 1. **代码门**（{@link beliefGateOf}）：三条信号＋「还没汇总过」＝新挂桩 ⇒ `possible:true`；
 * 2. **汇总材料**（{@link beliefMaterialOf}）：把该桩下**全部条目**的五路输入收进一格材料，
 *    并**如实**标出哪一路没有数据（`missing`：没有就是没有，不拿 0 冒充「有」）；
 * 3. **替换留痕**（{@link applyBelief}）：桩无信念 ⇒ 产生；桩有信念 ⇒ 替换时旧信念记 `replacedBy`
 *    **留在历史里**（不覆盖、不删）。加了 `att` 备忘（{@link BeliefMemo}）：门要用「上次汇总时的条目快照／
 *    回忆档／已结账的链」做比较，没有它，「条目变化」与「回忆跨档」两条信号根本判不出来。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`at` 与阈值由调用方给；入参不动，返回冻结新对象。
 * - 不兜底：不合形状／一桩两条当前信念／桩有信念时还「产生」/桩没信念时还「替换」⇒ 抛并点名
 *   （`[memory-belief]` 前缀），不静默修。
 * - 本件**不调模型**（模型调用与提示词在 `adapters/belief-wire.ts`）；本件也不知道块与索引的文件形状，
 *   取料靠调用方注入的两个函数（`entryOf`／`indexEntryOf`）。
 */
import type { ExpectationChainFact } from './expectation-chain.js';
import type { BeliefEntryFact } from './belief-material.js';
export * from './belief-material.js';
/** 落盘件的 kind／version（双重指纹；改形状必须改版本，不静默兼容旧形状）。 */
export declare const BELIEF_STORE_KIND = "belief-store";
export declare const BELIEF_STORE_VERSION = "belief-store/v1";
/** 信念门的信号（§3-R4 ＋ §4；只有这四种，「没信号」＝不交模型）。 */
/**
 * 门的信号表（**只留征兆**；所有者 2026-12-05）：
 * - `emotion-shock`：桩下有条目情绪冲上阈值（明显高于常态 ⇒ 结论可能要变）；
 * - `recall-tier-crossed`：被回忆次数跨档（越来越常想起）；
 * - `chain-closed`：期待链闭合（兑现／落空是大事）。
 *
 * 去掉的两条：
 * - `new-peg`（新挂桩）：一开始桩一堆，每个都判 ⇒ 一直尝试、得不偿失；
 * - `entries-changed`（条目变多）：整理每段都会加条目，是常态不是征兆。
 * 二者仍可从读数（`entriesChanged`／`newPeg`）看出，只是**不放行**。
 */
export declare const BELIEF_GATE_REASONS: readonly ["emotion-shock", "entries-fallback", "recall-tier-crossed", "chain-closed"];
export type BeliefGateReasonKind = (typeof BELIEF_GATE_REASONS)[number];
/** 阈值（从 `app/data/belief-params.json` 读；纯函数模块只认入参，不留默认值）。 */
export interface BeliefParams {
    /** 1 天＝86400 秒（换算常量）。 */
    readonly daySeconds: number;
    /** R8 的「30 天」（期待链过期天数；本件只用它校验参数一致性，过期判据在 expectation-chain.ts）。 */
    readonly expiryDays: number;
    /** 回忆次数档位（§4「回忆次数跨档」；升序、≥1、互不相同）。 */
    readonly recallCountTiers: readonly number[];
    /** 单次汇总的条目上限（超出取**最近**的 N 条，读数标 `truncated`）。 */
    readonly maxMaterialEntries: number;
    /** 材料里单条原文的截断长度（只截提示词里的副本，不改块里原文）。 */
    readonly materialTextChars: number;
    /** 提示词版本（只用于读数留痕，不参与判定）。 */
    readonly promptVersion: string;
    /** 〔所有者 2026-12-05〕信念的**保底**：桩下每攒够这么多条就强制判一次（不会因一直没征兆而永远没结论）。 */
    readonly beliefEveryEntries: number;
}
/** 回忆档位表的校验（非空、≥1 的整数、互不相同、升序 ⇒ 冻结副本；违约抛）。 */
export declare function recallTiersOf(raw: readonly number[]): readonly number[];
/** 参数校验（缺项／越界／档位乱序 ⇒ 抛；不在代码里留默认值）。 */
export declare function beliefParamsOf(raw: BeliefParams): BeliefParams;
/** 汇总材料里的一条条目（五路输入按 `ref` 聚在同一格；`text:null` ＝R9 遗忘后只剩词元，**不编原文**）。 */
/** 上次汇总的备忘（门的比较基准：没有它就判不出「条目变化」「回忆跨档」「链是否已结账」）。 */
export interface BeliefMemo {
    readonly pegId: string;
    /** 上次汇总时该桩下的条目 ref（排序后）。 */
    readonly refs: readonly string[];
    /** 上次汇总时该桩的回忆档（见 {@link recallTierOf}）。 */
    readonly recallTier: number;
    /** 上次汇总时已经「随信念结账」过的闭合链 id。 */
    readonly settledChainIds: readonly string[];
    /** 〔所有者 2026-12-05〕上次汇总时该桩的**情绪均值**——冲击＝「均值变化量 ÷ 上升余量」，
     *  没有这个基准就判不了「变化」。 */
    readonly meanEmotion: number;
    /** 上次汇总时的条目数（保底「每攒够 N 条判一次」的基准）。 */
    readonly countAt: number;
    /** 上次汇总的时刻（epoch 秒）。 */
    readonly at: number;
}
/** 一条门信号（`detail` 是人读的原话，读数与自检都认它）。 */
export interface BeliefGateReason {
    readonly kind: BeliefGateReasonKind;
    readonly detail: string;
}
/** 门的读数：`possible:false` ⇒ **不交模型**（`reasons` 为空）。 */
export interface BeliefGateReading {
    readonly possible: boolean;
    readonly reasons: readonly BeliefGateReason[];
    /** 当前回忆档（写进下一次备忘）。 */
    readonly recallTier: number;
}
/**
 * 桩的**回忆档**：`recallCountTiers` 里 ≤ 该桩下最大单条次数的档数。
 * 取「最大单条次数」而不是总和：一条被反复想起 ≥ 一条被零星想起十次（§4 只说「回忆次数跨档」，未说按总和）。
 */
export declare function recallTierOf(entries: readonly {
    readonly recallCount: number;
}[], tiers: readonly number[]): number;
/** 门的入参。 */
export interface BeliefGateInput {
    readonly pegId: string;
    /** 该桩下**全部条目**（已按 ref 排序；门只读 ref 列表与次数）。 */
    readonly entries: readonly BeliefEntryFact[];
    /** 涉及该桩的期待链（闭合＝§3-R7 的信念请求条件之一）。 */
    readonly chains: readonly ExpectationChainFact[];
    /** 上次汇总的备忘（`null`＝这个桩还没汇总过 ⇒「新挂桩」）。 */
    readonly memo: BeliefMemo | null;
    readonly params: BeliefParams;
}
/**
 * **代码门**（§3-R4／§4）：**出现征兆才交模型**（所有者 2026-12-05：
 * 「出现征兆的时候触发」——原来把「条目变化」也当信号，于是**每整理一次就重判一遍信念**）。
 * ```
 * ① 新挂桩       没有备忘（这个桩从没汇总过）——第一次必须有结论
 * ② 回忆跨档     当前回忆档 > 上次汇总时的档（§4「回忆次数跨档」）——越来越常想起
 * ③ 期待链闭合   有 closed 且不在备忘 settledChainIds 里的链——兑现／落空是大事
 * ```
 * **「条目变多」不是征兆**：整理每段都会往桩里加条目，那是常态；它只记读数（`entriesChanged`），
 * 不单独放行模型。注意：`abandoned`（R8 整条链废弃）**也不是**信号——废弃没有结论要汇总。
 */
export declare function beliefGateOf(input: BeliefGateInput): BeliefGateReading;
/** 汇总这一次之后就写进备忘的格（门的下一拍比较基准）。 */
export declare function beliefMemoOf(input: {
    readonly pegId: string;
    readonly entries: readonly BeliefEntryFact[];
    readonly chains: readonly ExpectationChainFact[];
    readonly params: BeliefParams;
    readonly at: number;
}): BeliefMemo;
/** 一条信念（§1 `id, peg, text, at, replacedBy?`）。 */
/** 信念的**核身份**（面内选举的三态；旧文件缺 ⇒ `standing`）。 */
export type BeliefStatus = 'standing' | 'candidate' | 'superseded';
export interface Belief {
    /** 信念 id（`bel:` ＋ 内容哈希前 16 位；同一份内容同一 id，幂等）。 */
    readonly id: string;
    /** 所属桩。 */
    readonly peg: string;
    /**
     * 〔所有者 #43／D5.4〕所属**面**（`app/data/motifs.json` 的 F01–F15）。
     * 容量单位是**面**不是桩：一个面下三条桩，一个面只留**一条**当前核。旧文件没有这一格 ⇒ 空串（不参与面内唯一校验）。
     */
    readonly face: string;
    /** 结论（一句断言；非空）。 */
    readonly text: string;
    /** 产生时刻（epoch 秒）。 */
    readonly at: number;
    /** 立住时刻＝征兆那一刻（D5.5「立得早者胜」比的就是它）。旧条缺 ⇒ 取 `at`。 */
    readonly since: number;
    /** 支撑这条结论的原文 ref（D5.5「支持−反对 高者胜」）。 */
    readonly supports: readonly string[];
    /** 反对这条结论的原文 ref（门槛要求 0）。 */
    readonly counters: readonly string[];
    /** 核身份：`standing`＝该面的当前核；`candidate`＝够格但同面已有更强的一条（留作候选，不删）。 */
    readonly status: BeliefStatus;
    /** 被谁替换（`null`＝当前有效；替换后**留在历史里**，不删）。 */
    readonly replacedBy: string | null;
    /** 〔沿革〕换核让位的时刻（原核被同面更强的信念顶掉时写；旧核原样留档）。 */
    readonly supersededAt?: number;
    /** 〔沿革〕让位给谁（顶掉它的那条信念 id）。 */
    readonly supersededBy?: string;
    /**
     * 〔成长〕这条信念对 **13 根人格轴**的微调（轴 id `S1…S8／P1…P5` → 增量，绝对值 ≤ `maxPushAbs`）。
     * 由「信念维护完成之后」的**一次**模型调用给出；轴值＝初始值＋Σ（当前核各自的 push）。
     */
    readonly push?: Readonly<Record<string, number>>;
}
/** 模型那一段交出的判定（`adapters/belief-wire.ts` 解析后交进来；本件不猜）。 */
export type BeliefDecision = 
/** `refs`＝支撑这句结论的原文 ref（create 可空；replace **必填**——换结论必须有证据）。
 *  `counters`＝与这句结论**相反**的原文 ref（D5.5 的「反对＝0」门槛靠它；不给＝空表，不是「反对为零」的证明）。 */
{
    readonly action: 'create';
    readonly text: string;
    readonly why: string;
    readonly refs?: readonly string[];
    readonly counters?: readonly string[];
} | {
    readonly action: 'replace';
    readonly text: string;
    readonly why: string;
    readonly refs: readonly string[];
    readonly counters?: readonly string[];
} | {
    readonly action: 'keep';
    readonly why: string;
};
/** 整份信念库＋门的备忘。 */
export interface BeliefStore {
    readonly kind: typeof BELIEF_STORE_KIND;
    readonly version: string;
    readonly beliefs: readonly Belief[];
    readonly memos: readonly BeliefMemo[];
}
/** 空库（旧文件缺失时的落点：没有信念＝空表，不是编造）。 */
export declare function emptyBeliefStore(): BeliefStore;
/** 信念 id（`bel:` ＋ sha256({peg,text,at}) 前 16 位：同一份内容同一 id，重复落库不会造出两条一样的信念）。 */
export declare function beliefIdOf(peg: string, text: string, at: number): string;
/** 一条信念的形状校验（返回冻结副本）。 */
export declare function beliefOf(raw: Belief): Belief;
/** 一条备忘的形状校验（返回冻结副本）。 */
export declare function beliefMemoShapeOf(raw: BeliefMemo): BeliefMemo;
/** 整份库的形状校验（一桩最多一条当前信念／id 不重复／备忘不重复 ⇒ 违约抛）。 */
export declare function beliefStoreOf(store: BeliefStore): BeliefStore;
/** 这个桩当前的信念（`replacedBy === null` 的那条；没有 ⇒ `null`）。 */
export declare function currentBeliefOf(store: BeliefStore, peg: string): Belief | null;
/** 这个桩的全部信念（按产生顺序；含被替换过的历史，不删）。 */
export declare function beliefHistoryOf(store: BeliefStore, peg: string): readonly Belief[];
/** 这个桩的备忘（没有 ⇒ `null`）。 */
export declare function memoOf(store: BeliefStore, peg: string): BeliefMemo | null;
/** `applyBelief` 的读数：这次到底做了什么（`kind` 四态；`reason` 是人读原话）。 */
export interface BeliefApplyReading {
    readonly kind: 'created' | 'replaced' | 'kept';
    /** 新产生的那条（`kept` ⇒ `null`）。 */
    readonly belief: Belief | null;
    /** 被替换的旧信念 id（`created`／`kept` ⇒ `null`）。 */
    readonly replacedId: string | null;
    readonly reason: string;
}
/** `applyBelief` 的入参。 */
export interface BeliefApplyInput {
    readonly peg: string;
    /** 〔#43／D5.4〕该桩所属的**面**（调用方用 `buildFaceTable` 从 `motifs.json` 反查后给；不给＝空串）。 */
    readonly face?: string;
    readonly decision: BeliefDecision;
    readonly at: number;
    /** 这一次汇总的备忘（给了就一起写进库；门的下一拍比较基准）。 */
    readonly memo?: BeliefMemo;
}
/** `applyBelief` 的产出：新库 ＋ 读数（入参库不动）。 */
export interface BeliefApplyResult {
    readonly store: BeliefStore;
    readonly reading: BeliefApplyReading;
}
export declare function applyBelief(store: BeliefStore, input: BeliefApplyInput): BeliefApplyResult;
/** **信念库 → 磁盘形状**（纯函数：逐条校验，不排序、不去重、不补默认值）。 */
export declare function beliefStoreToDiskShape(store: BeliefStore): BeliefStore;
/** **磁盘形状 → 信念库**（纯函数；`kind`／`version` 不符 ⇒ 抛，不清空不覆盖）。 */
export declare function fromBeliefDiskShape(raw: unknown, source?: string): BeliefStore;
