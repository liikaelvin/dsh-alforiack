/** 负载表（仓库相对路径；只给自跑／测试换路径）。 */
export declare const VAD_LOADS_FILE = "app/data/vad-loads.json";
/** 一次读取的结果：维度键→负载，加唤醒基线。 */
export interface VadLoads {
    readonly loads: Readonly<Record<string, number>>;
    readonly resting: number;
}
/** **七维清单（写死、闭集；〔H179 v4〕「期待」维已摘除）**：上游理论排序（恐惧>愤怒/惊讶>喜悦/厌恶>悲伤>接纳，见
 *  `core/numeric/vad.ts` `AROUSAL_LOAD_ORDER`）。缺一即抛、多一即抛 —— 不按缺省补。 */
export declare const VAD_LOAD_DIMENSIONS: readonly string[];
/** 读负载表；任一必需项缺失/不是有限数值 ⇒ 抛错（点名文件与字段）。 */
export declare function readVadLoads(path?: string): VadLoads;
