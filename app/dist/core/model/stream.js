/**
 * core/model/stream.ts —— **流式的聚合与落盘闸**（M2；纯逻辑，无 IO、无定时器）
 *
 * ## 口径（任务简报 M2 原文）
 * 1. **片段只用于显示**：`display(fragment)` 立刻收到每一片，但**它拿到的只是文本片**；
 *    任何落盘物（小抄／加固／缓存）**不得**由片段拼出来就写。
 * 2. **聚合完整文本 ＋ 校验通过后才写**：片段在内存里攒成 `reading.text`；**先过闸**（结构判据 ＋ 调用方注入的业务校验）
 *    **再**调 `commit(reading)`。`commit` **至多一次**，且**只在闸全绿之后**。
 * 3. **断流抛错且不落任何记忆**：源抛错／收到 `error` 事件／**迭代结束却没见到 `done`** ⇒ 抛
 *    `model-stream-broken`；此时 `commit` **一次都没被调**，也不存在半截文本被写出去。
 *
 * ## 为什么闸在 core/model 而不在适配器
 * 「什么算一条可落盘的完整回复」是**业务判据**（与 `core/memory/atom.ts` 的 `validateSlip`、`core/cache/types.ts` 的 `assertEntry`
 * 同族），不是传输细节。传输（http／https、SSE 分帧）由 `adapters/**` 提供；本件只吃**事件流**，不碰 socket、不碰盘。
 *
 * ## 数值纪律
 * 本件**不含任何数值判据**：不设超时秒数、不设重试次数、不截断文本、不发明长度上限。
 * `maxReplyChars` 若由调用方从路由额度（`core/model/routes.ts` 的 `limitsOfLeg`）传入，只作**读数**
 * （`withinReplyBudget`），**不作为闸**——超了要截还是要拒没有依据，故不在本件裁定。
 *
 * ## 未决项（如实登记，不自行补齐）
 * - **在途超时**：本件不碰定时器（RULES／`team/spec-stage0.md` §5：core 零真实定时器；`ports/llm.ts` 裁决三）。
 *   绝对截止时刻的**发起前**检查仍由适配器做；「流到一半到点怎么办」全库未载，本件不发明，
 *   留给具备注入等待原语（`delay`）的调用方在源那一侧裁决。
 * - **`maxRetries`**：路由表里是 `null`（未载）⇒ 断流**不自动重试**（重试＝重跑整条流，且会重复显示）。
 * - **`done` 之后的帧**（本件显式裁定，见下节）：`runStream` 收到 `done` 即**停止拉取**（收尾），
 *   并**发出** `return()` 请求释放源、**不等它 settle**（否则挂死只是从 `next()` 挪到 `return()`）；
 *   `done` 之后若还有帧，本件**看不到**（故本件不判这条违例），该违例由解码器 `core/model/sse.ts` 判
 *   （它按到达序看见每一帧：`done` 之后的 delta 帧 ⇒ `error` 事件）。
 *   依据：服务端发完 `[DONE]` 可以不关连接（keep-alive／代理缓冲），若继续等下一帧，**已完整的回复既不落盘也不返回**，
 *   这才是真损失；而「`done` 之后还有片段」在合规 SSE 里不会出现，且丢弃它不改变已聚合文本的完整性。
 *   代价（如实登记）：读侧放弃了对「迟到帧」的判死——只有解码器层还留着这条检查。
 *
 * 失败码（`Error.code` 带码，与 `core/model/routes.ts` 同族）：
 * - `model-stream-broken`：断流（源抛错／`error` 事件／迭代结束却没见到 `done`）。
 * - `model-stream-invalid`：聚合通过不了校验（空回复／片段拼回与聚合不等／调用方校验失败——**含异步校验的拒绝**）。
 */
/** 断流（**不落任何记忆**）。 */
export const MODEL_STREAM_BROKEN = 'model-stream-broken';
/** 聚合校验不通过（同样不落盘）。 */
export const MODEL_STREAM_INVALID = 'model-stream-invalid';
/** 带失败码的流错误（`code` 由调用方照抄进信封；与 `ModelRouteError` 同用法）。 */
export class ModelStreamError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'ModelStreamError';
        this.code = code;
    }
}
/** 断流统一抛法。 */
const broken = (detail) => new ModelStreamError(MODEL_STREAM_BROKEN, `[model-stream] model-stream-broken：${detail}`);
/** 校验失败统一抛法。 */
const invalid = (detail) => new ModelStreamError(MODEL_STREAM_INVALID, `[model-stream] model-stream-invalid：${detail}`);
/**
 * 跑一条流：**先显示、再聚合、过闸后才落盘**。
 *
 * 顺序即口径（不可调换）：
 * `delta` ⇒ 立刻 `display` ＋ 入聚合 → `done` ⇒ 停止拉取 → 结构判据 → 业务校验（await） → `commit` → 返回。
 * 任何一步红 ⇒ 抛（`model-stream-broken`／`model-stream-invalid`），**`commit` 未被调用**。
 */
export async function runStream(options) {
    const fragments = [];
    const reasoningFragments = [];
    let displayed = 0;
    let sawDone = false;
    let settledByDone = false;
    const iterator = options.source[Symbol.asyncIterator]();
    try {
        for (;;) {
            let step;
            try {
                step = await iterator.next();
            }
            catch (error) {
                // 源自己炸了＝断流（不吞、不把已收到的半截当完成）。
                throw broken(`事件源抛错（已收 ${String(fragments.length)} 片、${String(fragments.join('').length)} 字，按断流处理，不落盘）：${error instanceof Error ? error.message : String(error)}`);
            }
            if (step.done === true)
                break;
            const event = step.value;
            if (event.kind === 'done') {
                // 服务端说「到此为止」⇒ 读侧就此收尾（不再等下一帧，见文件头「`done` 之后的帧」）。
                sawDone = true;
                settledByDone = true;
                break;
            }
            if (event.kind === 'error') {
                throw broken(`服务端给出 error 事件（${event.code}）：${event.message}`);
            }
            // 〔memory-v2·R6〕思维链：**只进 reasoningFragments 与 onReasoning**，
            //   不进 `fragments`（不进台词）、不进 `display`（§10.6 不给用户看）。
            if (event.kind === 'reasoning') {
                if (typeof event.text !== 'string')
                    throw broken('reasoning 事件的 text 不是字符串（按断流处理，不落盘）');
                if (event.text === '')
                    continue;
                reasoningFragments.push(event.text);
                options.onReasoning?.(event.text);
                continue;
            }
            // delta
            if (typeof event.text !== 'string')
                throw broken('delta 事件的 text 不是字符串（按断流处理，不落盘）');
            const index = fragments.length;
            fragments.push(event.text);
            const frozen = Object.freeze({ index, text: event.text, chars: event.text.length });
            if (options.display !== undefined) {
                options.display(frozen);
                displayed += 1;
            }
        }
    }
    finally {
        // 无论收尾还是报错都通知源停止（`done` 之后不该再被拉）。
        // 错在源自己的 cleanup 里则吞掉——结论已定（上面已抛或已收齐），不让 cleanup 盖掉真正的失败码。
        if (typeof iterator.return === 'function') {
            if (settledByDone) {
                // `done` 之后**只发出**收尾请求、不等它 settle：否则「源不收尾」的挂死只是从 `next()` 挪到 `return()`。
                // 拒绝一律吞掉（同 settle 语义：结论已定）。
                try {
                    void Promise.resolve(iterator.return(undefined)).catch(() => undefined);
                }
                catch {
                    /* 同步抛也一样：结论已定 */
                }
            }
            else {
                try {
                    await iterator.return(undefined);
                }
                catch {
                    /* 结论已定，不覆盖 */
                }
            }
        }
    }
    if (!sawDone)
        throw broken(`流结束但没有 done（已收 ${String(fragments.length)} 片、${String(fragments.join('').length)} 字；按断流处理，不落盘）`);
    const text = fragments.join('');
    const reasoningText = reasoningFragments.join('');
    const reading = Object.freeze({
        fragments: Object.freeze([...fragments]),
        fragmentCount: fragments.length,
        chars: text.length,
        text,
        fragmentSumEqualsText: true,
        withinReplyBudget: options.maxReplyChars === undefined || options.maxReplyChars === null ? null : text.length <= options.maxReplyChars,
        reasoningChars: reasoningText.length,
        reasoningText,
    });
    // 结构判据①：片段拼回必须与聚合全文逐字相等（防「显示的是 A、落盘的是 B」）。
    if (reading.fragments.join('') !== reading.text)
        throw invalid('片段拼回与聚合全文不等（不许落盘）');
    // 结构判据②：空回复不许落盘（团队构造：空小抄无意义；调用方可显式放开）。
    if (options.allowEmpty !== true && reading.text.trim() === '')
        throw invalid('聚合全文为空（空回复不许落盘；确需放行请传 allowEmpty:true）');
    // 业务校验（调用方注入；同步抛与异步拒绝同判 invalid，带原消息）。
    // **必须 await**：`StreamValidate` 允许返回 thenable，若不 await，拒绝会绕过闸变成一条未处理拒绝，
    // 而 `commit` 早已发生——「校验通过才写」就被静默击穿了。
    if (options.validate !== undefined) {
        try {
            await options.validate(reading);
        }
        catch (error) {
            throw invalid(`业务校验不通过：${error instanceof Error ? error.message : String(error)}`);
        }
    }
    // 闸全绿 ⇒ 唯一一次落盘。
    if (options.commit !== undefined)
        await options.commit(reading);
    return Object.freeze({ reading, committed: options.commit !== undefined, displayed });
}
/**
 * 把「打开一条流」造成 `Llm`。
 * - `complete(request)`：**不显示、不落盘**地跑一遍流并返回聚合全文（对端口调用方透明；仍然要见到 `done`，
 *   因此断流一样 reject——端口裁决二「失败只有一种表示」）。
 * - `completeStreaming(request, options)`：边显示边攒，闸后落盘。
 *
 * 本件**不重试**（路由表 `maxRetries` 未载）：断流即 reject，重跑由调用方决定。
 */
export function createStreamingLlm(config) {
    const completeStreaming = async (request, options = {}) => runStream({ ...options, source: config.open(request) });
    return {
        open: (request) => config.open(request),
        completeStreaming,
        async complete(request) {
            const outcome = await completeStreaming(request);
            return outcome.reading.text;
        },
    };
}
/** 把**已经拿到的整段文本**包成一条合法流（非流式适配器接本件时的桥；仍是「一片」）。 */
export async function* singleShot(text) {
    yield { kind: 'delta', text };
    yield { kind: 'done' };
}
//# sourceMappingURL=stream.js.map