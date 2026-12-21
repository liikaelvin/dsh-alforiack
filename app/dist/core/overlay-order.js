/**
 * core/overlay-order.ts —— 〔H262〕**覆盖顺序写死在代码里**（认知层 → 增益 → 期待）
 *
 * 所有者裁定（逐字）：「评价层要干的事情就是把一个刺激翻译成能被情绪模块处理的形状。二者紧密相连。
 * 先客观判断然后状态覆盖。」对应的三段覆盖顺序是**固定**的，不得颠倒：
 *
 *   a 认知层：认不认得这个说法（不认得 ⇒ 覆盖面停在「读不懂」；只有 `style` ⇒ 不产生推动）
 *   b 增益　：人格（P1/P3/P4/P5）× 关系（S1–S6）逐维放大缩小
 *   c 期待　：他留下未闭合的起 ⇒ 落空时加一笔
 *
 * 本件只做两件事，没有任何数值：
 * - `OVERLAY_ORDER`：唯一一份顺序清单（写死在常量里，别处不许另抄一份）；
 * - `overlaySequencer()`：一个**顺序闸**。每进一段先 `enter(stage)`，顺序不对**当场抛错点名**
 *   （「第 2 段应为『增益』，实际进了『期待』」）——这样「顺序不得颠倒」不是靠注释和自觉，
 *   而是运行时就红。`record(step)` 把「这一段改了什么」逐条记进 `trail`（客观值 → 覆盖后值）。
 *
 * `order`／`trail` 就是 `s5` 读数里的 `overlayOrder`／`overlayTrail` 两格（同一份对象，不另抄）。
 *
 * ## 〔H263〕感受层（`feel`）为什么是「轨迹里有、覆盖顺序里没有」
 * 所有者裁定的完整顺序是：认知层 → 拆（判定）→ **感受（极性）** → 增益 → 期待。其中「拆」发生在认知层之前
 * （客观判断），「感受」是**把客观推动量按状态读一遍**（`core/act-feel.ts`）——它不是「另一道覆盖」，
 * 而是客观判断与覆盖之间的一层换算。故：
 * - `OVERLAY_ORDER`（覆盖三段的先后）**一字未改**；
 * - `trail` 里多一种段名 `'feel'`，由 `recordFeel()` 记，位置被钉死在「认知层之后、增益之前」（记错位置当场抛）。
 */
/** 覆盖三段（顺序即此数组顺序，**不得颠倒**）。 */
export const OVERLAY_ORDER = ['cognition', 'gain', 'expectation'];
export const OVERLAY_LABELS = Object.freeze({
    cognition: '认知层',
    feel: '感受',
    gain: '增益',
    expectation: '期待',
});
const labelOf = (stage) => OVERLAY_LABELS[stage] ?? stage;
/**
 * 造一个顺序闸。
 *
 * 用法（`core/pipeline.ts` 的 act 档）：
 * ```
 * const overlay = overlaySequencer();
 * overlay.enter('cognition');   // 认知层覆盖；真改了才 record
 * overlay.enter('gain');        // 人格/关系逐维增益；真改了才 record
 * overlay.enter('expectation'); // 落空并入；真改了才 record
 * ```
 */
export function overlaySequencer() {
    const order = [];
    const trail = [];
    return {
        order,
        trail,
        enter(stage) {
            const at = order.length;
            const want = OVERLAY_ORDER[at];
            if (want === undefined) {
                throw new Error(`[overlay-order] 覆盖只有 ${String(OVERLAY_ORDER.length)} 段（${OVERLAY_ORDER.map(labelOf).join('→')}），第 ${String(at + 1)} 次 enter 没位置：实际进了「${labelOf(stage)}」`);
            }
            if (want !== stage) {
                throw new Error(`[overlay-order] 覆盖顺序写死为 ${OVERLAY_ORDER.map(labelOf).join('→')}（不得颠倒）：第 ${String(at + 1)} 段应为「${labelOf(want)}」，实际进了「${labelOf(stage)}」`);
            }
            order.push(stage);
        },
        record(step) {
            const current = order[order.length - 1];
            if (current !== step.stage) {
                throw new Error(`[overlay-order] 这一条要记到「${labelOf(step.stage)}」，可当前段是「${current === undefined ? '（还没进任何段）' : labelOf(current)}」⇒ 覆盖轨迹与执行顺序对不上，拒绝记录`);
            }
            trail.push(Object.freeze({ ...step }));
        },
        recordFeel(step) {
            const current = order[order.length - 1];
            if (current !== 'cognition') {
                throw new Error(`[overlay-order] 感受层只许记在「认知层」之后、「增益」之前：当前段是「${current === undefined ? '（还没进任何段）' : labelOf(current)}」⇒ 拒绝记录（顺序写死为 认知层→感受→增益→期待）`);
            }
            trail.push(Object.freeze({ ...step, stage: 'feel' }));
        },
    };
}
//# sourceMappingURL=overlay-order.js.map