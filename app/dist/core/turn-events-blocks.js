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
export function phaseBlock(phase, at) {
    return { type: 'block', block: { kind: 'phase', phase, at } };
}
export function toolBlock(input) {
    const block = {
        kind: 'tool',
        tool: input.tool,
        status: input.status,
        at: input.at,
        ...(input.args === undefined ? {} : { args: input.args }),
        ...(input.result === undefined ? {} : { result: input.result }),
    };
    return { type: 'block', block };
}
export function textBlock(input) {
    const block = {
        kind: 'text',
        text: input.text,
        at: input.at,
        ...(input.citations === undefined || input.citations.length === 0 ? {} : { citations: input.citations }),
    };
    return { type: 'block', block };
}
export function endBlock(status, at) {
    return { type: 'block', block: { kind: 'end', status, at } };
}
/** 序列化成 SSE 的一行（不含 `data: ` 前缀与空行，由写端加）。 */
export function frameToSseData(frame) {
    return JSON.stringify(frame);
}
/** 一页渲染所需的块列表 → 纯文本（给"旧页面也能读到话"的兜底；也用于读数断言）。 */
export function textOfBlocks(blocks) {
    return blocks
        .filter((block) => block.kind === 'text')
        .map((block) => block.text)
        .join('');
}
//# sourceMappingURL=turn-events-blocks.js.map