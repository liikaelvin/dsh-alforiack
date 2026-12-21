/**
 * core/observable-dependency.ts —— **观测量八个量**的登记与「依赖输出文本」判据
 *
 * 出处(原样句,本单当场复核):`变量关系表.md` L290–L294「观测量 `obs_` 八个、依赖输出文本(关系表)」
 * (本节只摘到标题句);**登记表正文在 `术语表.md` L287–L296**:L288「**这一层不是状态,是我们期望在输出里
 * 看到的东西。**」/「它们**不被注入**,只被**检查**——定义层通向验证层的桥。」/ 表头「| 中文名 | 英文标识符 |
 * 判定方式 | 对应哪个状态 |」+ 八行;L298–L300「两项直接对应后果四的两条通路」。
 * ⚠️「可计数/二分可判/可计时」的算法与阈值本文件一概不定义 ⇒ `未取值`;本文件**不含任何数值**。
 */
export interface ObservableSpec {
    readonly cn: string;
    readonly id: string;
    readonly how: string;
    readonly state: string;
    readonly source: string;
}
export declare const OBSERVABLE_SPECS: readonly ObservableSpec[];
/** 判定方式取值集合 ＝ **本表 how 列实际出现的字面**(不另立第四种)。 */
export declare const OBSERVABLE_HOW_VALUES: readonly string[];
export interface ObservableFinding {
    readonly id: string;
    readonly kind: 'not-registered' | 'how-unknown' | 'dependency-undeclared' | 'dependency-on-input-text';
    readonly why: string;
}
/** 该 id 是否登记在册(不在册 ⇒ `null`,不推定)。 */
export declare function specById(id: string): ObservableSpec | null;
/** 判定方式是否在集合内。 */
export declare function isKnownHow(how: string): boolean;
/** 一个观测量的依赖声明(**调用方给**:它读谁的输出文本、那些文本由谁产出)。 */
export interface ObservableDependency {
    readonly id: string;
    readonly readsOutputs: readonly string[];
    readonly producedBy: readonly string[];
}
/** 判据:登记必在册 · 判定方式必在集合 · 读的文本必须有人产出(否则那条边悬空) · 不许空。 */
export declare function observableViolations(deps: readonly ObservableDependency[]): readonly ObservableFinding[];
/** **有违例就抛错**(在册外的 id 也抛,不静默放过)。 */
export declare function assertObservableDependencies(deps: readonly ObservableDependency[]): void;
