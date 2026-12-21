/**
 * core/proactive-rate.ts —— **主动表达率**（纯函数 · 两腿 max）＋〔B-39〕**五个数全部由人格／记忆现算**
 *
 * 口径：所有者 2026-10-16「虽然几条腿走路，但是定义到同一个值：主动表达率。能被时间给激发，也能被高情绪给激发。」
 * → 选定 **甲：`主动表达率 = max(时间腿, 情绪腿)`**（两腿并列见 `team/spec-proactive.md` §1）；
 * 纯函数／时钟注入见同件 §7（`now` 传入，**不读系统时间**）；何时算（打开软件／发言前／重新聚焦）由调用方定，不在本件。
 *
 * 两腿：时间腿 `timeLeg=clamp01(max_i(τ−A_i)/span)`（越淡越高）；
 * 情绪腿＝**偏离静息**（`g3` 口径）：逐维 `|当前值 − 静息值| / D(v)`，取最大 ⇒ **静息时恒 0**（天生开朗也不话痨）。
 *   静息值＝断面 `character.emotionResting`（**人格参数，由轴给、不变**，名字以 `core/init/snapshot-emotion.ts` 的
 *   `EMOTION_RESTING_FIELD` 为唯一事实源）；当前值＝断面 `character.emotion`（**状态**）。
 *   **读不到静息值／某维缺一份／非有限数 ⇒ 抛错**（不默认、不以 0 顶、不用当前值顶静息值）。
 *   **维清单以 `core/emotion10.ts:EMOTION10` 为准**（〔H320〕）：`character.emotion` 里可能留着**已摘除的旧维**
 *   （如 v4 摘掉的「期待」旧维：盘上状态抄自旧断面，无人清）——它已不是维，不参与比较、也不顶值；
 *   在册维缺静息值仍抛错（真·缺格）。
 *   分母〔B-39〕起＝`D(v) = (high − low) · (1.25 − 0.5·per_volatility)`（方案 §3；`v=0.5` 时恰为 `high − low`，中位人不动）。
 *   旧口径「`full − resting`」早就废了（静息值可落在端点，那样分母为 0）；`emoLeg.full` 是**死键**（`proactive-rate.ts:31`
 *   旧注释自认「本件不读」），〔B-39〕按方案 §3「清账」处置：标 `superseded`，不是函数化，也不进任何算式。
 * ⚠️ **`emoLeg.derived` 本件不再读**：那条旧口径取的是派生量 `arousal`／`ambivalence` 的**电平**而非偏离，
 * 静息唤醒（`app/data/vad-loads.json` 的 `arousal_resting`）非 0 ⇒ 静息时不为 0，与「静息恒 0」直接冲突。
 *
 * ## 〔B-39〕这五个数为什么是函数（方案 `docs/proposal/proactive.md` ＋ `DECISIONS #72`／`#73`）
 *
 * | 数 | 今天 | 〔B-39〕起 | 谁拉 |
 * |---|---|---|---|
 * | `recallThreshold` τ | 2 | `τ = clamp(1 + 2·(0.6·anx + 0.4·(1−avo)), 1, 3)` | 依恋焦虑↑抬、回避↑压（#72①） |
 * | 时间腿 `span` | （τ−0=2） | **固定常数 2**（`timeLeg.span`），**不跟 τ 走** | 无人（#72②） |
 * | `decay.halfLifeHours` | 24 | `T½_i = 24 · (100/cap_i%) · (1 + 0.5·s_i)` | **这条记忆自己**（等级＋情感强度），不是人格 |
 * | `emoLeg` 分母 | `high−low` | `· (1.25 − 0.5·v)` | 易感度 `per_volatility`（P1） |
 * | `batch.maxCandidates` | 4 | `N = clamp(round(1 + 5·emoLeg·(0.4+0.6ex)·(0.7+0.6anx)), 1, 6)` | 表达性 `ex` ＋ 焦虑 |
 * | `batch.gapSeconds` | 3 | `g = clamp(5 − 4·(0.75·anx + 0.25·ex), 1, 5)` | 焦虑为主、表达性为辅 |
 *
 * **中位人（anx=avo=v=ex=0.5）⇒ 逐位等于今天的值**（`_tmp/b39/mid.md`）：τ=2、span=2、T½=24（普通、s=0）、
 * 分母＝`high−low`、`g=3`、`N=4`（仅当 `emoLeg=0.8`；平静 `emoLeg=0` ⇒ N=1 是方案 §0.2 明写的**方向性改动**）。
 *
 * 数值纪律（R9）：阈值／界／锚**全取 `app/data/proactive-config.json`**（`{base|nMin/nMax, shape, bounds}` 段），
 * 本文件**无默认数值**：缺段／缺键／缺轴一律**抛并点名**，不按 0.5 顶、不拿现值顶。
 * 唯一在代码里的常数是**库内已载的点值** `mem.cap.monotonicity`（`core/numeric/consolidation-curve.ts:CAP_BY_LEVEL`），
 * 那里是它的单一事实源，本件不复制一份。
 */
import type { Snapshot } from './snapshot.js';
import { type ConsolidationLevel } from './numeric/consolidation-curve.js';
/**
 * 〔B-39〕主动行动的**四根人格轴**（全部来自既有人格参数，本件不发明轴）。
 *
 * | 字段 | 数据件 id | 量程 | 从哪儿读 |
 * |---|---|---|---|
 * | `attachmentAnxiety`(`anx`) | `aff_attach_anx` | [0,1] | 断面 `character.affection` |
 * | `attachmentAvoidance`(`avo`) | `aff_attach_avo` | [0,1] | 断面 `character.affection` |
 * | `volatility`(`v`) | `per_volatility`（P1） | [0,1] | 断面 `initParams.personaAxes.P1` |
 * | `expressivity`(`ex`) | `exp_expressivity`（E1） | [0,1] | 断面 `initParams.expressionAxes.E1` |
 *
 * **缺一项 ⇒ 抛并点名**（`requireProactiveAxes`）：不按 0.5 顶、不退回池化的「中位人」。
 * ⚠️ `ex` 的落盘宿主**本仓尚未有**（见 `app/data/proactive-config.json` 的 `_meta.gaps`）：这一格本单**只登记、不代建写盘**。
 */
export interface ProactiveAxes {
    readonly attachmentAnxiety: number;
    readonly attachmentAvoidance: number;
    readonly volatility: number;
    readonly expressivity: number;
}
/** 〔B-39〕四根轴的规范名＋量程＋宿主（校验与报错共用一份）。 */
export declare const PROACTIVE_AXIS_SPECS: readonly [{
    readonly key: "attachmentAnxiety";
    readonly source: "aff_attach_anx";
    readonly where: "断面 character.affection";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "attachmentAvoidance";
    readonly source: "aff_attach_avo";
    readonly where: "断面 character.affection";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "volatility";
    readonly source: "per_volatility";
    readonly where: "断面 initParams.personaAxes.P1";
    readonly low: 0;
    readonly high: 1;
}, {
    readonly key: "expressivity";
    readonly source: "exp_expressivity";
    readonly where: "断面 initParams.expressionAxes.E1";
    readonly low: 0;
    readonly high: 1;
}];
/**
 * **校验四根人格轴**：缺一项／非数／越界 ⇒ 抛并点名（哪一根轴、对应哪个人格参数 id）。
 * @throws 任何一项不合格 —— 主动行动的五个派生量一个也算不出来。
 */
export declare function requireProactiveAxes(raw: ProactiveAxes): ProactiveAxes;
/** 〔B-39〕一格派生量的形状说明书（锚／界／人读式子／由谁派生／来路／中点值）。 */
export interface ShapeSpec {
    /** 键名（点号路径；报错与读数都用它点名）。 */
    readonly key: string;
    /** 锚＝中点值（＝改前数据件里的那个数）。 */
    readonly base: number;
    /** 界（两端极值）。 */
    readonly bounds: readonly [number, number];
    /** 人读式子（与代码同形）。 */
    readonly formula: string;
    /** 由哪些**轴／记忆分量**派生（数据件 id，不是自造名字）。 */
    readonly derivedFrom: readonly string[];
    /** 这个数的来路（本单全为「团队构造值」）。 */
    readonly constructor: string;
    /** 中点值（须与 `base` 逐位相同；装载口比对，不一致即抛）。 */
    readonly midpointValue: number;
}
/** τ 的形状（`shape` 里额外的两项权重；缺 ⇒ 抛）。 */
export interface TauShape extends ShapeSpec {
    readonly anxietyWeight: number;
    readonly avoidanceWeight: number;
}
/** 时间腿 span 是**常数**（#72②），不是派生量：只有值与说明。 */
export interface SpanSpec {
    readonly base: number;
    readonly note: string;
}
/** 半衰期的形状（额外一项情感强度增益；缺 ⇒ 抛）。 */
export interface HalfLifeShape extends ShapeSpec {
    readonly intensityGain: number;
}
/** 情绪腿分母的形状（额外两端缩放；缺 ⇒ 抛）。 */
export interface EmoLegShape extends ShapeSpec {
    readonly spanScaleLow: number;
    readonly spanScaleHigh: number;
}
/** 一批上限的形状（额外四个系数；缺 ⇒ 抛）。 */
export interface BatchSizeShape extends ShapeSpec {
    readonly exFloor: number;
    readonly exGain: number;
    readonly anxFloor: number;
    readonly anxGain: number;
}
/** 同批间隔的形状（额外两个权重；缺 ⇒ 抛）。 */
export interface GapShape extends ShapeSpec {
    readonly anxietyWeight: number;
    readonly expressivityWeight: number;
}
/** 配置形状（逐项来自 `app/data/proactive-config.json`；本文件不补默认值）。 */
export interface ProactiveRateConfig {
    readonly recallThreshold: TauShape;
    readonly decay: {
        readonly kind: string;
        readonly halfLife: HalfLifeShape;
    };
    readonly timeLeg: {
        readonly activationFloor: number;
        readonly span: SpanSpec;
    };
    /** `derived`／`resting`／`full` 为旧口径遗留字段：`g3` 起本件**不读**；〔B-39〕`full` 标 `superseded`。 */
    readonly emoLeg: {
        readonly derived: readonly string[];
        readonly low: number;
        readonly high: number;
        readonly resting: Readonly<Record<string, number>>;
        readonly full: number;
        readonly fullStatus?: string;
        readonly shape: EmoLegShape;
    };
}
/** 〔B-39〕一批的规矩：上限（`maxCandidates`）与同批间隔（`gapSeconds`）各自是派生量。 */
export interface ProactiveBatchConfig {
    readonly maxCandidates: BatchSizeShape & {
        readonly nMin: number;
        readonly nMax: number;
        readonly midpointEmoLeg: number;
    };
    readonly gapSeconds: GapShape & {
        readonly gapMin: number;
        readonly gapMax: number;
    };
}
/** 一条记忆的耗用面（同 `app/runtime/memory.json` 的条目：初始激活值 ＋ 上次提及的真实时刻 ＋ 自己的分量）。 */
export interface RateMemory {
    readonly id: string;
    readonly initialActivation: number;
    readonly lastMentionedAt: number;
    /**
     * 〔B-39〕**这条记忆自己的巩固级别**（`普通`／`重要`／`核心`，资产 L216；cap 表见 `mem.cap.monotonicity`）。
     * 半衰期只由它 ＋ `intensity` 决定（方案 §2：人格**不进**半衰期）。
     */
    readonly level: ConsolidationLevel;
    /** 〔B-39〕**这条记忆自己的情感强度归一值** `s_i ∈[0,1]`（`memory-schema.json` `blocks.recall` 的 `arousal`＝当时情绪强度）。 */
    readonly intensity: number;
}
/** 断面 `character` 的两份值面：当前值（状态）＋静息值（人格参数）；`emotionResting` 由 `core/init/snapshot-emotion.ts` 落盘。 */
type TwoValueCharacter = Snapshot['character'] & {
    readonly emotionResting?: Readonly<Record<string, number>>;
};
/** 入参：断面、记忆、注入的 `now`（epoch 秒）、配置、**四根人格轴**（缺 ⇒ 抛）。 */
export interface ProactiveRateInput {
    readonly snapshot: {
        readonly character: TwoValueCharacter;
    };
    readonly memory: readonly RateMemory[];
    readonly now: number;
    readonly config: ProactiveRateConfig;
    readonly axes: ProactiveAxes;
}
/** 出参：率（0..1）＋ 两腿读数 ＋ 这一拍现算出来的 τ／span／归一化分母（证据）＋ 依据说明。 */
export interface ProactiveRate {
    readonly rate: number;
    readonly timeLeg: number;
    readonly emoLeg: number;
    /** 〔B-39〕这一拍现算的 τ（＝今天「阈值」那一格）。 */
    readonly recallThreshold: number;
    /** 〔B-39〕固定常数 span（不跟 τ 走）。 */
    readonly span: number;
    /** 〔B-39〕情绪腿的归一化分母 `D(v)`。 */
    readonly emoSpan: number;
    readonly reason: string;
}
/**
 * **① τ（recallThreshold）**：`τ = clamp(lo + (hi−lo)·(wA·anx + wV·(1−avo)), lo, hi)`（#72①：只挪门槛）。
 * `anx=avo=0.5` ⇒ 恰为锚（`wA+wV=1` 时）；界端点可**取到**（`anx=1,avo=0 ⇒ hi`；`anx=0,avo=1 ⇒ lo`）。
 */
export declare function recallThresholdOf(config: ProactiveRateConfig, axesRaw: ProactiveAxes): number;
/**
 * **② span ＝ 固定常数**（`DECISIONS #72②`：门槛只挪门槛，斜率不动）。
 * 读 `timeLeg.span.base`；**不由 τ 算出**（`τ=1` 与 `τ=3` 时逐位相同）。
 */
export declare function spanOf(config: ProactiveRateConfig): number;
/**
 * **③ 一条记忆自己的半衰期**：`T½_i = base · (100/cap_i%) · (1 + g·s_i)`，钳在 `bounds`（方案 §2 形状 A）。
 * - `cap_i` 取库内已载的 `mem.cap.monotonicity`（普通100／重要60／核心20；**单一事实源**
 *   `core/numeric/consolidation-curve.ts:CAP_BY_LEVEL`，本件不复制一份点值）；
 * - `s_i` ＝该条的 `intensity ∈[0,1]`；`g` ＝数据件 `decay.halfLife.shape.intensityGain`；
 * - **人格轴不进这个式子**（方案 §2 三：ACT-R 的 `d` 是群体常数；#73 已否决把 `per_recovery` 搬进来）。
 * @throws 级别不在三值里／强度非有限或越界／数据件缺段 —— 抛并点名，不按 0 顶。
 */
export declare function halfLifeHoursOf(entry: Pick<RateMemory, 'id' | 'level' | 'intensity'>, config: ProactiveRateConfig): number;
/**
 * **④ 情绪腿的归一化分母** `D(v) = (high − low) · (spanScaleMid − spanScaleHalf·(v−0.5))`（方案 §3）。
 * 等价于 `(high−low)·(1.25 − 0.5·v)`；`v=0.5` 时**逐位**回到 `high − low`（中点用 `mid` 直接算，不做减法）。
 */
export declare function emoSpanOf(config: ProactiveRateConfig, axesRaw: ProactiveAxes): number;
/**
 * **⑤ 一批的上限** `N = clamp(round(nMin + (nMax−nMin)·emoLeg·(exFloor+exGain·ex)·(anxFloor+anxGain·anx)), nMin, nMax)`（方案 §4）。
 * `emoLeg=0` ⇒ `N=nMin`（**硬闸**：没有激动就没有连珠炮）；`emoLeg=0.8, ex=anx=0.5` ⇒ 4（今天的值）。
 */
export declare function batchSizeOf(spec: ProactiveBatchConfig['maxCandidates'], emoLeg: number, axesRaw: ProactiveAxes): number;
/**
 * **⑥ 同批间隔** `g = clamp(gMax − (gMax−gMin)·(wA·anx + wE·ex), gMin, gMax)`（方案 §5）。
 * 焦虑为主（0.75）／表达性为辅（0.25）；`anx=ex=0.5` ⇒ 3s（今天的值）。
 */
export declare function gapSecondsOf(spec: ProactiveBatchConfig['gapSeconds'], axesRaw: ProactiveAxes): number;
/** **主动表达率**＝`max(时间腿, 情绪腿)`（纯函数：不读系统时间、不调模型）。 */
export declare function proactiveRate(input: ProactiveRateInput): ProactiveRate;
export {};
