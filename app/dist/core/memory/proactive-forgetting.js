/**
 * core/memory/proactive-forgetting.ts —— **主动遗忘＝模型的决定**（资产 `记忆系统.md` **L343–348**）
 *
 * ## 出处（原样句）
 * - L345「模型可以在推演时**决定遗忘**某段记忆。」
 * - L347「它不是情绪或强度的自动结果，是**她自己的一个决定**——」
 * - L348「有些事她记得住，但她选择不留。具体说法是实例数据。」
 * - L140（上下游表）「**需要模型** | **部分** —— 提取候选、**主动遗忘**、核心记忆替换…」
 * - 判定出处：`design-code-pending-master.md` MEM 片「L343~L348︱N｜主动遗忘＝模型的决定｜/」（落点 `/`）。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前（**本文件落盘之前**）：`grep -rn "决定遗忘\|主动遗忘\|forgetDecision" app/src` ⇒ **0 命中**（当时
 *   `core/memory` 下提「遗忘」的只有 `oblivion.ts` / `natural-forgetting.ts`，两者都是**候选／强度驱动**的自动通路）
 *   ⇒ 「由模型决定」这条通路无落点。（该检索式现在会命中的**唯一**原因就是本文件自身，故口径写明「落盘之前」。）
 * 现在：`applyProactiveForgetting()` 把**判定与其执行**分开——只执行**被检出且被判「忘」**的条目；
 *   漏判的条目**列进 `undecided`**（不静默当成保留、也不替模型补判）。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：没有阈值、没有条数上限、没有「决定」的算法（L348「具体说法是实例数据」）。
 * 「忘不忘」是**模型给的 `verdict`**，本文件不做任何自动判定（否则代码就替模型做了决定）。
 *
 * ⚠️ 与 `./natural-forgetting.js` 的关系：那边是**自然遗忘**（随时间上升，非模型），
 *   本文件是**主动遗忘**（模型的决定）。两条通路**不合并**（L347「不是情绪或强度的自动结果」）。
 */
import { undeterminedBecause } from '../numeric/undetermined.js';
/** 两个决定值（资产 L345 的二分：「决定遗忘」↔ 不决定）。 */
export const PROACTIVE_FORGETTING_VERDICTS = ['忘', '留'];
/** 该通路**不接受**自动驱动（L347 原样句）。 */
export const PROACTIVE_FORGETTING_IS_A_CHOICE = '它不是情绪或强度的自动结果，是她自己的一个决定(L347)';
/**
 * **主动遗忘**：只执行「被检出 ∧ 被判『忘』」的条目，其余原样保留。
 *
 * 拒收（**必须能真报错**）：
 * - `detectedIds` 里出现**不在库中**的 id ⇒ **抛错**（不能忘一条不存在的记忆）;
 * - `verdicts` 的键**不在 `detectedIds` 里**（＝对没检出的条目下决定）⇒ **抛错**;
 * - `detectedIds` 有重复 ⇒ **抛错**（同一条不重复决定）。
 */
export function applyProactiveForgetting(input) {
    const known = new Set(input.library.map((entry) => entry.id));
    const seen = new Set();
    for (const id of input.detectedIds) {
        if (seen.has(id))
            throw new Error(`主动遗忘的检出列表里有重复 id:${id}(同一条不重复决定)`);
        seen.add(id);
        if (!known.has(id))
            throw new Error(`主动遗忘只能忘库中已有的记忆，收到不在库中的 id:${id}`);
    }
    for (const id of Object.keys(input.verdicts)) {
        if (!seen.has(id)) {
            throw new Error(`主动遗忘的决定必须针对被检出的条目(L140「提取候选、主动遗忘」)，${id} 不在检出列表里`);
        }
    }
    const forgottenIds = [];
    const keptIds = [];
    const undecidedIds = [];
    const invalidVerdictIds = [];
    for (const id of input.detectedIds) {
        const verdict = input.verdicts[id];
        if (verdict === undefined) {
            undecidedIds.push(id);
            continue;
        }
        if (verdict !== '忘' && verdict !== '留') {
            invalidVerdictIds.push(id);
            continue;
        }
        if (verdict === '忘')
            forgottenIds.push(id);
        else
            keptIds.push(id);
    }
    const forgotten = new Set(forgottenIds);
    const library = input.library.filter((entry) => !forgotten.has(entry.id));
    const rationale = typeof input.rationale === 'string' && input.rationale !== ''
        ? { status: 'resolved', value: input.rationale }
        : undeterminedBecause('主动遗忘的说明属实例数据(L348「具体说法是实例数据」)⇒ 由调用方给，本函数不代拟');
    return {
        library,
        outcome: {
            forgottenIds,
            keptIds,
            undecidedIds,
            invalidVerdictIds,
            verdicts: { ...input.verdicts },
            choiceNote: PROACTIVE_FORGETTING_IS_A_CHOICE,
            rationale,
        },
    };
}
//# sourceMappingURL=proactive-forgetting.js.map