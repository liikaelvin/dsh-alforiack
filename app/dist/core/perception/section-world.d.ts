import type { WorldShape } from './world-shape.js';
import type { WorldState } from './world-state.js';
/** 断面 `world` 块里 s4 用得上的几格（其余格不属本件；缺即按缺项处理，不补值）。 */
export interface SectionWorld {
    readonly section?: string;
    readonly seed?: string;
    readonly weather?: string;
    readonly daypart?: string;
    /** 世界起点（她的创生日，epoch 秒）。断面里没有 ⇒ `undefined`（不补 0、不拿 now 顶）。 */
    readonly anchor?: number;
}
/** 断面给的世界形状（`worldShapeOfSnapshot` 的产出）。 */
export interface ShapeIn {
    readonly shape: WorldShape;
    readonly seed: string;
}
/** s4 的两样入参＋这一轮的实际出处与缺项。 */
export interface S4Args {
    readonly section: string;
    readonly weather: string;
    readonly seed: string;
    /** `null`＝断面没有锚点（这一轮只产 k₀ 段，见本件头注）。 */
    readonly anchor: number | null;
    readonly source: {
        readonly section: 'world.section' | 'worldShape';
        readonly anchor: 'world.anchor' | 'k0';
    };
    readonly notes: readonly string[];
}
/** 从断面世界取 s4 的两样入参：缺世界形状 ⇒ 返回缺项表（由调用方记 missing／抛）；其余缺项进 `notes`。 */
export declare function s4ArgsOf(shapeIn: ShapeIn | undefined, world: SectionWorld | undefined, at: number): S4Args | {
    readonly missing: readonly string[];
};
/** 无 epoch 锚点时的世界读数：**天气＝断面那一格（或 k₀ 段）**，其余四类仍由 `now`＋种子推（不吃段序号）。 */
export declare function worldAtFromSection(shape: WorldShape, seed: string, now: number, weather: string): WorldState;
