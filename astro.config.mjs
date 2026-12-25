// @ts-check
import { defineConfig, envField, fontProviders } from 'astro/config'
import cloudflare from '@astrojs/cloudflare'

export default defineConfig({
  site: 'https://www.noticias.dev',
  adapter: cloudflare({ imageService: 'passthrough' }),
  session: false,
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'Geist Mono',
      cssVariable: '--font-mono',
      weights: ['300 800'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-monospace', 'monospace'],
    },
    {
      provider: fontProviders.google(),
      name: 'Geist',
      cssVariable: '--font-sans',
      weights: ['400 700'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['system-ui', 'sans-serif'],
    },
  ],
  env: {
    schema: {
      YOUTUBE_API_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      INSTAGRAM_ACCESS_TOKEN: envField.string({ context: 'server', access: 'secret', optional: true }),
      AI_GATEWAY_API_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      AI_MODEL: envField.string({ context: 'server', access: 'public', default: 'anthropic/claude-haiku-5.5' }),
    },
  },
})
