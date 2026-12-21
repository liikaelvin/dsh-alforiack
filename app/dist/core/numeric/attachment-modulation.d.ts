/**
 * core/numeric/attachment-modulation.ts —— **后果四:焦虑与回避走两条不同的通路**(只读结构面)
 *
 * 出处(`定义层.md` 逐字,行号指向原句):
 * - **L515**「### 后果四:焦虑与回避走两条不同的通路(已确认)」
 * - **L517**「焦虑与回避对**情绪衰减**的作用路径不是同一条:」
 * - **L521**「| **焦虑高** | **衰减速度** | 负面情绪**赖着不走**(反复思虑) |」
 * - **L522**「| **回避高** | **表达通道** | 负面情绪**被压下不说**,但内部强度未必衰减 |」
 * - **L527**「**焦虑调衰减,回避调表达。**」
 * - **L529**「两条**独立的通路**,而且可以分别观测:」
 * - **L530**「一个看负面情绪的**持续时间**,一个看负面情绪的**说出比例**。」
 * - **L537–L540**「**跨的是**」＝本后果「**两个变量**」/ 后果二「**同一个变量的两层**」;
 *   「**不要用同一个名字把它们当成一条。**」
 *
 * ⚠️ 资产**不给强度、不给权重、不给阈值**:两行只给「变量 → 影响的是哪个面」⇒
 * 本文件只落**结构**(通路的两端),**一个量值都不写**。
 */
/** 通路起点:依恋二维(资产 L519 首列的两个变量)。 */
export type AttachmentVariable = 'aff_attach_anx' | 'aff_attach_avo';
/** 通路终点:被调制的那一面(资产 L521／L522 第二列逐字)。 */
export type ModulatedFace = '衰减速度' | '表达通道';
/** 一条通路登记。 */
export interface AttachmentModulationRow {
    readonly variable: AttachmentVariable;
    /** 变量在中文字面(逐字:L521「焦虑高」／L522「回避高」)。 */
    readonly label: string;
    readonly face: ModulatedFace;
    /** 「表现为」列逐字(L521／L522 第三列)。 */
    readonly manifestation: string;
    readonly sourceLine: string;
}
/** 两条通路(行序＝资产 L521 → L522)。 */
export declare const ATTACHMENT_MODULATION_ROWS: readonly AttachmentModulationRow[];
/** 读法(逐字,L527／L529／L530／L537／L540)。 */
export declare const MODULATION_CHANNEL_READING: {
    readonly summary: "焦虑调衰减,回避调表达。";
    readonly independentPaths: true;
    readonly observable: "一个看负面情绪的持续时间,一个看负面情绪的说出比例。";
    readonly crossedOver: "两个变量";
    readonly notTheSameAs: "同一个变量的两层";
    readonly doNotMerge: "不要用同一个名字把它们当成一条。";
    readonly sourceLines: "L527／L529／L530／L537／L540";
};
/** 通路表破了(结构层面,不是缺输入)。 */
export declare class AttachmentModulationError extends Error {
    constructor(message: string);
}
/** 两条通路破了 ⇒ 返回**具名**违规句;合法 ⇒ `null`。 */
export declare function modulationViolation(rows: readonly AttachmentModulationRow[]): string | null;
/** 真表过校验;不合 ⇒ `throw`(不静默)。 */
export declare function assertAttachmentModulation(rows: readonly AttachmentModulationRow[]): void;
