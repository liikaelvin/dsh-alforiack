/**
 * adapters/ui-api-debug-records.ts —— **调试页·原始记录层（L3）的只读收集器**（`impl-debug2` 第二批）
 *
 * 照 `app/reports/task-debug-design.md` §2 L3／§4 第 2 批：
 * - **只读**：本文件只 `readFileSync`／`readdirSync`，**不发请求、不写任何文件、不新增任何路由**；
 * - **不发明记录**：目录读不到 ⇒ `stored:false` ＋ `reason`，**不造一条示例记录、不补默认字段**；
 * - **不改写**：字段原样取出（不解析语义、不换算单位／时区、不重算时长）；
 * - **不新增写入口**：每轮记录由既有写入口 `POST /turn` 落盘（design §4 第 2 批），本层只呈现。
 * - 字段名与说明口径全部来自 `ui-api-debug-dict.ts`；**本文件不发明字段**。
 */
/** 一条记录：盘上读到的**原样 JSON 对象**；`path`＝它读自哪个路径（可追溯）。 */
export interface DebugTurnRecord {
    readonly path: string;
    readonly data: Record<string, unknown>;
}
/** 收集结果：`stored` 为假时**只有** `reason`（**不填任何记录**）。 */
export interface DebugRecordsRead {
    readonly stored: boolean;
    readonly reason?: string;
    readonly sourcePath?: string;
    readonly records: readonly DebugTurnRecord[];
}
/**
 * **只读收集**：把盘上原始记录原样取出来。
 * @param path 记录目录或**单个记录文件**（调用方给的盘上路径；本函数**不发明路径**）。
 */
export declare function collectRecordsFromDisk(path: string): DebugRecordsRead;
/** 一处字段：`[值, 说明键, 出处]`（说明键在字典里，页面据此取「每项一句说明」）。 */
export type DebugRecordField = readonly [key: string, value: unknown];
/**
 * **把一条记录摊成字段序列**（键序＝字典顺序；**缺键不补值** —— 页面把 `undefined` 写成「未载」）。
 * 覆盖三层：**事件日志／参数快照／可追溯 id**（design §2 L3 的四段原文 ＋ 台账字段）。
 */
export declare function recordFields(record: DebugTurnRecord, turnIndex: number): readonly DebugRecordField[];
