import { type ChecklistRun } from '../core/checklist/checklist.js';
import type { PumpReport, WiredMain } from '../core/main.js';
/** 落地路径（工作区根相对，与 `steps.jsonl` 同一套相对口径）。 */
export declare const CHECKLIST_TRACE_FILE = "app/runtime/trace/checklist.jsonl";
/** 本件要读的两份事实来源 ＋ 落地口（全部可注入：门禁／自跑指到 `_tmp/**`）。 */
export interface ChecklistWireConfig {
    /** 逐条 trace 的读点（缺省＝`core/trace/step-trace.ts:STEP_TRACE_FILE`）。 */
    readonly stepsFile?: string;
    /** 检查单轨迹的落点（缺省＝{@link CHECKLIST_TRACE_FILE}）。 */
    readonly file?: string;
    /** 红行报出去的口（缺省：不报——只落文件；产品装配给 `config.log`）。 */
    readonly log?: (line: string) => void;
}
/** 一次「起飞前清单 ＋ 落地打勾」的结果（装配层拿它决定报什么；不改 main 的行为）。 */
export interface ChecklistPass {
    readonly run: ChecklistRun;
    /** 这一条信号上**必须**的清单（起飞前的那份，未打勾；读数用）。 */
    readonly planned: readonly {
        readonly moduleId: string;
        readonly required: boolean;
    }[];
}
/** 一条已入队的信号（`seq`／`at` 都由 main／触发器给；本件只搬）。 */
export interface KnownSignal {
    readonly id: string;
    readonly trace: {
        readonly seq: number;
        readonly at: number;
    };
}
/**
 * **造一张检查单桌**：绑定一只 main 的两份表（表在建库后不再变，取一次即够）。
 *
 * `main.wiring()` 每次调用都重算对象；本件只取它的 `dispatch`／`carrierDispatch` 与 `modules()`，
 * 不缓存 main 的任何行为（跑还是 main 跑）。
 */
export declare function createChecklistDesk(main: Pick<WiredMain, 'wiring' | 'modules' | 'dispatchTable'>, config?: ChecklistWireConfig): {
    /** 起飞前的那份清单（不落地、不打勾；读数用）。 */
    planOf(signalId: string): readonly {
        readonly moduleId: string;
        readonly required: boolean;
    }[];
    /**
     * **一次 pump 之后**：对**每一条处理过的信号**对照「分派表 vs 真跑了谁」打勾、落轨迹、报红；
     * 已入队但没进 `processed` 的信号（游标已越过）另记一行「整条跳过」。
     *
     * @param input.report pump 的回报（`null`＝pump 没跑起来 ⇒ 对已入队的信号逐条记「没跑」）
     * @param input.signals 本次入队的信号（用来发现「入队了但没处理」——游标已越过的那种）
     */
    close(input: {
        readonly report: PumpReport | null;
        readonly signals?: readonly KnownSignal[];
    }): readonly ChecklistRun[];
};
/** 读侧：把 `checklist.jsonl` 里某条信号的轨迹原文取出来（证据件／判据用；坏行不吞）。 */
export declare function readChecklistTrace(file?: string): readonly ChecklistRun[];
/** 同 `readChecklistTrace`：只取某条信号（按 `signal` 名过滤）的那些行。 */
export declare function readChecklistTraceOf(signal: string, file?: string): readonly ChecklistRun[];
