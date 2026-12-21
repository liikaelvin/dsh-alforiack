/**
 * core/plugin/mount-points.ts —— 功能模块**挂载点四值**(`功能模块.md` §8.3)
 * 出处逐字:L263 节标题／L265「核心已有的时基是三个」／L269–L272 表四行／L274 跨模块不变式。
 * 边界:§8.4 空壳(L286)只列三值(不含 `on_step`),本件只补 §8.3,不改 `shell-template.ts`。不取任何数值:时基个数＝「三个」逐字,挂载点个数＝表四行。
 */
/** 一条挂载点:`quote`＝资产**整行**原文(连续,不拼接);`source`＝该行行号。 */
export interface MountPoint {
    readonly point: string;
    readonly when: string;
    readonly fit: string;
    readonly quote: string;
    readonly source: string;
}
/** 「核心已有的时基是三个」(L265) —— 逐字取值;下方 L274 整行原文(跨模块不变式)。 */
export declare const CORE_TIME_BASE_COUNT = 3;
export declare const NO_STATE_ON_STEP_QUOTE = "> \u26A0\uFE0F **\u5E26\u72B6\u6001\u7684\u66F4\u65B0\u4E0D\u5F97\u951A\u5B9A\u5728 `on_step` \u4E0A** \u2014\u2014 \u8FD9\u662F[\u7406\u8BBA\u603B\u7EB2](\u7406\u8BBA\u603B\u7EB2.md) \u5DF2\u7ECF\u7ACB\u8FC7\u7684\u8DE8\u6A21\u5757\u4E0D\u53D8\u5F0F\u3002";
/** §8.3 表四行(L269–L272),行序照表。 */
export declare const MOUNT_POINTS: readonly MountPoint[];
/** 四值名册违例:数量／名称次序／引文整行／trace／时机／`on_step` 的「不推荐」。 */
export declare function mountPointViolations(rows?: readonly MountPoint[]): readonly string[];
export declare function assertMountPoints(rows?: readonly MountPoint[]): void;
/** 挂载点→行(真命中);表外抛、重复抛。 */
export declare function mountPointByPoint(point: string, rows?: readonly MountPoint[]): MountPoint;
/** L274 不变式:带状态更新挂 `on_step` ⇒ 抛;否则不抛(空表亦不抛)。 */
export declare function assertNoStatefulStepAnchor(entries: readonly {
    readonly point: string;
    readonly stateful: boolean;
}[]): void;
