/**
 * core/memory/lexicon-maintain.ts —— 语言经验表的**维护动作**（改／撤），纯函数、零 I/O
 *
 * 所有者 2026-12-09：维护＝**能读、能改已有内容**；给工具走**请求式**，真正的改动在代码这边。
 * 原来只有 `propose_entry`（新建）与 `propose_revision`（给同一说法追加读法）——
 * forms 写错了改不了、条目过时了删不掉，只进不出，不叫维护。
 *
 * 本件只做两个新动作的**纯计算**（落盘仍由 `adapters/scribe-wire.ts` 的 apply 走唯一写口）：
 * - {@link correctionOf}：按「表里已有的说法」定位条目 ⇒ 换掉触发形式组（forms）与/或更正 read；
 *   更正因为是**留痕**动作：旧读法进 `readings` 历史（沿革只追加，不覆盖）。
 * - {@link retireOf}：把条目标成 `retiredAt`／`retiredWhy`（**不删**，文件里仍在），
 *   检索侧（`cognition-store.lookup`）跳过已撤条目 ⇒ 撤了就真不认了，但留痕可查。
 */
import type { CognitionState } from '../cognition-store.js';
import type { DictionaryEntry } from '../cognition-dictionary.js';
/** 条目里可作定位的「说法」整组（triggers.form ∪ forms）。 */
export declare function formsGroupOf(entry: DictionaryEntry): readonly string[];
/** 条目是否已撤（检索侧按这个跳过）。 */
export declare const isRetired: (entry: unknown) => boolean;
/** 按说法定位条目（归一化全等的现有实现由调用方给 `finder`，本件不复制那套匹配）。 */
export type Finder = (state: CognitionState, form: string) => {
    readonly entry: DictionaryEntry;
} | null;
/** 一条更正请求的入参。 */
export interface CorrectionInput {
    /** 定位用：表里已有的一个说法。 */
    readonly form: string;
    /** 要换成的触发形式组（缺 ⇒ 不动 forms）。 */
    readonly forms?: readonly string[];
    /** 更正后的读法（缺 ⇒ 不动 read；给了就追加进沿革并镜像到 read）。 */
    readonly read?: string;
    /** 依据（哪一句／为什么错），进沿革的 basis。 */
    readonly basis?: string;
    readonly nowSeconds: number;
}
/**
 * **更正**：换 forms 与/或 read。旧读法不丢（进 readings 末尾之前的那一段历史），`read` 镜像最新。
 * 触发强度：新旧形式里同名的沿用原强度，新增的记 `strong`（不发明更多档位）。
 */
export declare function correctionOf(state: CognitionState, input: CorrectionInput, finder: Finder): {
    readonly state: CognitionState;
    readonly entry: DictionaryEntry;
    readonly before: {
        readonly forms: readonly string[];
        readonly read: string;
    };
};
/** 一条作废请求的入参。 */
export interface RetireInput {
    readonly form: string;
    readonly why?: string;
    readonly nowSeconds: number;
}
/** **作废**：标 `retiredAt`／`retiredWhy`，**不删**（留痕）；检索侧跳过它。 */
export declare function retireOf(state: CognitionState, input: RetireInput, finder: Finder): {
    readonly state: CognitionState;
    readonly entry: DictionaryEntry;
};
/** 从请求 payload 归一成 `CorrectionInput`（缺什么就不给什么；form 必填由 `correctionOf` 把关）。 */
export declare function correctionInputOf(payload: Readonly<Record<string, unknown>>, nowSeconds: number): CorrectionInput;
/** 从请求 payload 归一成 `RetireInput`。 */
export declare function retireInputOf(payload: Readonly<Record<string, unknown>>, nowSeconds: number): RetireInput;
/**
 * 〔2026-12-09 所有者〕**写域闸**：人名与「发生过的事」不属于语言经验表（它们归记忆）。
 *
 * 改前只靠提示词自律，实测它照收不误（「蓝安安」「Kaelvin」「围巾的事」「孤儿院门口那三个小时」
 * 全被标成「私人约定」）⇒ 表被事实污染，「认得出这是梗／暗号」的判据随之变糊。
 * 这里给两条**确定性**判据（宁可少收，不给假阳性）：
 * 1. **人名**：某个说法与档案里的 `name`／`self_claim`／`user_name` **归一化后全等** ⇒ 拒；
 * 2. **事件句**：说法或读法里出现「时间／次数／那一次」这类**事件标记** ⇒ 拒。
 *    只在「说法本身像一件事」时拒（读法里偶尔出现「的时候」不算）。
 */
export interface EntryGateInput {
    readonly forms: readonly string[];
    readonly read: string;
    /** `私人约定` 才算「约定」；别的 kind 不受这条约束（梗／方言／谐音本来就该在表里）。 */
    readonly kind?: string;
    /** 档案里的人名（她自己的名字／自称／对方的名字）；空数组＝没有可比的。 */
    readonly names: readonly string[];
}
/** 返回拒收原因（null＝放行）。 */
export declare function entryGateOf(input: EntryGateInput): string | null;
/**
 * 〔2026-12-09 所有者〕**一次维护就要干净**：
 * 「每一次整理完，这个库都要等到下一个时段。所以，应该保证维护一次是干净的。」
 *
 * 写域闸是**确定性**的（人名／事件／太长／带句读），所以不必等模型确认——这一拍直接把它们撤掉：
 * - 标 `retiredAt`／`retiredWhy`（**留痕不删**，检索侧已跳过）；
 * - 返回撤了哪几条＋各自原因（进读数）。
 * 模型只负责它擅长的那半：这一段有什么**新**说法要收、已收的说法要不要更正。
 */
export declare function sweptOf(state: CognitionState, input: {
    readonly names: readonly string[];
    readonly nowSeconds: number;
}): {
    readonly state: CognitionState;
    readonly retired: readonly {
        readonly id: string;
        readonly forms: readonly string[];
        readonly why: string;
    }[];
};
/**
 * 人名清单（写域闸要比对的那些）：档案里的 `name`／`self_claim`／`user_name`
 * ＋ 她**自己改过的名字**（`cognition.json` 的 `self` 里 `id＝name:<新名>` 那几条）。
 * 两处都读不到 ⇒ 空表（不猜）。**读盘在适配层**：本件只做纯函数，入参由调用方给。
 */
export declare function namesOfSources(input: {
    readonly archive: {
        readonly name?: unknown;
        readonly self_claim?: unknown;
        readonly user_name?: unknown;
    } | null;
    readonly selfRows: readonly unknown[];
}): readonly string[];
