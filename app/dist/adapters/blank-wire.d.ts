import type { RegisteredModule } from '../core/main.js';
/** 注入配置（全部可选；缺省＝产品落点）。 */
export interface BlankWiringConfig {
    /** 参数件路径（缺省＝`app/data/lifecycle-params.json`，由 `core/hibernate.loadLifecycleParams` 读）。 */
    readonly paramsFile?: string;
    /** 记忆库落点（缺省＝`adapters/absence-wire.ts:ABSENCE_MEMORY_FILE`）。 */
    readonly memoryFile?: string;
}
/** 产品装配：参数件 ＋ 写口（缺参数件 ⇒ `loadLifecycleParams` 真抛，不兜默认值）。 */
export declare function createProductBlankModule(config?: BlankWiringConfig): RegisteredModule;
