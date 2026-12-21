/**
 * core/turn.ts —— **最小闭环编排**(核心侧)
 *
 * 一句话进来 → 注入 → 一次模型调用 → 一句话出去(`team/spec-stage1.md` §1)。
 *
 * 用到的端口:`Llm`(一次调用;异步;失败只有一种表示 = reject)与 `ClockSource`
 * (算截止时刻;core 定策略、适配器执行)—— 见 `team/spec-stage1.md` §3。
 * **不用**:定时端口(阶段 1 无按点任务)、存储端口(状态从文件读属宿主侧动作)。
 *
 * ★ 零真实定时器、零轮次计数:本文件的全部时间输入都来自 `ClockSource.now()` 与
 *   宿主给定的**绝对时刻**(`TurnInput.deadline`)。
 */
import { computeWindowStats } from './numeric/window-stats.js';
import { evaluateWindowDrift, isHelplessnessPattern } from './numeric/window-drift.js';
import { assembleInjection } from './injection.js';
import { affectionOfEmotion, expressionProfileOf } from './segments/steps.js';
import { worldBriefOf } from './perception/perceive.js';
import { forgettingOfLibrary, loadForgettingCurve } from './memory/forgetting-state.js';
import { DeltaT } from './time.js';
/** 把本轮的十维取值折成**一个窗口样本**(轮号＝历史里下一轮;时基＝轮)。 */
function collectWindowSamples(input) {
    const last = input.history[input.history.length - 1];
    const nextRound = last === undefined ? 1 : last.roundIndex + 1;
    // 时刻**由事件入口给**(2026-10-16 裁定):`nextRound` 是**轮序号**(用户回合＝事件,不是时间),
    // 而 `atEpochSeconds` 必须是**真实时刻** ⇒ 原 `last.atEpochSeconds + 1` 已删(凭空造时刻)。
    return [...input.history, { roundIndex: nextRound, atEpochSeconds: input.atEpochSeconds, values: input.emotionValues }];
}
/** 一轮里**真跑**的那一步（模型调用 ＋ 可选相位 G 窗口步）。被拒时它**一次都不跑**。 */
async function modelStep(deps, input, request) {
    const response = await deps.llm.complete(request);
    // 相位 G 的**情绪窗口步**(可选):五量 ＋ 映射表 ＋ 无助形状;判定线未载 ⇒ 如实 `undetermined`。
    let window;
    if (input.window !== undefined) {
        const samples = collectWindowSamples(input.window);
        const stats = computeWindowStats(samples, input.window.config);
        const levels = input.window.levels;
        const missingLevels = {
            status: 'undetermined',
            reason: '判定线(WindowLevels)未由调用方给出 ⇒ 不补默认线(spec-fix-mememo §3)',
        };
        const usable = stats.status === 'resolved' && levels !== null;
        window = {
            samples,
            stats,
            effects: usable ? evaluateWindowDrift(stats.value, levels) : missingLevels,
            helplessness: usable ? isHelplessnessPattern(stats.value, levels) : missingLevels,
        };
    }
    return { response, window };
}
/** 感情一步（管道 7）：**实现唯一份在 `segments/steps.ts:affectionOfEmotion`**（U4-c 去重），
 *  本件只做形状转换。初值／基线／区间与 θ／C／r／β／k 由数据件取；缺项真抛（不按 0 顶）。 */
function affectionStepOf(input) {
    const { classId, current, impact, step } = affectionOfEmotion(input.emotion, input.resting, input.paths ?? {});
    return {
        classId, current, after: step.after, changed: step.changed,
        impact, deltas: step.impact?.deltas ?? {}, consolidation: step.consolidation, gaps: step.gaps,
    };
}
/**
 * 管道 11：**上游取值 → 六维**（`core/expression-derivation.ts`，合成式不重写）。
 *
 * 上游 ＝ `state.emotion`（状态文件自带的那份；情绪十维／派生量）**被** `input.expression.upstream`
 * **覆盖叠加**（显式入参优先）。**上游为空 ⇒ `undefined`** ⇒ 调用方仍用落盘六维（改前逐字相同）。
 * 熔断（`fuse` 真）⇒ 六维＝**基线**（`spec-expression-derivation` §3「覆盖，短路合成式」），不跑派生。
 */
function expressionOf(input) {
    const upstream = { ...(input.state.emotion ?? {}), ...(input.expression?.upstream ?? {}) };
    if (Object.keys(upstream).length === 0)
        return undefined;
    if (input.expression?.fuse === true) {
        return {
            profile: input.state.expression,
            addressRoute: { hit: 3, reason: '熔断标志为真 ⇒ 六维＝基线（覆盖，不跑合成式）' },
            gaps: ['熔断期间六维＝基线（理论总纲 L631）⇒ 上游取值不参与合成'],
        };
    }
    return expressionProfileOf({
        baseline: input.state.expression,
        weights: input.expression?.weights ?? null,
        upstream,
        apprImportance: input.expression?.apprImportance,
        perceptionLandingE: input.expression?.perceptionLandingE,
        addressThresholds: input.expression?.addressThresholds,
        emotionStrength: input.expression?.emotionStrength,
    });
}
/** 跑一次完整闭环。**先过次元壁，再跑这一轮**（管道 15）。 */
export async function runTurn(deps, input) {
    const startedAt = deps.clock.now();
    const budget = DeltaT.between(startedAt, input.deadline);
    // 管道 12:世界状态只经**感知层的那一条门**取(本层不 import `core/world/**`);
    // 不给 `world` ⇒ 不算、注入里无该断面(与改前逐字相同)。
    const world = input.world === undefined ? undefined : worldBriefOf(input.world);
    // 管道 10:真实 Δt → 遗忘度(时刻取时钟端口,不另造时刻);读数只落 `TurnResult.forgetting`。
    const forgetting = input.forgetting === undefined
        ? undefined
        : forgettingOfLibrary(input.forgetting.library, startedAt.epochSeconds, input.forgetting.curve ?? loadForgettingCurve(), input.forgetting.threshold);
    // 管道 11:五标量＋称呼由**上游取值**派生(不给上游 ⇒ 仍渲染落盘六维,逐字不变)。
    const expression = expressionOf(input);
    const injectedState = expression === undefined ? input.state : { ...input.state, expression: expression.profile };
    const injection = assembleInjection(input.archive, injectedState, input.constraint, world?.section);
    const request = {
        system: injection.text,
        messages: [{ role: 'user', content: input.sentence }],
        deadline: input.deadline,
    };
    /* 〔TASK-JAILBREAK-S15〕**管道 15 已退役**：语义墙（问模型「是不是命令改写她」）不再存在。
     * 旧链现在与产品路一致：不拦话、不额外调模型；防越狱靠提示词硬规矩＋s15 确定性输入筛＋输出泄露检查。
     * `input.wall` 与 `deps.semantic` 一并删掉（传了也是死参数）。 */
    const turnRun = await modelStep(deps, input, request);
    // 管道 7:感情一步(**上游情绪＝调用方测试输入**,产品侧无来源;被拒的句子不推进感情)。
    const affection = input.affection === undefined ? undefined : affectionStepOf(input.affection);
    const base = { startedAt, deadline: input.deadline, budget, injection, request, world, forgetting, affection, expression };
    return { ...base, ...turnRun, refusal: null };
}
//# sourceMappingURL=turn.js.map