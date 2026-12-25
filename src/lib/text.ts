/** Solo admite enlaces web absolutos y sin credenciales de las fuentes externas. */
export function safeWebUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const url = URL.parse(value)
  if (!url || url.username || url.password) return
  if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
}

/** El servidor solo lee artículos de los mismos orígenes HTTPS que las fuentes configuradas. */
export function canReadArticle(value: unknown, origins: ReadonlySet<string>): boolean {
  const url = safeWebUrl(value)
  return Boolean(url?.startsWith('https://') && origins.has(new URL(url).origin))
}

/** Quita protocolo, www, parámetros de tracking y barra final para comparar URLs. */
export function normalizeUrl(raw: string): string {
  const url = URL.parse(raw)
  if (!url) return raw.trim().toLowerCase()
  for (const param of [...url.searchParams.keys()]) {
    if (/^(utm_|ref$|source$|fbclid$|gclid$)/.test(param)) url.searchParams.delete(param)
  }
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname.replace(/\/+$/, '')
  const query = url.searchParams.size ? `?${url.searchParams}` : ''
  return `${host}${path}${query}`.toLowerCase()
}

/** github.com/owner/repo/blob/main/... → github.com/owner/repo */
export function canonicalRepo(raw: string): string | null {
  const match = normalizeUrl(raw).match(/^github\.com\/([^/]+\/[^/?]+)/)
  return match ? `github.com/${match[1]}` : null
}

const STOPWORDS = new Set(
  `a al algo ante como con contra cual cuando de del desde donde el ella en entre era es esa ese
  esta este esto estos ha hace han hasta hay la las le lo los mas me mi muy nada ni no nos nuevo
  nueva o otra otro para pero poco por que quien se ser si sin sobre son su sus tambien te tiene
  todo tu un una uno unos ya yo ahora aqui asi bien cada cosa dia hoy mejor menos mucho puede
  the and for with from into your you our are was were has have had will can its it's this that
  these those how why what when who new now just about over more most than then them they their
  not but all any out off use using used get got make made via vs one two first after before
  introducing announcing launch launches launched release released releases available today
  update updates week year show ask hn pdf video blog post open source free app apps tool tools
  ai ia llm llms model models code coding web data news build building based support`
    .split(/\s+/)
    .filter(Boolean),
)

const strip = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '')

const cleanWord = (raw: string) => raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, '').replace(/['’]s$/i, '')

/** v4.1, 26.1.0, GPT-5, Node.js, C++, OpenAI, iPhone, ECDSA: imposibles de confundir con una palabra común. */
const isDistinctive = (word: string) =>
  (/\d/.test(word) && /\p{L}/u.test(word)) ||
  /^\d+(\.\d+)+$/.test(word) ||
  /\p{L}[.\-+#]\p{L}?/u.test(word) ||
  /\p{Ll}\p{Lu}/u.test(word) ||
  /^\p{Lu}{2,}$/u.test(word)

/**
 * Nombres propios y versiones de un titular ("Claude", "Node.js", "GPT-5.5"): son los que
 * permiten saber si dos textos hablan de lo mismo, aunque estén en idiomas distintos.
 * En titulares Title Case la mayúscula no dice nada, así que solo cuentan los distintivos.
 */
export function keyTerms(text: string): Set<string> {
  const words = text.split(/[\s,;:!?¿¡()"“”«»[\]{}|/]+/).map(cleanWord).filter((w) => w.length >= 2)
  const long = words.filter((w) => w.length >= 4)
  const titleCase = long.length >= 3 && long.filter((w) => /^\p{Lu}/u.test(w)).length / long.length > 0.6

  const terms = new Set<string>()
  words.forEach((word, index) => {
    const lower = strip(word.toLowerCase())
    if (STOPWORDS.has(lower) || /^\d+$/.test(lower)) return
    const proper = !titleCase && index > 0 && /^\p{Lu}/u.test(word) && lower.length >= 3
    if (proper || isDistinctive(word)) terms.add(lower)
  })
  return terms
}

/** Igual que `keyTerms` pero sin exigir mayúscula: para el texto de midu, que no siempre capitaliza. */
export function allTerms(text: string): Set<string> {
  const terms = new Set<string>()
  for (const raw of strip(text.toLowerCase()).split(/[\s,;:!?¿¡()"“”«»[\]{}|/]+/)) {
    const word = cleanWord(raw)
    if (word.length >= 2 && !STOPWORDS.has(word)) terms.add(word)
  }
  return terms
}

const fingerprint = (title: string) =>
  new Set(
    strip(title.toLowerCase())
      .split(/[^a-z0-9.]+/)
      .map((t) => t.replace(/^\.+|\.+$/g, ''))
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t)),
  )

/** "DeepSeek-v4.1-Flash-1017" y "DeepSeek V4.1 Flash 1017 now available" son la misma noticia. */
export function similarTitles(a: string, b: string): boolean {
  const x = fingerprint(a)
  const y = fingerprint(b)
  const shared = [...x].filter((t) => y.has(t)).length
  return shared >= 3 && shared / Math.min(x.size, y.size) >= 0.75
}
