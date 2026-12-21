export interface StimulusClass {
    readonly order: string;
    readonly name: string;
    readonly carrier: string;
    readonly needsModel: boolean;
    readonly sourceLine: string;
}
export interface LandingPoint {
    readonly code: string;
    readonly name: string;
    readonly whatChanges: string;
    readonly timeBehavior: string;
    readonly kind: '调制' | '事件';
    readonly sourceLine: string;
}
/** 六类同序（L23–29）。 */
export declare const STIMULUS_CLASSES: readonly StimulusClass[];
/** 六种落点同序（L128–133；A–E＝调制、F＝事件，L136）。 */
export declare const LANDING_POINTS: readonly LandingPoint[];
/** 类 × 落点代号（总表 L182–218 按类汇总；依据是总表行）。 */
export declare const CLASS_LANDING_CODES: Readonly<Record<string, readonly string[]>>;
/** 总表里落到「评价六维」的行（逐字 L190）。 */
export declare const APPRAISAL_LANDING_ROWS: readonly {
    stimulus: string;
    code: string;
    target: string;
}[];
/** 登记表破了／查不到。 */
export declare class StimulusLandingError extends Error {
    constructor(message: string);
}
/** 按类名取落点（不在六类里 ⇒ 真抛）。 */
export declare function landingsOfStimulus(name: string): readonly LandingPoint[];
/** 该类落到**评价六维**的维度 id（id 取自 numeric/appraisal-ranges.ts）；无该落点 ⇒ 空。 */
export declare function targetDimensionsOf(name: string): readonly string[];
/** 双向断言：六类、恰一条需模型＝用户消息（L32）、六落点恰 A–F、时间行为非空、调制/事件分档对（L136）。 */
export declare function assertStimulusLandingTable(c?: readonly StimulusClass[], p?: readonly LandingPoint[]): number;
