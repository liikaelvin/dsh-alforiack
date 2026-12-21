/**
 * core/workbench/background.ts —— **后台固定子循环**（两层工作台的隐形面；纯函数＋注入）
 *
 * 口径出处：`team/spec-workbench-v2.md` §二。六步**固定按序**：
 *
 * | 序 | id | 做什么 | 什么时候跑 |
 * |---|---|---|---|
 * | ① | `writeBack` | 写回（句子进时段） | 每轮 |
 * | ② | `summarize` | 摘要落桩（时段收尾） | 时段收尾 |
 * | ③ | `emotion` | 情绪推进 | 每轮 |
 * | ④ | `impulse` | 冲击检测 | 每轮 |
 * | ⑤ | `creed` | 信念（征兆触发） | 征兆触发 |
 * | ⑥ | `growth` | 成长（升核心时） | 升核心 |
 *
 * ## 唯一的硬纪律
 * **任一步失败不影响前台**：某步抛错 ⇒ 该步记 `ok:false`、`why` 带错误原文、进 `pending`，
 * **然后继续下一步**；`runBackgroundSteps` 自己**永不抛**（除非入参本身坏：未知步名／不是函数 —— 那是装配错，
 * 不是运行期失败，必须当场红）。「该步要不要跑」由注入的步自己决定：返回 `{skipped:true, why}` 即跳过，
 * 跳过的步**不进 pending**（跳过不是失败）。
 *
 * ## 本件不做什么
 * - **不**决定六步的业务内容（由注入的步实现；本件只排顺序、隔离失败、记读数）；
 * - **不**读写盘、**不**读钟、**不**自己造 pending 队列（pending 是**本轮的返回值**，落盘由调用侧定）；
 * - **不**接 `/turn`、不改现有链（本单只做骨架与测度）。
 */
/** 六步的固定顺序（改顺序＝改规格，必须同步改 `team/spec-workbench-v2.md` §二）。 */
export const BACKGROUND_STEP_ORDER = [
    'writeBack',
    'summarize',
    'emotion',
    'impulse',
    'creed',
    'growth',
];
/** 步名的人话（读数与报告用；不参与判据）。 */
export const BACKGROUND_STEP_LABELS = {
    writeBack: '①写回',
    summarize: '②摘要落桩（时段收尾）',
    emotion: '③情绪推进',
    impulse: '④冲击检测',
    creed: '⑤信念（征兆触发）',
    growth: '⑥成长（升核心时）',
};
const isStepId = (value) => BACKGROUND_STEP_ORDER.includes(value);
/**
 * 按序跑六步。**永不抛**：单步抛错 ⇒ 记 `ok:false` 并继续。
 * 入参坏（步名拼错／给了个不是函数的东西）⇒ 抛——那是装配错，必须在启动期红，不许当「运行期失败」吞掉。
 */
export async function runBackgroundSteps(deps) {
    if (deps === null || typeof deps !== 'object' || deps.steps === null || typeof deps.steps !== 'object') {
        throw new Error('runBackgroundSteps 需要 { steps }（步实现表；可以只给一部分）');
    }
    for (const [id, step] of Object.entries(deps.steps)) {
        if (!isStepId(id)) {
            throw new Error(`未知后台步名：${JSON.stringify(id)}（只认 ${BACKGROUND_STEP_ORDER.join('／')}）`);
        }
        if (step !== undefined && typeof step !== 'function') {
            throw new Error(`后台步 ${id} 必须是函数，实得 ${typeof step}`);
        }
    }
    const steps = [];
    const pending = [];
    for (const id of BACKGROUND_STEP_ORDER) {
        const label = BACKGROUND_STEP_LABELS[id];
        const step = deps.steps[id];
        if (step === undefined) {
            steps.push({ id, label, ok: true, skipped: true, why: '未注入' });
            continue;
        }
        try {
            const outcome = await step();
            const skipped = outcome !== undefined && outcome !== null && outcome.skipped === true;
            const why = outcome !== undefined && outcome !== null && typeof outcome.why === 'string' ? outcome.why : null;
            steps.push({ id, label, ok: true, skipped, why });
        }
        catch (error) {
            const why = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
            steps.push({ id, label, ok: false, skipped: false, why });
            pending.push({ id, label, why });
            if (deps.onStepError !== undefined) {
                try {
                    deps.onStepError(id, error);
                }
                catch {
                    // 观察口自己抛错也算后台内部事：吞掉，不许回流打断前台（纪律：后台失败不影响前台）。
                }
            }
        }
    }
    const failed = pending.length;
    const skipped = steps.filter((step) => step.skipped).length;
    return { steps, pending, failed, skipped, allOk: failed === 0 && skipped === 0 };
}
//# sourceMappingURL=background.js.map