/** 取文本的最小端口：`(路径) => 文件原文`。main 注入实现，数值层只认这个形状。 */
export type TextReader = (path: string) => string;
/** 旧调用方（`core/pipeline.ts`、`core/loop/l4-turn.ts`、`numeric/emotion-round.ts`）的默认读者。
 *  ⚠️ 迁完即可删；本批不动那些调用点（不在 D1 写域），故留作默认值，**不进 handler 路径**。 */
export declare const defaultTextReader: TextReader;
