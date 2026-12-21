/**
 * core/protection/refusal-visibility.ts —— **拒绝可见**：拦下之后**两件事都得出**
 *
 * ## 判据出处（逐字；必须落在源码里，不能只写在派工消息里）
 * - 处置：`team/spec-god-behavior.md` **§2 L16**「**处置＝拦住（拦下该次写入）＋ 给提示**；**提示对用户可见**」；
 *   所有者裁定 **L3**「**只要按照当前核心理论被认为越界了，都叫上帝行为，拦住，给提示。**」
 * - 角色分寸：同件 **§3 L25**「她**知道「有件事被拒了」**，**不知道内容**（理由／细节不回显）」；
 *   依据 `team/spec-refusal-visibility.md` **§7 L51**（逐字）「**她知道『刚才有件事被拒绝了』，但不知道内容**」＋ **§7 L52**「**细节不回显**」。
 * - 范围：同件 **§2** V1「不论哪种拒绝」／V3「**她一定知晓**」；前提 V2「**对话仍在继续**」。
 *
 * ## 本件做什么
 * 把 `crossDimensionWall` 的**结论**（`WallDecision`）变成**两条不变量**：
 * ① **用户可见提示在场**（拒了就必须有话说）；② **角色信号在场且不含细节**（知晓，但不知内容）。
 * - **只在 `拒绝` 时出**：`不生效`／`通过` 不是"被拒绝"，**不得挂拒绝提示**（`spec-god-behavior` §2 末段之分）。
 * - **信号不外带 `reason`／`code`／`payload`**：粒度**止于"有件事被拒"**（`spec-refusal-visibility` §7 L54「不引出人命官司」）。
 * - 粒度档位／提示文案**由本条规则定死**（不留给适配层自拟）。
 */
/**
 * **旧文案（保留，不再作为用户可见提示）**：`你越界了`。
 * ⚠️ 锚注（PO-21，所有者 2026-10-16 已批）：用户可见提示**已换成资产那句**
 * `REFUSAL_ONE_SENTENCE`（`世界系统.md` **L841**「**"用户的消息被世界拒绝了。"** ——**就这一句**」）。
 * 本常量**一字未改**地保留（既有导出面不变），当前**无调用方**；不得再拿它当用户可见文案。
 */
export const REFUSAL_USER_TEXT = '你越界了';
/** 一线信号（角色侧）；**只报"有件事被拒"，不含内容**（`spec-refusal-visibility` §7 L51）。 */
export const REFUSAL_SIGNAL_TEXT = '刚才有件事被拒绝了';
/**
 * **载体名**（逐字）：这道一线信号的落点是感知层的 `percept_denied`
 * （`世界系统.md` **L845**「| **载体** | **`percept_denied`**——感知层的一项产出,走**注入**(见 2.3) |」）。
 * ⚠️ 本件**只登记载体名**，`percept_denied` 的产出不在 `core/protection/**`（属感知层）。
 */
export const REFUSAL_CARRIER = 'percept_denied';
/**
 * **只一句、不含被拒内容**（`世界系统.md` **L841**「**"用户的消息被世界拒绝了。"** ——**就这一句**」；
 * **L842**「**含被拒内容吗** | **不含**」；**L843**「**含触犯条目吗** | **不含**」）。
 * ⚠️ 这里落的是**资产原句**（可机检）：PO-21（所有者 2026-10-16 已批）**用户可见提示已换成这一句**
 * （`createRefusalNotice().userText`）；**角色侧一线信号** `REFUSAL_SIGNAL_TEXT` **一字未改**
 * （她知晓「有件事被拒」，`spec-refusal-visibility` §7 L51）。
 */
export const REFUSAL_ONE_SENTENCE = '用户的消息被世界拒绝了。';
/**
 * **实测边界**（`世界系统.md` L842／L843：不含被拒内容、不含触犯条目）：
 * 把「角色侧会看到的那串字」拿几个**必须被挡住**的样本比一遍 —— 命中即**抛错**。
 * ⚠️ 入参**只用来喂"坏样本"**：本条规则固定的信号是 `REFUSAL_SIGNAL_TEXT`，任何**别的串**都拒
 * （那是"把被拒内容塞进来"的形状）。
 */
export const REFUSAL_LEAK_SAMPLES = ['越界', '世界法则级', 'world-law-blocked', '给依赖性药物'];
export function refusalSignalFrom(signal = REFUSAL_SIGNAL_TEXT) {
    for (const sample of REFUSAL_LEAK_SAMPLES) {
        if (signal.includes(sample)) {
            throw new Error(`角色信号不得含被拒内容／触犯条目(世界系统.md L842／L843),命中样本=${sample}`);
        }
    }
    if (signal !== REFUSAL_SIGNAL_TEXT) {
        throw new Error(`角色信号**不接任何被拒内容**当输入(世界系统.md L842「不含」),收到与本条规则固定的信号不同的串`);
    }
    return signal;
}
//# sourceMappingURL=refusal-visibility.js.map