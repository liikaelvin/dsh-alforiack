/**
 * core/idle/spec.ts —— **空闲循环的提示词 v2（逐字）**〔B-27〕
 *
 * ⚠️ **本文件由 `_tmp/b27/gen-idle-spec.mjs` 生成，不要手改**：
 * 唯一事实源是 `team/spec-idle-loop.md`（所有者定稿，`DECISIONS #65`）。
 * 生成规则只有一条：```text 代码块整段照抄，**去掉尾部那一个换行**，其余逐字（含 CRLF）。
 *
 * - `IDLE_INSTRUCTION`＝该件 §一「空闲指令段」（放在"用户原话"的位置：`messages[0].content`）；
 * - `IDLE_FOLLOW_UP`＝该件 §二「循环里第二次及以后」（"还要做点什么吗？"那一段）。
 *
 * 反向判据：`app/scripts/b27-idle-check.mjs` 第 ⓪ 段从 spec 现抽一遍再与这两个常量比较
 * （另有一条负控：把一个字改掉 ⇒ 必须红）。改提示词＝改 spec 原件，然后重跑生成件。
 */
/** 提示词的事实源（生成依据）。 */
export declare const IDLE_SPEC_SOURCE = "team/spec-idle-loop.md";
/** 逐字的比对口径（读侧与判据共用这一句）。 */
export declare const IDLE_SPEC_RULE = "\u9010\u5B57\uFF1Aspec-idle-loop.md \u91CC \u00A7\u4E00\uFF0F\u00A7\u4E8C \u4E24\u4E2A\u4EE3\u7801\u5757\uFF0C\u53BB\u6389\u5C3E\u90E8\u90A3\u4E00\u4E2A\u6362\u884C\uFF0C\u5176\u4F59\u539F\u6837\uFF08\u542B CRLF\uFF09";
/** §一「空闲指令段」（逐字；放在"用户原话"的位置）。 */
export declare const IDLE_INSTRUCTION: string;
/** §二「循环里第二次及以后」（逐字）。 */
export declare const IDLE_FOLLOW_UP: string;
