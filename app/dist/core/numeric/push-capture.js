/**
 * core/numeric/push-capture.ts —— 情绪一步的**中间量**落进回合对象（C2；不另算一份）
 *
 * 口径：`push_d`／`headroom_d`／`g(d)`／`Δ_d`／合成后值**各自一格**，写进 `TurnContext` 同一份对象；
 * 计算与记录同源 —— 中间量取自 `layerContinuousStepDetail`（`inertia-layer.ts` 唯一那算式），
 * 合成值取自 `composeDimension`（`segments/steps.ts:emotionDimStep` 用的同一个函数、同一组入参）。
 * **不发明数值**：`β`／`k`／`r`／`bounds` 全由调用方给；`headroom_d` 的口径（到上界还是到下界的余量）
 * 仓库内**无出处** ⇒ 只收调用方给的值，缺 ⇒ 记 gap、不写该格（不按 0 顶、不自造）。
 */
import { composeDimension } from './compose.js';
import { layerContinuousStepDetail } from './inertia-layer.js';
import { undeterminedWithReason } from './undetermined.js';
/** 算一维、写五格（同一份算式；不写门槛值、不判冲击）。 */
export function captureEmotionDimStep(ctx, dim, input) {
    const d = input.current - input.resting;
    const gaps = [];
    const detail = layerContinuousStepDetail('emotion', { s: input.s, d, beta: input.beta, gain: input.gain, rate: input.rate });
    if (detail.status !== 'resolved')
        return { composed: undeterminedWithReason(detail.reason), intermediates: {}, written: [], gaps: [`${dim}:${detail.reason}`] };
    const m = detail.value;
    const composed = composeDimension({ baseline: input.current, stains: [m.delta], bounds: input.bounds });
    const written = [];
    ctx.setPush(dim, m.push);
    written.push(`pushes.${dim}`);
    ctx.setStiffness(dim, m.g);
    written.push(`stiffness.${dim}`);
    ctx.setDelta(dim, m.delta);
    written.push(`deltas.${dim}`);
    const headroom = input.headroom;
    if (typeof headroom === 'number' && Number.isFinite(headroom)) {
        ctx.setHeadroom(dim, headroom);
        written.push(`headrooms.${dim}`);
    }
    else
        gaps.push(`${dim}:headroom_d 未给（口径无出处：本件不自己算）⇒ 该格未写、r_d 无定义`);
    if (composed.status === 'resolved') {
        ctx.setComposed(dim, composed.value);
        written.push(`composed.${dim}`);
    }
    else
        gaps.push(`${dim}:合成未定（${composed.reason}）`);
    return { composed, intermediates: { rawPush: m.rawPush, g: m.g, push: m.push, decay: m.decay, delta: m.delta }, written, gaps };
}
/** 一段多维：逐维写；整段是否可判冲击由 `shock.ts:judgeAppraisalShock` 读同一份 `ctx`（本件不判）。 */
export function captureEmotionStep(ctx, perDim) {
    const ids = Object.keys(perDim);
    if (ids.length === 0)
        return { written: [], gaps: ['一个维度都没有给（不按空集充当已并发写）'] };
    const written = [];
    const gaps = [];
    for (const dim of ids) {
        const one = captureEmotionDimStep(ctx, dim, perDim[dim]);
        written.push(...one.written);
        gaps.push(...one.gaps);
    }
    return { written, gaps };
}
//# sourceMappingURL=push-capture.js.map