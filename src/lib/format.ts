const relativeFormat = new Intl.RelativeTimeFormat('es', { numeric: 'auto', style: 'short' })

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 31536e6],
  ['month', 2592e6],
  ['week', 6048e5],
  ['day', 864e5],
  ['hour', 36e5],
  ['minute', 6e4],
]

const COMPACT: Array<[string, number]> = [
  ['a', 31536e6],
  ['mes', 2592e6],
  ['sem', 6048e5],
  ['d', 864e5],
  ['h', 36e5],
  ['min', 6e4],
]

/**
 * "16 h", "3 d", "2 sem" para las teselas; "hace 16 h" con `long`.
 * El script del cliente repite esta lógica al cargar.
 */
export function relativeTime(iso: string, now = Date.now(), long = false) {
  const diff = Date.parse(iso) - now
  if (long) {
    for (const [unit, ms] of UNITS) {
      if (Math.abs(diff) >= ms) return relativeFormat.format(Math.round(diff / ms), unit)
    }
    return 'ahora'
  }
  for (const [unit, ms] of COMPACT) {
    if (Math.abs(diff) >= ms) return `${Math.round(Math.abs(diff) / ms)} ${unit}`
  }
  return 'ahora'
}

export const domainOf = (url: string) => URL.parse(url)?.hostname.replace(/^www\./, '') ?? url
