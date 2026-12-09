// Keep the section and rule ID beside the sentence in each language.
export interface RuleText {
  readonly text: string
  /** Section of docs/design.zh-CN.md, with the rule or case ID if any. */
  readonly src: string
}

export const rule = (src: string, text: string): RuleText => ({ text, src })
