/**
 * core/init/s6-compose.ts —— S6「合成」：初值 = clamp(基准 ＋ 偏移, 区间)（`team/design-init-flow.md` §二 S6；
 * 钳制口径同 `team/spec-band-mapping.md` §1，区间＝该项 `low/high`）。只在 S4 基准上叠加 S5 已给出的偏移，
 * 不新造数值（无基准／无区间 ⇒ 挂起不代填）；同一项在 S4 表／S5 换算／S6 初值三处不同值即冲突。
 */
import type { S5OffsetRow } from './s5-offset.js';
/** 一格的输入面（取 `app/data/s4-defaults.json` 的 `rows[]`；挂起格 `low/high/value` 为 `null`）。 */
export interface S6Slot {
    readonly index: number;
    readonly paramId: string;
    readonly band: string;
    readonly status: string;
    readonly low: number | null;
    readonly high: number | null;
    readonly value: number | null;
}
/** 合成出的初值（`value = clamp(base + offset, [low, high])`；`clamped` 标是否被界截住）。 */
export interface S6ValueRow {
    readonly index: number;
    readonly id: string;
    readonly kind: 'value';
    readonly base: number;
    readonly offset: number;
    readonly value: number;
    readonly clamped: boolean;
}
/** 挂起格：不合成、不给值，只透传原因。 */
export interface S6HeldRow {
    readonly index: number;
    readonly id: string;
    readonly kind: 'held';
    readonly status: string;
    readonly reason: string;
}
export type S6Row = S6ValueRow | S6HeldRow;
/** 单项合成。偏移行挂起 ⇒ 本项挂起；有值但缺基准／区间 ⇒ 真抛不兜底。 */
export declare function composeSlot(slot: S6Slot, offset: S5OffsetRow): S6Row;
/** 全类合成：按槽序出 29 行（有值＋挂起都占位，不留「未取值」空槽）。 */
export declare function composeClass(slots: readonly S6Slot[], offsets: readonly S5OffsetRow[]): readonly S6Row[];
/** 对账：返回冲突清单（空＝对得上）；冲突行写明三处各自的读数。 */
export declare function reconcileWithS4(rows: readonly S6Row[], slots: readonly S6Slot[], offsets: readonly S5OffsetRow[]): readonly string[];
