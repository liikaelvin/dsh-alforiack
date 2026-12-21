export declare const ARCHIVE_FORM_FILE = "app/data/archive-form.json";
export declare const ARCHIVE_FORM_SCHEMA = "archive-form/v1";
export declare const DEAD_ARCHIVE_SCHEMA = "dead-archive/v1";
export type FieldType = 'text' | 'enum' | 'date' | 'month';
export interface FieldSpec {
    readonly key: string;
    readonly label: string;
    readonly type: FieldType;
    readonly example: string;
    readonly minLen?: number;
    readonly maxLen?: number;
    readonly options?: readonly string[];
    readonly format?: string;
    readonly minDate?: string;
    readonly maxDate?: string;
    /** 选填字段：`false` ⇒ 缺省或空串放行（不按占位值顶）；缺省视为必填。 */
    readonly required?: boolean;
}
/** 填好的表单（只含字段表声明过的键，值已 trim）；死档案＝`persona`（注入文本）＋`fields`（原值）。 */
export type ArchiveForm = Readonly<Record<string, string>>;
export interface DeadArchive {
    readonly schema: string;
    readonly persona: string;
    readonly fields: ArchiveForm;
}
export declare const FORM_FIELDS: readonly FieldSpec[];
/** 校验整张表单：全过 ⇒ 冻结的字段对象；任一不过 ⇒ 抛错点名（不返回半成品）。 */
export declare function validateForm(input: unknown): ArchiveForm;
/** 表单 → **死档案 JSON**（深冻结）：`persona`＝一行一条的注入文本，`fields`＝原值。 */
export declare function toDeadArchive(form: unknown): DeadArchive;
