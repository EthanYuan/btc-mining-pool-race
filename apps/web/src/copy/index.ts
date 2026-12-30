import { createContext, useContext } from 'react'
import { en, type Copy } from './en.ts'
import { zhCN } from './zh-CN.ts'

export type { Copy } from './en.ts'
export type { RuleText } from './rule.ts'

export const languages = ['en', 'zh-CN'] as const
export type Language = (typeof languages)[number]
export const copies: Record<Language, Copy> = { en, 'zh-CN': zhCN }
export const CopyContext = createContext<Copy>(en)
export const useCopy = () => useContext(CopyContext)

/** Review links can select a language without overriding a saved preference. */
export function resolveLanguage(search: string, saved: string | null, browser?: string): Language {
  const requested = new URLSearchParams(search).get('lang')
  for (const value of [requested, saved]) {
    if (value === 'en' || value === 'zh-CN') return value
  }
  return browser && /^zh(?:-|$)/i.test(browser) ? 'zh-CN' : 'en'
}
