const USER_AGENT = 'noticias.dev (+https://noticias.dev)'
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36'

interface FetchOptions {
  timeout?: number
  /** Algunas webs (YouTube) sirven otra cosa a clientes que no parecen un navegador. */
  browser?: boolean
  redirect?: RequestRedirect
  headers?: Record<string, string>
}

async function request(url: string, { timeout = 8000, browser = false, headers, redirect }: FetchOptions = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    redirect,
    headers: {
      'user-agent': browser ? BROWSER_UA : USER_AGENT,
      'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
      ...headers,
    },
  })
  if (!response.ok) throw new Error(`${response.status} en ${new URL(url).hostname}`)
  return response
}

export async function fetchText(url: string, options?: FetchOptions) {
  return (await request(url, options)).text()
}

export async function fetchJson<T>(url: string, options?: FetchOptions): Promise<T> {
  return (await request(url, options)).json() as Promise<T>
}
