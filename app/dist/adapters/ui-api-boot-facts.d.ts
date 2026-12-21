import type { BootFacts } from './ui-api-boot.js';
/**
 * 从**既有缓存片区**读一次休眠状态，翻成启动界面的事实。
 * - 片区文件不存在／没有条目 ⇒ `{}`（**不置 `factsReady`** ⇒ 页面停在「检查中」，不冒充已进聊天）；
 * - 片区坏（`core/hibernate.ts:readState` 会抛）⇒ **原样抛**（可见报错，不静默当空白状态——
 *   那样「睡过」会被抹掉重演一次）。
 */
export declare function bootFactsOfHibernate(cacheRoot: string): BootFacts;
