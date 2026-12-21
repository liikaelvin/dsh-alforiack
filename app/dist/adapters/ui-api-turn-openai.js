/**
 * `ui-api-turn-openai.ts` —— **世界消息出话体** 与 **OpenAI 兼容端点的内部入口**（都只包既有链）。
 */
import { turnHandler } from './ui-api-turn-handler.js';
import { runTurnRound } from './ui-api-turn-round.js';
import { withTurnSlot } from './turn-slot.js';
/**
 * `C1`／`R2`：**世界消息的出话体**——与 `POST /turn` 那条链**同一个实现**
 * （`runTurnRound`：`runSnapshotTurn` 跑 1→16 段 → `composeReplyFromReadings` 出话），只是这句话由**世界**说。
 *
 * - 入参已由装配归一（`dialogueRequestOf`：与 `user.said` 逐字段同形：`sentence`／`who`／`replyWho`／
 *   `deadlineEpochSeconds`／`worldKind`）；
 * - 截止时刻**必须**由宿主给（`/app/open?deadlineEpochSeconds=…`）——缺 ⇒ 当场抛（本层不自造预算）；
 * - 出话体返回空文本 ⇒ `dialogue` 模块当场抛（空文本不算回应，不替她编一句）；
 * - **不写盘**：断面落盘仍由管线／入口各自既有的那一处做（不新增写入口）。
 */
export function worldDialogueComposeOf(config) {
    return async ({ request, now }) => {
        if (config.session.archive === null)
            throw new Error('世界消息进对话链：尚未写档案（不替她编一句）');
        const deadline = request.deadlineEpochSeconds;
        if (deadline === null)
            throw new Error('世界消息进对话链：缺宿主给的截止时刻（/app/open?deadlineEpochSeconds=…；本层不自造预算）');
        // 〔R110·B-37〕`now`＝`DialogueCompose` 的 `now`（main 的 `handle({now})`，即本轮 `roundAt`）——转给沉淀腿当「现在」。
        const round = await runTurnRound(config, { sentence: request.sentence, deadlineEpochSeconds: deadline, body: null, roundAt: now });
        return { text: round.reply.text, used: [...round.reply.used], gaps: [...round.reply.gaps] };
    };
}
/**
 * 〔R24〕**把一轮对话包给 OpenAI 兼容端点**：内部**不新写说话逻辑**——就是 `POST /turn` 的同一个
 * `turnHandler`（同一条 `createSignalBridge` → `main.pump()` → `runTurnRound` 链：装状态 → 表达层两段 →
 * 调底层模型 → 写回轮档/断面）。本函数只把未定型的返回**收窄成读数**，一个字段都不另算。
 *
 * - 截止时刻**必须由调用方（宿主）给**（与 `/turn` 同口径：`core/turn.ts` 不发明预算）；
 * - 失败（装配没产出／写档失败等）**原样抛**（与 `/turn` 一样折成 500，不吞、不编一句）。
 */
export async function turnForOpenAi(config, input) {
    // 〔并发〕与 `POST /turn` 共用同一道前台串行闸（两条都新建 main、都读改写断面）。
    const raw = await withTurnSlot(config.log ?? (() => undefined), () => turnHandler(config, { body: { sentence: input.sentence, deadlineEpochSeconds: input.deadlineEpochSeconds } }));
    const body = raw;
    const reply = body.readings?.reply ?? {};
    const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
    return {
        messageId: typeof body.messageId === 'string' ? body.messageId : '',
        duplicate: body.duplicate === true,
        response: typeof body.response === 'string' ? body.response : '',
        replySource: typeof body.replySource === 'string' ? body.replySource : '',
        readings: {
            reply: {
                refusal: reply.refusal === true,
                used: strings(reply.used),
                gaps: strings(reply.gaps),
                expressionPrompt: typeof reply.expressionPrompt === 'string' ? reply.expressionPrompt : '',
                expressionGap: strings(reply.expressionGap),
            },
        },
    };
}
//# sourceMappingURL=ui-api-turn-openai.js.map