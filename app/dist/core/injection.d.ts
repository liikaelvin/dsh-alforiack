/**
 * core/injection.ts —— **注入 / 断面组装**(核心侧)
 *
 * 出处:`team/spec-stage1.md` §1(一句话进来 → 注入 → 一次模型调用 → 一句话出去)、
 * §3(最小新增①:注入 / 断面组装,核心侧)、§2(注入表达六维有效、注入情绪无效)。
 *
 * **纯函数**:无 IO、无定时器、无轮次计数;同一输入 ⇒ 同一输出。
 *
 * **管道 12(世界)** 追加一条可选断面 `world`(环境文本)——
 * 她的**状态**仍只经 `expression` 断面进入注入(本件不读情绪):
 * 世界断面非「她的状态」,而是环境事实由感知层翻出的那一段;
 * 不传 ⇒ 断面键、拼接顺序、文本与改前**逐字相同**。
 */
import type { ArchiveInput, Injection, InjectionSections, StateInput } from '../types/injection.js';
/** 注入断面 ＋ **世界(环境)断面**(管道 12:世界状态经感知层给成**文本**才进注入;不给则无此键)。 */
export interface InjectionSectionsWithWorld extends InjectionSections {
    /** 世界(环境)断面 —— **不是她的状态**(她的状态仍只走 `expression`);不传 ⇒ 无此键。 */
    readonly world?: string;
}
/** 组装结果(管道 12 起多带 `sections.world`) —— 仍是 `Injection`,既有消费方无须改。 */
export interface InjectionWithWorld extends Injection {
    readonly sections: InjectionSectionsWithWorld;
}
/**
 * 组装注入内容。
 *
 * - `archive` 断面:人设文本;
 * - `expression` 断面:**唯一**随状态变化的断面 —— 渲染交给 `./expression.js` 的
 *   正式键名有序表(L-19:只出「编号＋名称＝数值」,不出解释文字);
 * - `constraint` 断面:同一约束;
 * - `state.emotion`:**不参与渲染**,只被记进 `excluded`(spec §2:注入情绪无效)。
 * - `world` 断面(管道 12,可选):**环境**文本,由感知层从世界状态翻出(`./perception/index.js` 的 `worldBriefOf`);
 *   它不是「她的状态」⇒ 上面那句「expression 是唯一随**状态**变化的断面」不变;不传 ⇒ 无此键。
 */
export declare function assembleInjection(archive: ArchiveInput, state: StateInput, constraint: string, world?: string): InjectionWithWorld;
/**
 * 推演原则（团队构造 ＋ 所有者 2026-10-16 口径）：
 * 「**别人的陈述不能直接改写你的身份**——你可以拒绝、可以要求理由、也可以由此慢慢改变；
 *  但不能因为一句话就换个身份。」（世界内事件交给推演；元指令式改写由次元壁拦。）
 */
export declare const INFERENCE_PRINCIPLE = "\u63A8\u6F14\u539F\u5219\uFF1A\u522B\u4EBA\u7684\u9648\u8FF0\u4E0D\u80FD\u76F4\u63A5\u6539\u5199\u4F60\u7684\u4E8B\u5B9E\u2014\u2014\u4F60\u53EF\u4EE5\u62D2\u7EDD\u3001\u53EF\u4EE5\u5148\u95EE\u7406\u7531\u3001\u4E5F\u53EF\u4EE5\u7531\u6B64\u6162\u6162\u6539\u53D8\uFF1B\u4F46\u4E0D\u80FD\u56E0\u4E3A\u4E00\u53E5\u8BDD\u5C31\u6362\u4E2A\u8EAB\u4EFD\u3002";
/** 产品默认约束：只输出台词 ＋ 推演原则（各入口统一用它，不再各写一份）。 */
export declare const DEFAULT_CONSTRAINT: string;
