import { XMLParser } from 'fast-xml-parser'

export interface FeedEntry {
  id: string
  title: string
  url: string
  publishedAt?: string
  /** Nodo original, por si la fuente necesita campos propios (p. ej. YouTube). */
  raw: Record<string, any>
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
  htmlEntities: true,
})

const asArray = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

export function textOf(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim()
  if (typeof node === 'object' && '#text' in node) return textOf((node as any)['#text'])
  return ''
}

function atomLink(links: any): string {
  const all = asArray(links)
  const alternate = all.find((l) => !l['@_rel'] || l['@_rel'] === 'alternate') ?? all[0]
  return typeof alternate === 'string' ? alternate : (alternate?.['@_href'] ?? '')
}

function toISO(value: unknown): string | undefined {
  const text = textOf(value)
  if (!text) return undefined
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

/** Lee RSS 2.0 y Atom y devuelve una lista homogénea de entradas. */
export function parseFeed(xml: string): FeedEntry[] {
  const doc = parser.parse(xml)

  if (doc.rss) {
    return asArray(doc.rss.channel?.item).map((item: any) => {
      const url = textOf(item.link) || textOf(item.guid)
      return {
        id: textOf(item.guid) || url,
        title: textOf(item.title),
        url,
        publishedAt: toISO(item.pubDate ?? item['dc:date']),
        raw: item,
      }
    })
  }

  if (doc.feed) {
    return asArray(doc.feed.entry).map((entry: any) => {
      const url = atomLink(entry.link)
      return {
        id: textOf(entry.id) || url,
        title: textOf(entry.title),
        url,
        publishedAt: toISO(entry.published ?? entry.updated),
        raw: entry,
      }
    })
  }

  if (doc['rdf:RDF']) {
    return asArray(doc['rdf:RDF'].item).map((item: any) => ({
      id: textOf(item.link),
      title: textOf(item.title),
      url: textOf(item.link),
      publishedAt: toISO(item['dc:date']),
      raw: item,
    }))
  }

  return []
}

const TAGS = /<[^>]*>/g

/** Texto plano de la entradilla de una entrada RSS o Atom. */
export function summaryOf(raw: Record<string, any>, max = 320): string | undefined {
  const html = textOf(raw.description ?? raw.summary ?? raw['media:group']?.['media:description'] ?? raw.content)
  const text = html.replace(TAGS, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return undefined
  return text.length > max ? `${text.slice(0, max).replace(/\s\S*$/, '')}…` : text
}
