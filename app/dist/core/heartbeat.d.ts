/**
 * core/heartbeat.ts —— **心跳节律**（纯函数 · 不读钟 · 不读文件 · 不调模型）
 * 口径：`间隔 = min(身体节律(唤醒), 开口兜底(率))`；升档（间隔变短）立即、降档（间隔变长）须冷却；
 * 页面不可见不跳 —— 可见性由**调用方**控制，本件不判（不引 DOM／定时器）。
 * 数值纪律：档位间隔／兜底间隔／冷却**全取 `app/data/proactive-config.json` 的 `heartbeat` 节**，代码内无默认值；缺字段／非数／档位不严格递增 ⇒ 抛（不按 0 顶、不补默认值，RULES §0.4）。
 */
export interface HeartbeatBand {
    readonly name: string;
    readonly arousalUpTo: number;
    readonly intervalMs: number;
}
export interface HeartbeatConfig {
    readonly bands: readonly HeartbeatBand[];
    /** 率兜底：阈值未载 ⇒ 显式 `null`（该腿不出，不代填）；`intervalMs`＝率超阈值时压到的间隔。 */
    readonly rateFallback: {
        readonly threshold: number | null;
        readonly intervalMs: number;
    };
    readonly downgradeCooldownMs: number;
}
/** 心跳态：`intervalMs` 是**毫秒**（回放间隔用），`changedAt` 是**epoch 秒**（与 `stepHeartbeat` 的 `now` 同源，落盘也照存）。 */
export interface HeartbeatState {
    readonly intervalMs: number;
    readonly changedAt: number;
}
export interface HeartbeatResult {
    readonly intervalMs: number;
    readonly targetMs: number;
    readonly changed: boolean;
    readonly state: HeartbeatState;
    readonly reason: string;
}
/** 配置面校验：档位非空且 `arousalUpTo` 严格递增、间隔全正；兜底阈值须显式 `null` 或有限数；冷却须 ≥0。 */
export declare function assertHeartbeatConfig(config: HeartbeatConfig): void;
/** 唤醒命中的档位：第一个 `arousal <= arousalUpTo` 的档；超出全档 ⇒ 末档（末档＝最急，不夹到 0）。 */
export declare function heartbeatBand(arousal: number, config: HeartbeatConfig): HeartbeatBand;
/** **目标间隔**＝`min(身体节律(唤醒), 开口兜底(率))`；兜底阈值未载（`null`）⇒ 该腿不出（取 `Infinity` 参与 min，不代填阈值）。 */
export declare function nextIntervalMs(arousal: number, rate: number, config: HeartbeatConfig): number;
/** **一拍**：升档（目标间隔更短）立即生效；降档（目标更长）须距上次变档满 `downgradeCooldownMs`，否则维持原间隔（防抖）。 */
export declare function stepHeartbeat(state: HeartbeatState | null, input: {
    readonly arousal: number;
    readonly rate: number;
    readonly now: number;
}, config: HeartbeatConfig): HeartbeatResult;
