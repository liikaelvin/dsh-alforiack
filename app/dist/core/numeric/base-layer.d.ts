/**
 * core/numeric/base-layer.ts —— **抖动层 / 基线层两层分离的守卫**（R62）
 *
 * ## 所有者裁定（R62 原文）
 * 「这个算作情感的短期抖动，而长期（就是成长）依靠核心记忆直接动基线。」
 *
 * 落成三条硬约定（本件就是这三条的可执行判据）：
 * ```
 * ① 抖动（情绪窗口判定 ⇒ 感情一步 ⇒ 漂移／回归／冲击）只许写「当前值」current，
 *    **永不写基线** base（断面 `character.affectionBase` 那一块）；
 * ② base 只在「初始化 / 升核 / 换核」时变：唯一改 base 的算式是
 *    `core/memory/creed-growth.ts:recomputeAffection`（底色＝基座＋Σ 核心集信念的 push）；
 * ③ 路径被写错（抖动写 base）⇒ **抛并点名**（不 clamp、不静默收下、不「先写后修」）。
 * ```
 *
 * ## 〔R109〕同一道闸管第二块：13 根初始化轴的当前值
 * 所有者裁定 #52：「成长＝核心记忆在全部初始化轴上的加减」。轴值的写闸与 base **同一张允许表**
 * （`assertAxisWriteSource` 复用 `BASE_WRITE_SOURCES`）＋ 同一套按值拒绝（`assertAxesUnchanged`）；
 * 抖动这一层对轴**一格都不许写**（与 base 同级，不是「较弱」的约束）。
 *
 * ## 为什么要这道闸（不是形式主义）
 * 上面两条在现有代码里**是靠结构偶然成立的**：`affectionStep` 的 `base` 只读不写、
 * 断面那块 `affectionBase` 由视图现算（B2 起不落盘）⇒ 只要有人日后顺手把
 * 「漂移腿的 `after`」或「窗口统计值」写进 `affectionBase`，基线就被短期抖动污染，
 * 而**没有任何断言会红**。本件把这处补上：两层各有一道校验，且两道**互不依赖**
 * （第一道按「来路」拒绝，第二道按「值有没有变」拒绝）。
 */
import type { SnapshotBaseBlocks } from '../../types/base-layer.js';
/** 被允许改基线的来路（其余一律拒绝）。 */
export declare const BASE_WRITE_SOURCES: readonly ["init", "ascension", "core-swap", "belief-adjust"];
/** 允许的来路（字符串并集）。 */
export type BaseWriteSource = (typeof BASE_WRITE_SOURCES)[number];
/** 抖动的来路名（**永远不在允许表里**；只用于读数与拒绝原文）。 */
export declare const JITTER_SOURCES: readonly ["jitter", "window-drift", "affection-step", "regression"];
/** 一句话口径（读数里逐字回显）。 */
export declare const BASE_LAYER_NOTE = "\u77ED\u671F\u6296\u52A8\u53EA\u5199 current\uFF1Bbase \u53EA\u5728\u521D\u59CB\u5316\uFF0F\u5347\u6838\uFF0F\u6362\u6838\u65F6\u7531\u6838\u5FC3\u8BB0\u5FC6\u6539\uFF08\u6240\u6709\u8005 R62 \u88C1\u5B9A\uFF09\u3002";
/**
 * **第一道闸：按来路拒绝**（`jitter`／漂移腿／感情一步／回归腿一律不许写 base）。
 * @param source 这次改 base 的来路
 * @param where  调用点（点名用）
 * @throws 来路不在 {@link BASE_WRITE_SOURCES} ⇒ 抛，原文点明来路与被拒理由
 */
export declare function assertBaseWriteSource(source: string, where: string): void;
/**
 * **第二道闸：按值拒绝**（基线表逐维比对；变了就抛，不管来路写的是什么）。
 * 这道闸**独立于** {@link assertBaseWriteSource}：即便有人把允许表放宽（或绕开第一道），
 * 只要 base 的值在抖动这一步里变了，这里照样红。
 * @throws 键集不同 或 任一维值不同 ⇒ 抛，原文列出变了的维（前 6 个＋总数）
 */
export declare function assertBaseUnchanged(before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>, where: string): void;
/**
 * **断面级第二道闸**：比两份断面里的**基线块**（`character.affectionBase` 与顶层 `initParams.affectionBase`）。
 * 抖动那一轮跑完写盘前调用：当前值 `character.affection` 可以变，基线块一格都不许变。
 * @throws 任一块变了 ⇒ 抛（原文列维）
 */
export declare function assertSnapshotBaseUnchanged(before: SnapshotBaseBlocks | null, after: SnapshotBaseBlocks | null, where: string): void;
/** 〔R109〕轴值闸的一句话口径（读数里逐字回显）。 */
export declare const AXIS_LAYER_NOTE = "13 \u6839\u521D\u59CB\u5316\u8F74\u53EA\u5728\u521D\u59CB\u5316\uFF0F\u5347\u6838\uFF0F\u6362\u6838\u65F6\u7531\u6838\u5FC3\u8BB0\u5FC6\u6539\uFF08\u6210\u957F\uFF09\uFF1B\u6296\u52A8\u53EA\u5199\u5F53\u524D\u60C5\u7EEA\u4E0E\u611F\u60C5\u5F53\u524D\u503C\uFF0C\u6C38\u4E0D\u5199\u8F74\u3002";
/**
 * **〔R109〕第一道闸：按来路拒绝轴写**（`jitter`／漂移腿／感情一步／回归腿一律不许写 13 轴）。
 * 与 {@link assertBaseWriteSource} **共用** `BASE_WRITE_SOURCES`（同一份允许表，不另立一张）。
 * @throws 来路不在允许表 ⇒ 抛，原文点明来路与被拒理由
 */
export declare function assertAxisWriteSource(source: string, where: string): void;
/**
 * **〔R109〕第二道闸：按值拒绝**（13 轴当前值逐根比对；变了就抛，不管来路写的是什么）。
 * 与 {@link assertBaseUnchanged} 同一段比对逻辑，只是措辞按「轴」。
 * @throws 键集不同 或 任一轴值不同 ⇒ 抛，原文列出变了的轴（前 6 个＋总数）
 */
export declare function assertAxesUnchanged(before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>, where: string): void;
/** 从一份断面（原始 JSON）里摘出两块基线（缺块 ⇒ 空表；不拿当前值顶）。 */
export declare function baseBlocksOf(raw: Record<string, unknown> | null): SnapshotBaseBlocks | null;
