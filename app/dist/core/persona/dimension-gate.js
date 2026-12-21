/**
 * core/persona/dimension-gate.ts —— 「类型库入库前」判据一 ＋ 两条判据的登记面（只读）
 *
 * 出处（原样句）：`人格分类.md` **L372**「## 判据一:跨理论不重复计数」／**L374**「同一根轴不许在两套理论里各取一次。」／
 * **L380–L381**「**操作形式**:类型库每进一个新维度,必须能回答 **"它与已在库里的哪一根轴的相关是多少"**——答不出,就不进。」／
 * 判据二见同目录 `zero-time-constant.ts`（`人格分类.md` L383–L389）。
 *
 * 对账片 `design-code-personality-class.md` 标**未见**（「无入库前关卡」）；`design-code-pending-master.md` 出处格＝
 * PL「L372~L381︱N」。⇒ 本文件只落**声明面 ＋ 「缺声明即抛」**：**不含任何数值／阈值／判分线**，
 * 「相关是多少」只收**声明文本**（数值未裁 ⇒ 不存数值）；本文件**不做**准入登记表、不改任何参数表。
 */
export const ADMISSION_CRITERIA = [
    { id: 'cross-theory-uniqueness', ask: '它与已在库里的哪一根轴的相关是多少', source: '人格分类.md L380–L381' },
    { id: 'zero-or-time-constant', ask: '她停在哪（零点 / 基线）／她多久回到那儿 / 多久变过去（时间常数 / 速率）', source: '人格分类.md L383–L389' },
];
/** 判据一未答（**必须真抛**）。 */
export class DimensionAdmissionError extends Error {
}
const declared = (text) => typeof text === 'string' && text.trim() !== '';
/** 判据一（L380–L381）：「答不出,就不进」。 */
export function checkCriterionOne(candidate) {
    const answer = candidate.crossTheory;
    if (answer === undefined || !declared(answer.axisId) || !declared(answer.answer)) {
        throw new DimensionAdmissionError(`${candidate.id}: 判据一未答 —— 「它与已在库里的哪一根轴的相关是多少」答不出,就不进（人格分类.md L372–L381）`);
    }
    return true;
}
//# sourceMappingURL=dimension-gate.js.map