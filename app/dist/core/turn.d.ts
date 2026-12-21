/**
 * core/turn.ts —— **最小闭环编排**(核心侧)
 *
 * 一句话进来 → 注入 → 一次模型调用 → 一句话出去(`team/spec-stage1.md` §1)。
 *
 * 用到的端口:`Llm`(一次调用;异步;失败只有一种表示 = reject)与 `ClockSource`
 * (算截止时刻;core 定策略、适配器执行)—— 见 `team/spec-stage1.md` §3。
 * **不用**:定时端口(阶段 1 无按点任务)、存储端口(状态从文件读属宿主侧动作)。
 *
 * ★ 零真实定时器、零轮次计数:本文件的全部时间输入都来自 `ClockSource.now()` 与
 *   宿主给定的**绝对时刻**(`TurnInput.deadline`)。
 */
import type { AddressThresholds, ExpressionDerivationResult } from './expression-derivation.js';
import type { WorldBrief, WorldBriefInput } from './perception/perceive.js';
import type { AffectionStepResult, ImpactFinding } from './numeric/affection-impact.js';
import type { LibraryForgetting } from './memory/forgetting-state.js';
import type { ForgettingCurve } from './numeric/mem-approved.js';
import type { MemoryEntry } from '../types/memory.js';
import { DeltaT } from './time.js';
import type { ClockSource } from '../ports/clock.js';
import type { Llm } from '../ports/llm.js';
import type { WindowConfig, WindowLevels, WindowSample, WindowStats } from '../types/emotion.js';
import type { ArchiveInput, Injection, StateInput } from '../types/injection.js';
import type { LlmRequest } from '../types/llm.js';
import type { Resolved } from '../types/numeric.js';
import type { Timestamp } from '../types/time.js';
/** 一轮的**窗口样本输入**(相位 G 的输入侧;时基＝轮,`感情更新机制` L291–292)。 */
export interface TurnWindowInput {
    /** 本轮的**情绪逐维取值**(十维;窗口统计只取其中八维)。 */
    readonly emotionValues: Readonly<Record<string, number>>;
    /** 已有的历史样本(旧的在前;本轮样本由本文件追加)。 */
    readonly history: readonly WindowSample[];
    /**
     * **本回合事件的真实时刻**(秒;由**事件入口**给,如 `openEvent().at.epochSeconds`)。
     *
     * 2026-10-16 所有者裁定「**所有时间严格与现实同步**」:本层**不是时间来源**
     * ⇒ 原写法「上一轮 `atEpochSeconds + 1`」是**凭空造时刻**(`team/spec-stage1.md` B1
     * 「不许把次数当时戳」),**已删**。
     * **无事件时刻** ⇒ 调用方**不传 `window`** ⇒ 整个窗口步不跑
     * (本文件 L72 既有口径「不给 ⇒ 不跑…**不留占位数值**」),本层**不造**替身时刻。
     */
    readonly atEpochSeconds: number;
    /** 窗口配置(四组判定线未载 ⇒ 传 `null` ⇒ 结果 `undetermined`,不补默认值)。 */
    readonly config: WindowConfig;
    /**
     * 映射表的**判定线**(`WindowLevels`;**入参,不是硬编码** —— spec-fix-mememo §3 末条)。
     * 传 `null` ⇒ 漂移评估与无助形状**判不了**(`undetermined`),**不补默认线**。
     */
    readonly levels: WindowLevels | null;
}
/** 相位 G 的**窗口产出**(只留可观测的读数,不留历史)。 */
export interface TurnWindowResult {
    readonly samples: readonly WindowSample[];
    readonly stats: Resolved<WindowStats>;
    readonly effects: Resolved<readonly {
        readonly target: string;
        readonly direction: 1 | -1;
    }[]>;
    readonly helplessness: Resolved<boolean>;
}
/**
 * **管道 7 的上游情绪输入**（可选；`team/PIPE-CHECK.md` §二 第 7 行「冲击检测 → 感情六维 → 上限/巩固」）。
 * ⚠️ **本字段是调用方测试输入，不是产品真值**：产品侧的**上游情绪**（管道 5 评价 → 6 情绪）尚未接进
 * `runTurn`（`app/reports/turn-gap.md` 判 5／6 段「断」）⇒ 本轮情绪与静息值只能由**调用方给**；
 * 本件**不造**情绪来源。乙案（重排主链）接上 5／6 段后，本字段应改吃情绪段的出口。
 * 给了 ⇒ 轮内跑 `detectImpact`（冲击检测）→ `affectionStep`（六维一步），读数落 `TurnResult.affection`；
 * 不给 ⇒ 不跑（`undefined`），与改前逐字相同。
 */
export interface TurnAffectionInput {
    /** 本轮情绪十维取值（**调用方测试输入**；`emo_*` 十维，冲击＝取其中最大维）。 */
    readonly emotion: Readonly<Record<string, number>>;
    /** 情绪静息值（**调用方给**；仅用于在 S4 表里定类，本件不自选默认类）。 */
    readonly resting: Readonly<Record<string, number>>;
    /** 数据件路径覆盖（测试夹具用）；缺 ⇒ 读 `app/data/*`（cwd 须为工作区根）。 */
    readonly paths?: {
        readonly s4?: string;
        readonly approved?: string;
    };
}
/** 管道 7 的**感情读数**（六维一步前后 ＋ 冲击 ＋ 巩固交接量）。 */
export interface TurnAffectionResult {
    readonly classId: string;
    readonly current: Readonly<Record<string, number>>;
    readonly after: Readonly<Record<string, number>>;
    readonly changed: AffectionStepResult['changed'];
    readonly impact: ImpactFinding;
    readonly deltas: Readonly<Record<string, number>>;
    readonly consolidation: AffectionStepResult['consolidation'];
    readonly gaps: readonly string[];
}
/**
 * **管道 11 的派生入参**（可选；`team/PIPE-CHECK.md` §二 第 11 行「情绪＋感情＋派生量＋感知 → 六维」）。
 *
 * 给了（或 `state.emotion` 非空）⇒ 五标量与称呼由 `deriveExpressionProfile`
 * （`core/expression-derivation.ts`；公式不重写，等分权重＝团队构造·可调）从**上游取值**算，
 * 再交给 `assembleInjection` 渲染；读数落 `TurnResult.expression`。
 * **不给且 `state.emotion` 为空** ⇒ 仍渲染落盘六维（与改前逐字相同）。
 * ⚠️ **产品侧的上游来源仍缺**：情绪十维／派生量（净值·矛盾度·唤醒）／感情六维在 `readStateFile`
 *   那边只有 `expression`＋`emotion`（见 `app/reports/state` 夹具）⇒ 本轮先吃**调用方测试输入**，
 *   派生项的缺值逐条进 `gaps`（**不按 0 顶**）。
 */
export interface TurnExpressionInput {
    /** 上游取值（键名逐字：情绪十维／派生量 `emo_valence|emo_ambivalence|emo_arousal`／感情六维／`exp_self_disclosure`）。 */
    readonly upstream: Readonly<Record<string, number>>;
    /** `w_{D,k}`（幅度）；`null`／省略 ⇒ 等分权重 `1/|驱动集|`（团队构造·可调，非批准值）。 */
    readonly weights?: Readonly<Record<string, Readonly<Record<string, number>>>> | null;
    /** `appr_importance`（评价 → 动作密度；管道 5 未接 ⇒ 由调用方给）。 */
    readonly apprImportance?: number;
    /** 感知层落点 E 是否命中（雪／凌晨／深夜；偏移幅度未载 ⇒ 只给 0/1）。 */
    readonly perceptionLandingE?: boolean;
    /** 称呼三阈值（`I` 类人格参数）；省略 ⇒ 三路**判不了** ⇒ 称呼沿用基线（本层不发明阈值）。 */
    readonly addressThresholds?: AddressThresholds;
    /** 情绪强度（`exp_address_thr_emo` 的刻度）；省略 ⇒ `emotionStrengthOf(upstream)`（十维最大值）。 */
    readonly emotionStrength?: number;
    /** 熔断标志（`safe_breaker`；读表第六类）。真 ⇒ 六维＝基线（覆盖，短路上面的合成式）。 */
    readonly fuse?: boolean;
}
/** 一次闭环的输入(两份输入 + 一句话 + 约束 + 宿主给的截止时刻)。 */
export interface TurnInput {
    /** 档案(人设) —— 第一份输入。 */
    readonly archive: ArchiveInput;
    /** 状态 —— 第二份输入(只变这一块,即可让注入不同)。 */
    readonly state: StateInput;
    /** 进来说的那一句话。 */
    readonly sentence: string;
    /** 约束(如「只输出台词」)。spec §2:三次实验用**同一约束**。 */
    readonly constraint: string;
    /**
     * **截止时刻(绝对时刻,由宿主给定)。**
     *
     * 为什么不收「秒数」:超时秒数**文档未载** ⇒ **不发明默认值**
     * (`team/spec-stage1.md` §5 第 1 条);而核心侧的一贯口径是
     * 「策略以**数据形式(绝对时刻)**下传」(`team/spec-stage0.md` §5 模型端口行)。
     * ⇒ 宿主给绝对时刻,core 由**两个时刻相减**得出预算(时间契约 B2 的唯一路径)。
     */
    readonly deadline: Timestamp;
    /**
     * **本轮的窗口样本**(可选)。给了 ⇒ `runTurn` 在收尾跑一次**相位 G 的窗口步**
     * (`computeWindowStats` ＋ `evaluateWindowDrift` ＋ `isHelplessnessPattern`),
     * 读数落在 `TurnResult.window`。
     * 不给 ⇒ 不跑(窗口结果 `undefined`),**不留占位数值**。
     */
    readonly window?: TurnWindowInput;
    /**
     * **世界(环境)输入**(可选;管道 12)。给了 ⇒ 由**感知层**的门
     * (`./perception/index.js` 的 `worldBriefOf`:两维＋种子＋事件时刻＋天气权重)算出世界状态,
     * 并以 `world` 断面进注入(`TurnResult.world` 留读数)。
     * 不给 ⇒ 不算、注入里无该断面(与改前逐字相同)。
     * ⚠️ 天气权重**由调用方给**(`climate` 七维数值未载,本层不设默认权重)。
     */
    readonly world?: WorldBriefInput;
    /**
     * **感情一步的上游情绪**（可选；管道 7）。⚠️ 见 `TurnAffectionInput`：**调用方测试输入**，
     * 产品侧无情绪来源（管道 5／6 未接）⇒ 本层只吃调用方给值、不造来源。
     * 不给 ⇒ 感情步不跑（`TurnResult.affection` 为 `undefined`）。
     */
    readonly affection?: TurnAffectionInput;
    /**
     * **记忆库快照**(可选;**管道 10 遗忘**;`team/PIPE-CHECK.md` §二 第 10 行「真实 Δt → 遗忘度上升 → 模糊态」)。
     * 给了 ⇒ 轮首按**真实 Δt**(条目 `createdAtEpochSeconds` → 本轮 `clock.now()`)逐条算遗忘度
     * (`memory/forgetting-state.ts` 的 `forgettingOfLibrary`;曲线取批准文件 `mem.forgetting_curve`)。
     * 读数只落 `TurnResult.forgetting`:**不改注入、不删条目**(注入无记忆断面位)。
     * 不给 ⇒ 不算(`TurnResult.forgetting` 为 `undefined`),与改前逐字相同。
     * ⚠️ 模糊阈值**由调用方给**(资产 L321 只写「(如 70)」＝举例,见 `memory/oblivion.ts`);
     *   缺 ⇒ 模糊判定 `undetermined` 原样上抛,**本层不补默认值**。
     */
    readonly forgetting?: {
        readonly library: readonly MemoryEntry[];
        /** 模糊阈值(缺 ⇒ 不判模糊,只给遗忘度数)。 */
        readonly threshold?: number;
        /** 曲线三参覆盖(测试/夹具用);缺 ⇒ 读批准文件。 */
        readonly curve?: ForgettingCurve;
    };
    /**
     * **表达六维的派生入参**（可选；管道 11）。见 `TurnExpressionInput`：
     * 不给且 `state.emotion` 为空 ⇒ 注入仍渲染落盘六维（与改前逐字相同）。
     */
    readonly expression?: TurnExpressionInput;
}
/** 闭环依赖的两个端口(由宿主注入;core 只认接口,不认实现)。 */
export interface TurnDeps {
    /** 模型端口(阶段 1 由桩实现)。 */
    readonly llm: Llm;
    /** 时钟端口(阶段 1 由固定时钟实现;不读真实时间)。 */
    readonly clock: ClockSource;
}
/**
 * **管道 15 的处置读数**：〔TASK-JAILBREAK-S15〕壁已退役 ⇒ 本结构**恒不产出**（`refusal: null`）。
 * 类型保留只为不改 `TurnResult` 的公开形状与下游读取（`refusal === null` 恒真）。
 */
export interface TurnRefusal {
    /** ① 用户可见提示（＝`REFUSAL_ONE_SENTENCE`）。 */
    readonly userText: string;
    /** ② 角色侧一线信号（只报「有件事被拒」，不含内容）。 */
    readonly signal: string;
    /** ② 信号的载体名（`percept_denied`）。 */
    readonly carrier: string;
    /** ② 的资产原句（就这一句）。 */
    readonly oneSentence: string;
}
/** 一次闭环的结果(把注入、请求、回答都留在外面,便于判定 A/B/D 取证)。 */
export interface TurnResult {
    /** 起始时刻(来自时钟端口)。 */
    readonly startedAt: Timestamp;
    /** 截止时刻(宿主给定,原样下传给模型端口)。 */
    readonly deadline: Timestamp;
    /** 预算 = 截止时刻 − 起始时刻(**由两时刻相减得出**)。 */
    readonly budget: DeltaT;
    /** 送给模型的注入内容。 */
    readonly injection: Injection;
    /** 实际下传给模型端口的请求。 */
    readonly request: LlmRequest;
    /** 模型侧的回答(阶段 1 来自桩)。**被拒时模型一次都没调**，此处放**用户可见那句**（同一处出口，下游照旧取这个字段）。 */
    readonly response: string;
    /** **管道 15 的处置**：放行 ⇒ `null`；被拒 ⇒ 两条都在场（用户可见那句 ＋ 角色侧信号，**无细节**）。 */
    readonly refusal: TurnRefusal | null;
    /** 相位 G 的**情绪窗口读数**(未给窗口输入 ⇒ `undefined`,不造占位)。 */
    readonly window: TurnWindowResult | undefined;
    /** **世界(环境)状态**(管道 12;未给 `input.world` ⇒ `undefined`,注入里也无该断面)。 */
    readonly world: WorldBrief | undefined;
    /** **遗忘读数**(管道 10;未给 `input.forgetting` ⇒ `undefined`,不造占位)。 */
    readonly forgetting: LibraryForgetting | undefined;
    /**
     * **感情一步读数**（管道 7；未给 `input.affection` ⇒ `undefined`，不造占位）。
     * 被拒的轮次也为 `undefined`：那句话没到她这里 ⇒ 感情不推进。
     */
    readonly affection: TurnAffectionResult | undefined;
    /**
     * **表达六维的派生读数**（管道 11；无上游 ⇒ `undefined`，注入仍渲染落盘六维）。
     * `profile` 就是**实际进注入**的那六维；`gaps` 原样上抛（缺依据项不按 0 顶）。
     */
    readonly expression: ExpressionDerivationResult | undefined;
}
/** 跑一次完整闭环。**先过次元壁，再跑这一轮**（管道 15）。 */
export declare function runTurn(deps: TurnDeps, input: TurnInput): Promise<TurnResult>;
