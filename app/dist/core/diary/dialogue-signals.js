export function rereadPathVerdict(effects) {
    if (effects.memoryScoreWrites.length > 0) {
        throw new Error('重读不是一条「日记 → 记忆」的写边 —— L302:日记**不写记忆碎片的分数**(L303「只有检索改变分数」)');
    }
    if (effects.reEvaluation && !effects.newEmotionReaction) {
        throw new Error('L299–301:「重新评价」**没有单独机制**,只能由重读触发的新情绪间接实现 ⇒ 无新情绪即无这条路');
    }
    return { code: 'reread-via-retrieval', reason: '重读走的是**检索**(L304–305)⇒ 可刷新激活值,而这仍然不是"日记写记忆"' };
}
/** **D11 · §5 与对话的关系**：L313「日记是她的私人空间。她**不会主动**把日记内容拿给 用户 看。除非:」⇒ 例外**只此三条**：
 * L315「- 用户 明确要求看某篇日记」／L316「- **她主动选择分享**」／L317「- 日记内容通过记忆系统被间接检索到(**但她有权说"这个不想说"**)」；L319「## 5.2 影响对话的三条路径」＋L323–325 表行「**自我认知**」「**情感底色**」「**主动提及**」。 */
export const DIALOGUE_DISPLAY_REASONS = ['用户 明确要求看某篇日记', '她主动选择分享', '日记内容通过记忆系统被间接检索到'];
export const DIALOGUE_INFLUENCE_PATHS = ['自我认知', '情感底色', '主动提及'];
export function assertDisplayReason(reason) {
    if (!DIALOGUE_DISPLAY_REASONS.includes(reason))
        throw new Error(`「${reason}」不在 L315–317 三条例外内 ⇒ 日记不主动展示(L313):未载即拒`);
    return reason;
}
export function assertInfluencePaths(rows) {
    const got = rows.map((row) => row.path).sort().join('/');
    if (got !== [...DIALOGUE_INFLUENCE_PATHS].sort().join('/')) {
        throw new Error(`影响对话的路径**恰三条**(L319「## 5.2 影响对话的三条路径」／L323–325)⇒ 实为 ${got}`);
    }
    if (rows.some((row) => row.mechanism.trim() === ''))
        throw new Error('L321–325 表每行两列(路径|机制)⇒ 缺机制不成立');
    return rows;
}
export function repeatDensitySignals(themes, windows, thresholds) {
    if (!Number.isFinite(thresholds.repeatCount) || thresholds.repeatCount <= 0
        || !Number.isFinite(thresholds.densityRatio) || thresholds.densityRatio <= 0) {
        throw new Error('「反复书写」与「密度激增」的量未载(L525–526 只给形状)⇒ 阈值由调用方给,本件不设默认值');
    }
    return { repeatedThemes: themes.filter((t) => t.count >= thresholds.repeatCount).map((t) => t.theme),
        emotionEvidence: windows.filter((w) => w.baselineEntries > 0 && w.entries / w.baselineEntries >= thresholds.densityRatio).map((w) => w.label) };
}
//# sourceMappingURL=dialogue-signals.js.map