export const eventName = (r: { pool: string; period: number | string }, zh: boolean) =>
  zh ? `${r.pool} 池 · 第 ${r.period} 期` : `Pool ${r.pool} · Period ${r.period}`
export const time = (t: number, zh: boolean, day = true, timeZone?: string) =>
  new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-GB', {
    timeZone,
    timeZoneName: 'shortOffset',
    ...(day ? ({ month: 'short', day: 'numeric' } as const) : {}),
    hour: '2-digit',
    minute: '2-digit',
    ...(day ? ({ second: '2-digit' } as const) : {}),
    hourCycle: 'h23',
  }).format(t * 1000)
