/** core/representation-meaning.ts —— **「表现」逐类含义与合格判据**的机验形态（`定义层.md` L221–L225／L230–L233）
 * 原样句：注入→「**给模型的指导** —— 高了低了该往哪走」→`AI`／派生→「**它被谁读** —— 没有消费者就是装饰」→`代码`／
 * 观测→「**可检查的行为** —— 怎么判定」→`人`；判据：注入「**推不出来**」／派生「**有人读**」／观测「**可计数 / 可二分**」。
 * ⚠️ 「某个具体的量属于哪一类」由**调用方传入**；本文件**不含任何数值**。
 */
/** 量的三类（＝「表现」被重载三次的那三类）。 */
export type MeaningFamily = '注入的' | '派生的' | '观测的';
/** 一类的含义＋合格判据＋读者（次序＝`定义层.md` L221–L225 的表序）。 */
export interface MeaningSpec {
    readonly family: MeaningFamily;
    readonly slotMeaning: string;
    readonly criterion: string;
    readonly reader: string;
    readonly source: string;
}
export declare const MEANING_SPECS: readonly MeaningSpec[];
/** 「表现」三态处置（`定义层.md` L175–L179：留／删／移到 `obs_`）。 */
export declare const DISPOSITIONS: readonly {
    readonly handling: string;
    readonly criterion: string;
}[];
/** 一条判定：该量按本类判据算不算合格。 */
export interface MeaningVerdict {
    readonly family: MeaningFamily;
    readonly criterion: string;
    readonly satisfied: boolean;
    readonly reason: string;
} /** 取一类的判据材料；类别未知 ⇒ `null`（**不推定**）。 */
export declare function specFor(family: string): MeaningSpec | null;
/**
 * 按**类别的判据**判定「表现」合不合格（观测类的判据原文是「可计数 / 可二分」——**只比字面**，
 * 不替文档决定什么叫可计数）。类别未知 ⇒ `null`。
 */
export declare function judgeRepresentation(family: string, evidence?: {
    readonly inferable?: boolean;
    readonly readerCount?: number;
    readonly countable?: boolean;
}): MeaningVerdict | null;
/** 不合格 ⇒ **抛错**（判据要能真拦）。 */
export declare function assertRepresentation(row: MeaningVerdict | null): void;
