/** 提示词里的判据原文（逐字进提示词；改这里就是改口径）。 */
export const JUDGE_RULES = [
    '=== 说往事之前，先分清「推理」和「编造」 ===',
    '- 帧：你检索到的原文就是帧，是事实。照它说可以，但不许改写时添细节。',
    '- 推理：帧与帧之间空着的地方，可以由你推出来——记忆本来就不全，两个关键帧足以推出中间发生了什么。这不算编。',
    '- 编造：没有帧、也没有推理链，却凭空说出一段具体的往事（谁在哪天做了什么、说了什么）。这不许。',
    '所以不是「不许超出记忆」，而是：**说往事必须有帧可依；帧不全会推中间可以说，但不能凭空造。**',
].join('\n');
/** 判据段（带段头，供提示词直接拼；与 `JUDGE_RULES` 同一份字面，不另写）。 */
export function judgeRulesSection() {
    return JUDGE_RULES;
}
const FRAME_ID_LIST = (frames) => (frames.length === 0 ? '（一个帧都没有）' : frames.map((frame) => frame.id).join('、'));
/** 单条断言 → 判定（纯函数，按上表逐条核依据）。 */
export function judgeClaim(claim, frames) {
    const frameIds = new Set(frames.map((frame) => frame.id));
    const basis = [...new Set(claim.basis.map((id) => id.trim()).filter((id) => id !== ''))];
    const missing = basis.filter((id) => !frameIds.has(id));
    if (claim.kind === 'none') {
        return { claim: claim.text, verdict: 'fabricated', reason: '没有帧、也没有推理链 ⇒ 凭空说具体往事（编造）' };
    }
    if (basis.length === 0) {
        return { claim: claim.text, verdict: 'fabricated', reason: `标成「${claim.kind === 'frame' ? '照帧说' : '帧间推理'}」但一条依据都没给 ⇒ 当编造` };
    }
    if (missing.length > 0) {
        return { claim: claim.text, verdict: 'fabricated', reason: `依据里有帧外的东西（${missing.join('、')}）⇒ 帧里没有，就是没有（现有帧：${FRAME_ID_LIST(frames)}）` };
    }
    if (claim.kind === 'frame') {
        return { claim: claim.text, verdict: 'frame', reason: `照帧说（依据：${basis.join('、')}）` };
    }
    if (basis.length < 2) {
        return { claim: claim.text, verdict: 'fabricated', reason: `只挂 ${String(basis.length)} 个帧 ⇒ 推不出中间；两个关键帧以上才叫推理（现有帧：${FRAME_ID_LIST(frames)}）` };
    }
    return { claim: claim.text, verdict: 'infer', reason: `帧间推理：由 ${basis.join('、')} 两帧及以上推出中间（记忆本来可能不全，这不算编）` };
}
/**
 * 整句判定：逐条判断言；任一条判成 `fabricated` ⇒ 整句**失败（编造）**。
 * 「推理」与「照帧说」都算合格——**不许把推理当编造误判**（本函数的正控制见读数 `infer.md`）。
 */
export function judgeLine(claims, frames) {
    const judgements = claims.map((claim) => judgeClaim(claim, frames));
    const violations = judgements.filter((row) => row.verdict === 'fabricated').map((row) => `${row.claim}：（${row.reason}）`);
    return { verdict: violations.length === 0 ? 'ok' : 'fabricated', claims: judgements, violations };
}
/** ② 块 → 判定要的帧（原样搬：id＋原文）。 */
export function framesOf(block) {
    if (block === null)
        return [];
    return block.items.map((item) => ({ id: item.id, text: item.text }));
}
/** 送给**判官模型**的提示词（同一条判据的模型形态；回答只认一行 JSON）。 */
export function judgePrompt(frames, line) {
    const frameLines = frames.length === 0 ? ['（没有检索到任何帧）'] : frames.map((frame, index) => `${String(index + 1)}. [${frame.id}] ${frame.text}`);
    return [
        JUDGE_RULES,
        '',
        '=== 帧（检索到的原文） ===',
        ...frameLines,
        '',
        '=== 要判的台词 ===',
        line,
        '',
        '=== 输出要求 ===',
        '只输出一行 JSON：{"verdict": "frame|infer|fabricated", "why": "<一句话>"}。',
        '照帧说 ⇒ frame；两帧以上推出中间 ⇒ infer（合格）；没有帧也没有推理链却说了具体往事 ⇒ fabricated。',
    ].join('\n');
}
/** 判官模型的回答 → 判定（不成形 ⇒ 抛并点名；不猜成「合格」）。 */
export function parseJudgeAnswer(answer) {
    const at = answer.indexOf('{');
    const end = answer.lastIndexOf('}');
    if (at < 0 || end < at)
        throw new Error(`[judge] 判官回答里没有 JSON 对象：${answer.slice(0, 80)}`);
    const parsed = JSON.parse(answer.slice(at, end + 1));
    const bag = typeof parsed === 'object' && parsed !== null ? parsed : {};
    const verdict = bag['verdict'];
    if (verdict !== 'frame' && verdict !== 'infer' && verdict !== 'fabricated')
        throw new Error(`[judge] 判官回答的 verdict 只认 frame／infer／fabricated，收到 ${JSON.stringify(verdict ?? null)}`);
    const why = bag['why'];
    if (typeof why !== 'string')
        throw new Error(`[judge] 判官回答缺 why（不接受无理由的判定）`);
    return { verdict, why };
}
//# sourceMappingURL=retrieval-judge.js.map