/** core/stimulus/guide-self-containment.ts —— **上下文两条结构检查**（`刺激与接口.md` §2 L107–L119）
 * 原样句：L107「### 两条结构检查(**离线可跑,不需要模型**)」／L109「**一、指导不能引用材料。**」／L114「**二、删掉材料,指导应当仍然完整。**」
 * ／L119「**这两条同时验两件事**:指导是否真的自足,以及指导与材料有没有**互相夹带**。」；材料三类＝L111 逐字「环境、记忆、或用户说过的话」。
 * ⚠️ 件内零数值、零 import；「材料是什么」由调用方传入，本文件不代拟内容。
 */
/** 节标题（L107 逐字）／两条检查的用途（L119 逐字）。 */
export declare const SECTION_TITLE = "### \u4E24\u6761\u7ED3\u6784\u68C0\u67E5(**\u79BB\u7EBF\u53EF\u8DD1,\u4E0D\u9700\u8981\u6A21\u578B**)";
export declare const MUTUAL_EMBEDDING_QUOTE = "**\u8FD9\u4E24\u6761\u540C\u65F6\u9A8C\u4E24\u4EF6\u4E8B**:\u6307\u5BFC\u662F\u5426\u771F\u7684\u81EA\u8DB3,\u4EE5\u53CA\u6307\u5BFC\u4E0E\u6750\u6599\u6709\u6CA1\u6709**\u4E92\u76F8\u5939\u5E26**\u3002";
/** 材料三类（L111 逐字，次序即原文次序）。 */
export declare const MATERIAL_KINDS: readonly ["环境", "记忆", "用户说过的话"];
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
export interface Quote {
    readonly text: string;
    readonly line: string;
}
export interface StructuralCheck {
    readonly id: '一' | '二';
    readonly title: string;
    readonly titleLine: string;
    readonly quotes: readonly Quote[];
}
export declare const STRUCTURAL_CHECKS: readonly StructuralCheck[];
export interface ContextRow {
    readonly guide: string;
    readonly materials: Readonly<Record<'environment' | 'memory' | 'userSaid', readonly string[]>>;
}
export declare function materialLeaks(row: ContextRow): readonly {
    readonly kind: MaterialKind;
    readonly span: string;
}[];
/** 两条检查的违例（空数组＝过）：一＝指导不自足；二＝删掉材料后两侧缺一边。 */
export declare function structuralViolations(row: ContextRow): readonly string[];
/** 违例即抛（两条检查要能真拦）。 */
export declare function assertStructuralChecks(row: ContextRow): void;
export declare function quoteViolations(rows: readonly StructuralCheck[], assetLines: readonly string[]): readonly string[];
export declare function assertCheckTable(rows: readonly StructuralCheck[], assetLines: readonly string[]): void;
