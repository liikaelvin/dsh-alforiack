/**
 * core/memory/belief-face.ts —— 〔D5.4／D5.5〕**面内选举**：同一个面里的信念互相比较，取一为核（纯函数，零 I/O）
 *
 * ## 口径（所有者裁定逐字，见 `team/DECISIONS-xinyun.md` #43、`team/DESIGN-xinyun.md` D5.4／D5.5）
 * ```
 * 「每个面一条，面内选举，懂？」
 * 「直接对应母题产生。12 条，也就不存在核心信念的缺失，只会产生看法的改变。这个改变要留痕就是了」
 * ```
 * ```
 * 核心位置 ＝ motifs.json 的 15 个面（F01–F15），每面 1 条
 * 比较依据（**不新造判据**，逐条沿用 `creed-face.ts:compareCandidates`）
 *   ① supports−counters 高者胜
 *   ② 同分 ⇒ counters 少者胜
 *   ③ 再同 ⇒ since 早者胜
 * 够格门槛（沿用 `app/data/creed.json:params.promote`：supports−counters ≥ 5、counters ＝ 0、now−since ≥ 30 天）
 * 一条都不够格 ⇒ 该面空着（正常，不报错）
 * ```
 *
 * ## 与 `creed-face.ts` 的关系
 * 那一件跑的是**旧信条池**（`CreedPool`／`CreedRecord`，charter 模式下已停写）。
 * 本件是它在新信念库（`BeliefStore`）上的同口径实现：**读数形状与三条依据照旧**，
 * 只是把输入换成 `Belief`。不复制判据里的数值——门槛从 `promoteParams` 读进来。
 *
 * ## 三态
 * - `standing`：该面的当前核（每面至多 1 条；`beliefStoreOf` 另有一道校验）；
 * - `candidate`：够格但同面已有一条更强的（**留作候选，不删**）；
 * - `superseded`：原来占着核位、这次被更强的顶掉（写 `supersededAt`／`supersededBy`，沿革留痕）。
 *
 * ## 纪律
 * - 纯函数：不读文件／时钟／随机；`now` 与面表都由调用方给；入参不动，返回冻结新对象。
 * - 不猜：桩映射不到面 ⇒ 该条不参与选举并把原因记进读数（不静默跳过，也不替它编个面）。
 * - 三条依据全同 ⇒ 只按 id 字典序稳定排序，并在 `tiedAtBoundary` 点名（不发明新判据）。
 */
import type { Belief, BeliefStore } from './belief.js';
import type { CreedSuccession } from './creed-store.js';
/** 选举用的门槛（来自 `app/data/creed.json` 的 `params.promote`，逐项原值）。 */
export interface FaceElectionParams {
    readonly supportsLead: number;
    readonly countersMax: number;
    readonly holdDays: number;
    readonly daySeconds: number;
    readonly coresPerFace: number;
}
/** 一个面的选举读数。 */
export interface FaceElection {
    readonly face: string;
    /** 该面在场上（未替换、非 superseded）的信念数。 */
    readonly alive: number;
    /** 过门槛的信念 id（按依据排好序）。 */
    readonly eligible: readonly string[];
    /** 选中的当前核（空面 ⇒ 空数组）。 */
    readonly winners: readonly string[];
    /** 落选但够格的（转 `candidate`）。 */
    readonly candidates: readonly string[];
    /** 三条依据全同、只按字典序取一的 id（点名，不静默）。 */
    readonly tiedAtBoundary: readonly string[];
    /** 人读的一句话。 */
    readonly why: string;
}
/** 换核沿革：沿用既有 `CreedSuccession` 的形状（`oldClaim`／`newClaim`＝信念原句；`why` 必须带上把它顶掉的支持条目）。 */
export type BeliefSuccessionRecord = CreedSuccession;
/** 选举的产出：新库 ＋ 读数（入参库不动；`memos` 原样保留）。 */
export interface BeliefElectionResult {
    readonly store: BeliefStore | null;
    readonly faces: readonly FaceElection[];
    readonly successions: readonly BeliefSuccessionRecord[];
    readonly superseded: readonly {
        readonly beliefId: string;
        readonly by: string;
        readonly face: string;
    }[];
    readonly changed: boolean;
}
/** 门槛校验（数值逐项来自数据件；缺项／类型不对 ⇒ 抛，不补默认）。 */
export declare function faceParamsOf(raw: FaceElectionParams): FaceElectionParams;
/** 一条信念的资格读数（不参与比较，只判够不够格）。 */
export declare function eligibilityOf(belief: Belief, params: FaceElectionParams, now: number): {
    readonly eligible: boolean;
    readonly reasons: readonly string[];
};
/**
 * **跑一次面内选举**：逐面排序 + 套用三态，返回新库与读数。
 *
 * @param beliefs 信念库里的全部信念；`store` 给了就只换 beliefs（`memos` 原样保留）
 * @param faceOfPeg 桩 → 面（缺失返回 `''`，不静默跳过）
 * @param now 当前时刻（epoch **秒**，与 `Belief.since` 同刻度）
 */
export declare function electBeliefFaces(request: {
    readonly beliefs: readonly Belief[];
    readonly store?: BeliefStore;
    readonly faceOfPeg: (peg: string) => string;
    readonly faceIds: readonly string[];
    readonly params: FaceElectionParams;
    readonly now: number;
}): BeliefElectionResult;
