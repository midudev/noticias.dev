import { expect, test } from 'bun:test'
import { canReadArticle, safeWebUrl } from '../src/lib/text.ts'

test('normaliza enlaces web completos y conserva la ruta, los parámetros y el fragmento', () => {
  expect(safeWebUrl('https://EXAMPLE.org/nota?q=uno#dos')).toBe('https://example.org/nota?q=uno#dos')
  expect(safeWebUrl('http://example.org')).toBe('http://example.org/')
})

test('descarta valores vacíos, rutas relativas, otros protocolos y credenciales', () => {
  for (const value of [undefined, null, 7, '', '/nota', 'file:///nota', 'mailto:test@example.org', 'https://user@example.org/']) {
    expect(safeWebUrl(value)).toBeUndefined()
  }
})

test('restringe las peticiones del servidor a los orígenes editoriales HTTPS', () => {
  const origins = new Set(['https://blog.example.org'])
  expect(canReadArticle('https://blog.example.org/nota', origins)).toBe(true)
  for (const url of ['http://blog.example.org/', 'https://other.example.org/', 'https://blog.example.org:8080/']) {
    expect(canReadArticle(url, origins)).toBe(false)
  }
})
