/**
 * core/idle/prompt.ts —— **空闲提示词＝总提示词，只换"用户原话"那一格**〔B-28〕
 *
 * ## 所有者定稿（`team/spec-idle-loop.md` §〇，逐字）
 * 「这一段提示词应该直接接在总提示词的后面，替换掉用户信息的位置？」⇒ 是。
 * ```
 * 空闲循环**不是**一份独立的系统提示词。
 * 它就是**平时的说话提示词**（六行纪律 ＋ 她此刻 ＋ 她和他之间 ＋ 称呼 ＋ …），
 * 只在"用户原话"那个位置上，**换掉**：
 *   平时：  [总提示词各块] ／ 他这句话 ／ 输出要求
 *   空闲：  [总提示词各块] ／ **空闲指令（§一 那段）** ／ 输出要求
 * ⇒ 实现上＝`assembleSpeech` 的 sentence 槽换成 idle 指令块（不许另起一套提示词）
 * ```
 *
 * ## 本件怎么落这条（没有第二份骨架）
 * 唯一拼装口仍是 `core/prompt/render.ts:renderPrompt(…, 'speech', …)`（内部走 `assembleSpeech`→`speechPromptOf`）。
 * 本件只做**一件事**：把材料里的 `sentence` 槽（＝他的原话）**换**成"那一格"的内容，
 * 别的材料（她是谁／她此刻／她和他之间／说话方式／世界／称呼…）**原封不动**。
 * ⇒ 两段提示词的差别**结构上只可能**在那一格；本件不拼任何固定块、不写任何纪律行。
 *
 * ## 用在哪
 * - 循环（`core/idle/cycle.ts`）的 `speech` 依赖：每次迭代拿到"那一格"的正文 ⇒ 本件给出总提示词全文；
 * - 对照（验收①）：`idleSpeechPairOf` 同一份材料渲两遍（平时／空闲），供 diff 判"只差一格"。
 */
import { fixedMaterials, renderPrompt, SPEECH_HEAD_LINES, } from '../prompt/index.js';
/**
 * **把"那一格"装回总提示词**：材料原样，只把 `sentence` 槽换成 `cell`。
 *
 * 纪律（本件不做的三件事）：
 * - 不另拼头部（头部只从 `renderPrompt` 来）；
 * - 不动其它材料（对象浅拷一份、只改 `sentence` 键）；
 * - 不把 `cell` 追加在第 ⑤ 块之后（它是第 ③ 块，位置由渲染器定）。
 */
export function idleSpeechOf(input) {
    const cell = input.cell;
    if (typeof cell !== 'string' || cell.trim() === '') {
        throw new Error('[idle/prompt] "那一格"不许是空的（空闲指令段逐字在 core/idle/spec.ts；空⇒会退化成"没人说话"的空白提示词）');
    }
    const index = input.index ?? 1;
    if (!Number.isInteger(index) || index < 1) {
        throw new Error(`[idle/prompt] index 必须是 ≥1 的整数（实得 ${JSON.stringify(index)}）`);
    }
    // 只改这一格：别的材料一个字不动（浅拷，不深改）
    const materials = { ...input.materials, sentence: cell };
    // 用户轮也取这一格：`renderPrompt` 的 messages 由 `ctx.userMessage ?? materials.sentence` 派生，
    // 这里显式给 `cell` —— 平时那份给的是他的原话，同一条派生路。
    const ctx = { ...input.ctx, userMessage: cell };
    const rendered = renderPrompt(fixedMaterials(materials), 'speech', ctx);
    return { index, cell, system: rendered.system, messages: rendered.messages, rendered };
}
/**
 * 同一份材料渲两遍（平时／空闲）——**验收①的唯一来路**：
 * 两次都过 `renderPrompt('speech')`，除 `sentence` 槽外入参完全相同 ⇒ diff 只可能落在那一格。
 */
export function idleSpeechPairOf(input) {
    const normal = renderPrompt(fixedMaterials(input.materials), 'speech', input.ctx);
    return { normal, idle: idleSpeechOf(input) };
}
/**
 * 装配侧的现成接法：`speech: idleSpeechFactoryOf({ materials, ctx })`
 * ⇒ `core/idle/cycle.ts:IdleCycleDeps.speech` 的签名，每次迭代只换那一格。
 */
export function idleSpeechFactoryOf(input) {
    return (cell, index) => idleSpeechOf({ ...input, cell, index });
}
/** 总提示词开头那几行（判据只看这一份数组，不写死行数；`render.ts:SPEECH_HEAD_LINES` 是唯一出处）。 */
export const IDLE_SPEECH_HEAD_LINES = SPEECH_HEAD_LINES;
//# sourceMappingURL=prompt.js.map