/**
 * core/observational-layer.ts —— **L5 观测量层（`obs_`）**的机验形态
 *
 * 出处（原样句）：`定义层.md` **L690–L696** 层前缀表（L1 评价 `appr_`｜否(是模型输入)／L2 情绪 `emo_`｜是／
 * L3 感情 `aff_`｜是／L4 表达 `exp_`｜是／**观测量 `obs_`｜否｜只用于验证**）；**L698**「**这一层是定义层通向验证层的桥。**」
 * ／`术语表.md` **L40**「| **L5 观测量** | `obs_` | 期望在输出里**看到**的 | **否(只用于验证)** |」；
 * 禁令 **L686**「**它们不该带 `exp_` 前缀**——因为它们不被注入,只被**检查**。」
 * ⚠️ **观测量的名单不在本文件里**（术语表 L289–296 另立）：只收**调用方传入**的 id，**不含任何数值**。
 */
/** 一条层登记（次序＝`定义层.md` L690–L696 的表序）。 */
export interface PrefixLayer {
    readonly layer: string;
    readonly prefix: string;
    readonly injected: boolean;
    readonly quote: string;
    readonly source: string;
}
export declare const PREFIX_LAYERS: readonly PrefixLayer[];
/** 观测量那一层（本文件判据的对象；**不是**「哪些量是观测的」）。 */
export declare const OBSERVATIONAL_LAYER: PrefixLayer;
/** 该 id 是否带 `obs_` 前缀。 */
export declare function isObservational(id: string): boolean;
/** 该 id 所属层是否**进注入包**（找不到层 ⇒ `false`，不推定）。 */
export declare function isInjectedLayer(id: string): boolean;
/** 一条违例（{@link assertNoObservationalInjection} 的判据材料）。 */
export interface ObservationalFinding {
    readonly id: string;
    readonly why: string;
    readonly source: string;
}
/** 判据：观测量**不得进注入包**（L686／L696）。非观测量 ⇒ `null`。 */
export declare function checkObservationalInjection(id: string): ObservationalFinding | null;
/** 有违例 ⇒ **抛错**。 */
export declare function assertNoObservationalInjection(findings: readonly ObservationalFinding[]): void;
