/**
 * 未见211·世界（第十三组）—— `世界系统.md` §9.6／§9.8 的判据位。
 * 为何在世界侧：§9.5 原话「上帝行为阻止是**世界法则**对写入的过滤」——这两节是那次过滤的判定形态。
 * 形态：零 import／零写路径／零真实时钟；数据位零数字；引用**剥 Markdown 记号后逐字对齐**。
 */
export type GodActForm = '需要一次"操作"' | '只是一句话';
export type GodActDisposal = '拒绝' | '不生效';
/** §9.6 L794：两种形态，处置完全不同。 */
export declare const FORMS_RULE = "\u4E0A\u5E1D\u884C\u4E3A\u6709\u4E24\u79CD\u5F62\u6001,\u5904\u7F6E\u5B8C\u5168\u4E0D\u540C";
/** §9.6 L798–L799：形态 → 处置 → 例 → 她（四列，同序）。 */
export declare const FORM_ROWS: ReadonlyArray<{
    form: GodActForm;
    disposal: GodActDisposal;
    example: string;
    her: string;
}>;
/** §9.6 L820：约束的是「写入」，不是「说话」。 */
export declare const WRITE_NOT_SPEECH_RULE = "\u5B83\u7EA6\u675F\u7684\u662F\"\u5199\u5165\",\u4E0D\u662F\"\u8BF4\u8BDD\"\u3002";
/** §9.8 L918–L919：他能看到她；她看不到他。 */
export declare const ONE_WAY_ROWS: readonly [{
    readonly who: "他能看到她";
    readonly can: true;
    readonly why: "她的世界对他是开着的";
}, {
    readonly who: "她能看到他";
    readonly can: false;
    readonly why: "她只能通过他说的话知道他的世界";
}];
/** §9.8 L922：单向是——他有一扇窗，她没有。 */
export declare const ONE_WAY_RULE = "\u5355\u5411\u662F:\u4ED6\u6709\u4E00\u6247\u7A97,\u5979\u6CA1\u6709\u3002";
export declare class GodActError extends Error {
    constructor(message: string);
}
/** 形态决定处置：答错的处置当场抛，不静默纠正。 */
export declare function assertGodActForm(form: string, claimed: GodActDisposal): GodActDisposal;
/** 把「约束写入」说成「约束说话」即抛。 */
export declare function assertConstrainsWriteNotSpeech(claim: string): void;
/** 反过来声称「她能看到他」即抛。 */
export declare function assertOneWay(who: string, claimsSheSeesHim: boolean): void;
