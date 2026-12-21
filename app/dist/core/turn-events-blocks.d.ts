/**
 * core/turn-events-blocks.ts —— **内容块模型**（②，照 `chat-demo` 拿来）
 *
 * 设计：`docs/block-model.md`。出处 `chat-demo/src/services/chat/types.ts`：
 * `ReplyBlock = ThinkingPart | TextPart | ServerToolBlock`，外加我们自己的 `phase` 与收口 `end`。
 *
 * 本件是**纯函数**：只构造块、只序列化成 SSE 的一行 `data:`；不管连接、不读时钟（`at` 由调用方给）、
 * 不落盘。装配层决定什么时候发哪种块。
 *
 * 纪律：
 * - `thinking` 类型**先定义、暂不产出**——我们还没有流式（`Llm.complete` 一次给整段），
 *   拿"假装在想"去填它是自欺；等流式落地再填。
 * - 字段名尽量与 chat-demo 一致（`kind`／`tool`／`status`／`citations`），减少两套词汇。
 */
/** 我们这边的块种类：三种能真填 ＋ 一种留位 ＋ 收口。 */
export type TurnBlock = {
    readonly kind: 'phase';
    readonly phase: string;
    readonly at: number;
} | {
    readonly kind: 'thinking';
    readonly thinking: string;
    readonly at: number;
} | {
    readonly kind: 'tool';
    readonly tool: string;
    readonly status: 'started' | 'done' | 'failed';
    readonly at: number;
    readonly args?: Readonly<Record<string, unknown>>;
    readonly result?: string;
} | {
    readonly kind: 'text';
    readonly text: string;
    readonly at: number;
    readonly citations?: readonly string[];
} | {
    readonly kind: 'end';
    readonly status: 'done' | 'stopped' | 'error';
    readonly at: number;
};
/** 一条 SSE 事件（`type` 之外再带 `block`，与既有的 `type:'phase'` 并存，旧页面不受影响）。 */
export interface TurnEventFrame {
    readonly type: 'block';
    readonly block: TurnBlock;
}
export declare function phaseBlock(phase: string, at: number): TurnEventFrame;
export declare function toolBlock(input: {
    readonly tool: string;
    readonly status: 'started' | 'done' | 'failed';
    readonly at: number;
    readonly args?: Readonly<Record<string, unknown>>;
    readonly result?: string;
}): TurnEventFrame;
export declare function textBlock(input: {
    readonly text: string;
    readonly at: number;
    readonly citations?: readonly string[];
}): TurnEventFrame;
export declare function endBlock(status: 'done' | 'stopped' | 'error', at: number): TurnEventFrame;
/** 序列化成 SSE 的一行（不含 `data: ` 前缀与空行，由写端加）。 */
export declare function frameToSseData(frame: TurnEventFrame): string;
/** 一页渲染所需的块列表 → 纯文本（给"旧页面也能读到话"的兜底；也用于读数断言）。 */
export declare function textOfBlocks(blocks: readonly TurnBlock[]): string;
