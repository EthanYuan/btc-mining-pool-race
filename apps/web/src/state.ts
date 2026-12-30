import { createContext, useEffect, useState, useSyncExternalStore } from 'react'
import { copies, type Language, resolveLanguage } from './copy/index.ts'
import { usePlayer } from './data/index.ts'

const absent = () => null
const idle = () => () => {}

export function useFeed() {
  const playback = usePlayer().demo?.playback
  const get = playback?.getFeed ?? absent
  return useSyncExternalStore(playback?.subscribe ?? idle, get, get)
}

export function usePlayback() {
  const playback = usePlayer().demo?.playback
  const get = playback?.getPlayback ?? absent
  return useSyncExternalStore(playback?.subscribe ?? idle, get, get)
}

/** Whether rule sentences show the section of the design doc they come from. */
export const RefsContext = createContext(false)

function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {
    // Storage can be unavailable; the setting then lasts for this visit only.
  }
}

export type ThemeChoice = 'auto' | 'light' | 'dark'
const THEME_KEY = 'race-theme'

/** `auto` follows the system setting; the other two override it. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(() => {
    const stored = readStored(THEME_KEY)
    return stored === 'light' || stored === 'auto' ? stored : 'dark'
  })
  useEffect(() => {
    const root = document.documentElement
    if (choice === 'auto') delete root.dataset.theme
    else root.dataset.theme = choice
    store(THEME_KEY, choice)
  }, [choice])
  return [choice, setChoice]
}

const REFS_KEY = 'race-design-refs'

export function useShowRefs(): [boolean, (show: boolean) => void] {
  const [show, setShow] = useState(() => readStored(REFS_KEY) === '1')
  useEffect(() => store(REFS_KEY, show ? '1' : null), [show])
  return [show, setShow]
}

const LANGUAGE_KEY = 'race-language'

export function useLanguage(): [Language, (choice: Language) => void] {
  const [language, setLanguage] = useState(() =>
    resolveLanguage(
      globalThis.location?.search ?? '',
      readStored(LANGUAGE_KEY),
      globalThis.navigator?.language,
    ),
  )
  useEffect(() => {
    document.documentElement.lang = language
    document.title = copies[language].app.documentTitle
  }, [language])

  function choose(next: Language) {
    setLanguage(next)
    store(LANGUAGE_KEY, next)
    const url = new URL(window.location.href)
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', next)
      window.history.replaceState(window.history.state, '', url)
    }
  }
  return [language, choose]
}
