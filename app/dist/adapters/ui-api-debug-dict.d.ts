/**
 * adapters/ui-api-debug-dict.ts —— **开发者调试页的「每项一句话」字典**（`impl-debug`；只读常量，无路由、无写入口）
 *
 * 来源＝`app/reports/task-debug-design.md` §2 的说明文本 ＋ `app/reports/task-debug-inventory.md` 的盘点行号。
 * **本文件不发明数值**：区间／点数一律照抄设计文档与代码现值的写法，缺就写「未载／未定」。
 * 结构＝`[key, label, note（给开发者看的一句话）, source（文件＋行号）, readOnly]`。
 */
/** 一项：`[键, 显示名, 说明, 出处, 是否只读]`（每项都带出处，页面原样呈现）。 */
export type DebugDictEntry = readonly [key: string, label: string, note: string, source: string, readOnly: boolean];
/** 出处前缀（页面行尾统一渲染）。 */
export declare const OUT: (file: string, lines: string) => string;
/** **L1 概览**：她此刻（`GET /present/self`／`/state/self`／`/plugins`／`/init/world`／`/self/relation`／`/init/radar`）。 */
export declare const OVERVIEW_DICT: readonly DebugDictEntry[];
/** **L2 · 参数三桶**（区间／带、缺口、枚举；`GET /init/radar`／`/init/world`）。 */
export declare const PARAM_DICT: readonly DebugDictEntry[];
/** **L2 · 情绪十维**（静息值区间；当前值＝`emotion` 键，**不进注入**）。 */
export declare const EMOTION_DICT: readonly DebugDictEntry[];
/** **L2 · 记忆曲线**（激活值／半衰期／检索阈值；`GET /self/memory`）。 */
export declare const MEMORY_DICT: readonly DebugDictEntry[];
/** **L2 · 世界两维与转移**（两维枚举、天气权重、PRNG 转移式）。 */
export declare const WORLD_DICT: readonly DebugDictEntry[];
/** **L3 记录·事件日志**：时间戳／入口／模型／时长／原始应答／成败（**只读**，不进任何计算）。 */
export declare const RECORD_EVENT_DICT: readonly DebugDictEntry[];
/** **L3 记录·参数快照**：这一轮**实际用了什么**（指纹——只证明「是这一份」，不证明内容对）。 */
export declare const RECORD_USAGE_DICT: readonly DebugDictEntry[];
/** **L3 记录·可追溯 id**：能从「这一轮」追到**哪份盘上文件／哪一轮**。 */
export declare const RECORD_TRACE_DICT: readonly DebugDictEntry[];
/** **L3 记录层的边界句**（读不到 ⇒ 照此写；**不发明记录、不补字段**）。 */
export declare const RECORD_BOUNDARY_NOTE: string;
/** **L3 记录层的来源口径**（供页头与机检原样引用）。 */
export declare const RECORD_SOURCE_NOTE = "\u6765\u6E90\uFF1D**\u76D8\u4E0A\u539F\u59CB\u8BB0\u5F55\u6587\u4EF6**\uFF08\u53EA\u8FFD\u52A0\u3001\u843D\u76D8\u5199\u6CD5\u7167 `app/src/adapters/record-file.ts` L11\u2013L15 \u539F\u6837\u5199\u51FA\uFF0C**\u4E0D\u6539\u5199\u3001\u4E0D\u89C4\u8303\u5316**\uFF09\u3002";
/** 概览／模块段落标题（页面导航锚）。 */
export declare const PAGE_TITLE = "\u5F00\u53D1\u8005\u8C03\u8BD5\u9875 \u00B7 \u7B2C\u4E00\u6279\uFF0B\u7B2C\u4E8C\u6279\uFF08\u6982\u89C8\uFF0F\u6A21\u5757\uFF0F\u539F\u59CB\u8BB0\u5F55\uFF1B\u53EA\u8BFB\uFF09";
/** **L3 记录层导航锚**（页内跳转用；本层不新开接口）。 */
export declare const RECORD_NAV_ANCHORS: readonly string[];
/**
 * **未见211·调试页 三条**（`miss-debug`；**三条只读面：只登记引用校准，不取值、不下结论**）。
 * 出处指向的必须是**原句所在行**；每条「本机读数」＝**该行原样文本**；对错判定留给核验方。
 */
export declare const MISSDEBUG_DICT: readonly DebugDictEntry[];
