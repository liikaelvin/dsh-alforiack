import type { PromptBlock } from '../core/prompt/layers.js';
export interface PromptLayersWireInput {
    /** 运行目录；缺省 app/runtime。 */
    readonly runtimeDir?: string;
    /** 数据件目录；缺省自动探测 app/data 或 data（产品 cwd 是 product/app）。 */
    readonly dataDir?: string;
    /** 只用于日志/未来时间切分；当前不造值。 */
    readonly nowSeconds?: number;
    /** 本轮原话/查询；用于涌现层“与现有信念高度重合”的只读匹配。 */
    readonly queryText?: string;
    /**
     * 〔所有者 2026-12-05〕**记忆区正文**（`buildPromptLogBlock` 的产出，由调用方算好传进来）。
     *
     * 为什么从外面传：日志块与提示词分层的「动作记忆」必须**同源**——块头（`时段 ｜ 聊天 · 写便签`）、
     * 折叠区、未整理原文带时段头、末行轮次，一处算、一处印。给了就整块用它，没给才退回本层的旧拼装。
     */
    readonly logBlock?: string;
    /**
     * 〔表达层〕「她此刻」「她和他之间」两段人话（由调用方用 `expressionSectionsOf` 算好）。
     * 给了就摆在【此刻】最前面（数字之前）——数字是读数，人话才是她决定语气的东西。
     */
    readonly expressionText?: string;
    /**
     * 〔所有者 2026-12-05〕**表达建议**（该靠近还是该退开）——单独一块，摆在**最后**：
     * 它不是「她此刻是什么」，是「这一句该怎么说」。不混进状态层，也不混进记忆。
     */
    readonly adviceText?: string;
}
export interface PromptLayersWireResult {
    readonly blocks: readonly PromptBlock[];
    readonly gaps: readonly string[];
}
export declare function buildPromptBlocksFromRuntime(input?: PromptLayersWireInput): PromptLayersWireResult;
