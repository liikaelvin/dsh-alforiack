/** 六字段的键（**单一口径**＝`app/data/archive-form.json` 的 `fields`；本件不复制键名）。 */
export declare const PERSONA_SIX_FIELD_KEYS: readonly string[];
/** 现算结果：文本 ＋ 用了哪种形状（自验/报告要的读数）＋ 该形状缺的项（空＝齐）。 */
export interface LivePersona {
    readonly persona: string;
    /** `six-fields`＝死档案六字段形状；`blocks`＝9 区块形状（`POST /turn` 的真实入参）。 */
    readonly source: 'six-fields' | 'blocks';
    readonly missing: readonly string[];
}
/**
 * **现算 persona**：`archive` 是出话层拿到的档案（两种真实形状之一）。
 * 齐 ⇒ 交回文本；空/缺 ⇒ **抛业务错误**（点名缺哪几项），绝不返回空串、绝不 `undefined.trim()`。
 */
export declare function personaOfArchive(archive: unknown): LivePersona;
