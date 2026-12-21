/**
 * core/compile/band-map.ts —— 档位 → 数值换算（PO-11 处置）
 *
 * 归属：**团队构造 · 资产未载**；口径见 `team/spec-band-mapping.md`。
 * 用途：把 `preset-library.json` v2 的档位（HH/H/M/L/LL）按参数区间换算成数值，
 *      供 S4「每类 29 项默认值表」生成使用。
 *
 * 非档位值：`forced`＝强制必选（不给值）；`OWNER-n`＝待所有者（不许代填）。
 * 这是**产品手感旋钮**：所有者改 `BAND_FRACTION` 即可全库同步，不需逐条改。
 */
/** 档位在区间内的相对位置（0=low 端，1=high 端）。 */
export declare const BAND_FRACTION: Readonly<Record<string, number>>;
/** 不参与换算的档位值。 */
export declare const NON_NUMERIC_BANDS: readonly string[];
/** `OWNER-n` 前缀：待所有者，不许代填。 */
export declare const OWNER_PREFIX = "OWNER-";
export type BandResolveResult = {
    kind: 'value';
    value: number;
    fraction: number;
} | {
    kind: 'forced';
} | {
    kind: 'owner';
    id: string;
};
export interface BandRange {
    readonly low: number;
    readonly high: number;
}
/** 是否为待所有者档位。 */
export declare function isOwnerBand(band: string): boolean;
/** 是否为强制必选档位。 */
export declare function isForcedBand(band: string): boolean;
/**
 * 把档位换算成区间内的数值。
 *
 * - 档位合法且区间合法 ⇒ `{kind:'value', value, fraction}`
 * - `forced` ⇒ `{kind:'forced'}`（调用方须显式处理，不得当成 0）
 * - `OWNER-n` ⇒ `{kind:'owner', id}`
 * - 其它（未知档位／区间非法）⇒ **抛错**（不静默兜底）
 */
export declare function resolveBand(band: string, range: BandRange): BandResolveResult;
