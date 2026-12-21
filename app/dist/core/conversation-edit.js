/**
 * core/conversation-edit.ts —— **编辑／重新生成／继续生成**的判据（④，纯函数）
 *
 * 出处：`chat-demo` 的 `ChatInput`／`ReplyArea` 里那三个动作（编辑消息、重新生成、继续生成）。
 * 它做的是 UI＋请求；**我们这边真正要定的是"从哪一轮开始重来、旧的那几轮怎么处理"**，
 * 所以本件只出**计划**：保留哪些轮、丢哪些轮、继续生成时把哪一段当"已说出口的话"。
 *
 * 纪律：
 * - 不读时钟、不读盘、不改入参；
 * - **编辑/重生成必然截断后面的轮**（对话是有序的，后面那些轮是建立在旧话之上的）；
 * - 截断出来的轮**不删原文**——调用方负责先备份（与 ⑥ 的 `backupRequired` 同一口径）。
 */
const sortedOf = (turns) => [...turns].sort((a, b) => a.n - b.n);
/** 编辑第 `n` 轮的用户话：它之前的保留，它之后的全部截断，`n` 本身换成新话重跑。 */
export function planEdit(turns, n, newSentence) {
    const sorted = sortedOf(turns);
    const keep = sorted.filter((turn) => turn.n < n);
    const dropped = sorted.filter((turn) => turn.n >= n);
    return {
        keep,
        dropped,
        sentence: newSentence,
        prefill: null,
        note: `从第 ${String(n)} 轮改起：保留 ${String(keep.length)} 轮，截断 ${String(dropped.length)} 轮（先备份）。`,
    };
}
/** 重新生成第 `n` 轮的回答：保留前 `n-1` 轮，把第 `n` 轮的用户话原样再发一次。 */
export function planRegenerate(turns, n) {
    const sorted = sortedOf(turns);
    const target = sorted.find((turn) => turn.n === n);
    const keep = sorted.filter((turn) => turn.n < n);
    const dropped = sorted.filter((turn) => turn.n >= n);
    return {
        keep,
        dropped,
        sentence: target?.sentence ?? '',
        prefill: null,
        note: `重生成第 ${String(n)} 轮的回答：保留 ${String(keep.length)} 轮，截断 ${String(dropped.length)} 轮（先备份）。`,
    };
}
/** 继续生成：不截断任何轮，把最后一轮她已说出口的话当"已开头的回答"接下去。 */
export function planContinue(turns) {
    const sorted = sortedOf(turns);
    const last = sorted.length === 0 ? null : sorted[sorted.length - 1];
    const spoken = last === null ? '' : last.replies.join('');
    return {
        keep: sorted,
        dropped: [],
        sentence: last?.sentence ?? '',
        prefill: spoken === '' ? null : spoken,
        note: spoken === '' ? '没有可继续的内容（最后一轮她还没说话）。' : '继续写上一句没说完的话。',
    };
}
//# sourceMappingURL=conversation-edit.js.map