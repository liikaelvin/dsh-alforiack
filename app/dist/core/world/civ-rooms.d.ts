/**
 * core/world/civ-rooms.ts —— **人文侧三字段**（`rooms`／`threshold`／`threshold_fixtures`）
 *
 * 出处（逐字，`世界预设库.md` §六 表）：
 * - `世界预设库.md` L84「| 二 | `rooms` | **屋内分区清单**,每条 = 名字 + 一句描述 | §4.1 屋内 |」；
 *   L85「| 三 | `threshold` | **过渡空间** = 名字 + 一句描述 | §4.1 过渡空间 |」；
 *   L86「| 四 | `threshold_fixtures` | **该空间里的固定家具清单** | §4.1 |」
 * 亲属件 `./preset-sides.ts` 只给字段**清单**（引 L110 步骤二）；本件只落**结构**（分区名／家具名／
 * 描述文本一字不落，`世界标签库.md` §二 的内容属**库**）。L84／L85 载「名字 + 一句描述」；L86 只称
 * 「清单」**未载**条目形状 ⇒ 家具条目只要求非空字符串（**我方收窄口径**，见 `app/reports/impl-miss-world8.md` 未决项）。
 */
export declare const CIV_ROOM_FIELDS: readonly ["rooms", "threshold", "threshold_fixtures"];
export type CivRoomField = (typeof CIV_ROOM_FIELDS)[number];
/** 形态列逐字（L84–L86 第三列；机检比较时剥 Markdown 记号）。 */
export declare const CIV_ROOM_SHAPES: Readonly<Record<CivRoomField, string>>;
/** 落点列逐字（L84–L86 第四列）。 */
export declare const CIV_ROOM_LANDINGS: Readonly<Record<CivRoomField, string>>;
/** 字段名守卫：只认 L84–L86 出现过的三字段。 */
export declare function assertCivRoomField(name: string): CivRoomField;
/** 条目守卫：`rooms`／`threshold` 每条＝名字 ＋ 一句描述；`threshold_fixtures` 只须非空。 */
export declare function assertCivRoomEntry(field: CivRoomField, entry: unknown): void;
/** 三字段块守卫：齐三字段、不得少、不得多（L84–L86 恰三行）。 */
export declare function assertCivRoomsSet(block: Readonly<Record<string, unknown>>): void;
