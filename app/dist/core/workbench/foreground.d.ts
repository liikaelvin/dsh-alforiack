/**
 * core/workbench/foreground.ts —— **前台提示词**（两层工作台的可见面；纯函数＋注入）
 *
 * 口径出处：`team/spec-workbench-v2.md` §一（前台可见面）＋ §三（三层前缀排序）。
 *
 * ## 产出的格式（本件自己定，机器判据按它读）
 * ```
 * [[L1]]
 * <<<system.instruction>>>
 * <正文>
 * <<<tools.declaration>>>
 * <正文>
 * [[L2]]
 * <<<identity.current>>>
 * …
 * [[L3]]
 * <<<emotion.dims>>>
 * …
 * <<<sentence.userLine>>>
 * <用户这一句>
 * ```
 * - 块标记 `[[L1]]`／`[[L2]]`／`[[L3]]`：**顺序即前缀排序**，L3 必须在末尾；
 * - 字段标记 `<<<字段名>>>`：字段名必须能在映射表（`app/data/prompt-layers.json`）里查到，
 *   且**查到的层级必须等于它所在的块**——这条就是「L1／L2 内不得出现每轮会变的字段」的机器判据；
 * - `<<<sentence.userLine>>>` 必须是整篇最后一个字段（`_tmp/h327/layers.md` 负控 ②）。
 *
 * ## 两个口
 * - `buildForegroundPrompt(input)`：给 `{ self, state, userLine, tools }`（＋注入的层表），**按表分层**拼出来。
 *   本人**不判断某个字段该属于哪一层**——层级唯一事实源是表；本人只判「给的料跟它的层对不对得上」：
 *   `self`（会话内稳定）里出现 L3 字段 ⇒ 抛；`state`（每轮）里出现 L1／L2 字段 ⇒ 抛。
 * - `checkPromptLayers(prompt, table)`：给一段**已拼好的**提示词，判前缀排序对不对。
 *   正控＝`buildForegroundPrompt` 的产出必须 PASS；三条负控（情绪进 L1／用户这句提到 L2 之前／L1 出现时刻）
 *   必须各自 ERROR——读数在 `_tmp/h327/layers.md`，执行器 `app/scripts/h327-workbench-check.mjs`。
 *
 * ## 纪律
 * 纯函数：无 IO、无时钟、无随机、无环境变量。材料文本原样搬入（不改写、不截断、不补默认值），
 * 空串／未登记字段／层不符一律抛错，不按「（本轮无）」兜底。
 */
import type { LayerTable, PromptLayer } from './cache-layers.js';
/** 块标记（形如 `[[L1]]`）。 */
export declare const BLOCK_MARK: (layer: PromptLayer) => string;
/** 字段标记（形如 `<<<emotion.dims>>>`）。 */
export declare const FIELD_MARK: (field: string) => string;
export interface ForegroundTool {
    readonly name: string;
    readonly summary: string;
}
/** `buildForegroundPrompt` 的入参（全部由调用方给；本层不读盘、不读钟）。 */
export interface ForegroundInput {
    /** 会话内稳定的料（人设不变事实／当前身份／感情／信念）：只能命中 L1／L2 字段。 */
    readonly self: Readonly<Record<string, string>>;
    /** 每轮的料（情绪／整体感受／说话方式／世界／记忆）：只能命中 L3 字段。 */
    readonly state: Readonly<Record<string, string>>;
    /** 用户这一句（进 L3 末尾的 `sentence.userLine`）。 */
    readonly userLine: string;
    /** 前台工具（模型自己决定调不调）：进 L1 的 `tools.declaration`。 */
    readonly tools: readonly ForegroundTool[];
    /** 注入的字段→层级表（`cache-layers.ts:parseLayerTable` 的产物）。 */
    readonly layers: LayerTable;
}
/**
 * L1 的固定系统指令（规格常量，不是状态；**不得含时刻字面**——负控 ③ 就是往 L1 塞时刻）。
 * 措辞只做骨架，不引入产品口径。
 */
export declare const SYSTEM_INSTRUCTION: string;
/**
 * 按注入的表把料分层拼成前台提示词。产出再过一遍 `checkPromptLayers`（本函数末尾自检；
 * 自检不过 ⇒ 抛——拼出来的东西不许带着坏排序出去）。
 */
export declare function buildForegroundPrompt(input: ForegroundInput): string;
/** 一条分层判据的读数。 */
export interface LayerCheck {
    readonly ok: boolean;
    readonly errors: readonly string[];
    /** 实际出现的块序（按出现先后）。 */
    readonly order: readonly PromptLayer[];
    /** 逐块读数（层、字段、字数）。 */
    readonly blocks: readonly {
        readonly layer: PromptLayer;
        readonly fields: readonly string[];
        readonly chars: number;
    }[];
}
/**
 * 判一段**已拼好的**提示词的前缀排序对不对。四条判据（任意一条命中 ⇒ `ok:false`，逐条进 `errors`）：
 * 1. **块序**：`[[L1]]`→`[[L2]]`→`[[L3]]` 单调不减、每层至多一次、必须有 L1 与 L3、L3 必须是最后一块；
 * 2. **层符**：块内每个 `<<<field>>>` 必须已登记，且 `layerOf(field) === 块层级`；
 * 3. **末位**：整篇最后一个字段必须是 `sentence.userLine`（L3 只在末尾）；
 * 4. **L1 不含时刻**：L1 各字段正文不得命中 `L1_FORBIDDEN`。
 * 另：块外不许有正文、块内不许有未标字段的行（防止把料塞进缝里绕过上面四条）。
 */
export declare function checkPromptLayers(prompt: string, table: LayerTable): LayerCheck;
/** 便于读数：块序里各层的字数占比（总字数＝提示词字符数）。 */
export declare function layerCharShares(check: LayerCheck): Readonly<Record<PromptLayer, number>>;
