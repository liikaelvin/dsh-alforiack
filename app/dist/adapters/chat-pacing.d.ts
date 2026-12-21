/** 数据件（相对工作区根；与其它数据件同一读取口径）。 */
export declare const CHAT_PACING_FILE = "app/data/chat-pacing.json";
/** 节奏参数（全部毫秒；`status` 原样带出，前端不需要它，读数与报告要）。 */
export interface ChatPacing {
    readonly baseMs: number;
    readonly perCharMs: number;
    readonly minMs: number;
    readonly maxMs: number;
    /** 数据件自报的状态（本件为「团队构造·待确认」）。 */
    readonly status: string;
}
/** 读参数件（缺件／坏件／坏字段 ⇒ 抛并点名；同一进程读一次）。 */
export declare function loadChatPacing(file?: string): ChatPacing;
/** 一条消息的等待时长（前端同一公式的服务端复算口；自验用）。字数＝码点数。 */
export declare function typingDelayMs(chars: number, pacing?: ChatPacing): number;
