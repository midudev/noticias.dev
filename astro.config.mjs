// @ts-check
import { defineConfig, envField, fontProviders } from 'astro/config'
import vercel from '@astrojs/vercel'

// `vercel env pull` deja el token OIDC del AI Gateway en .env.local y el SDK de IA lo busca en process.env
try {
  process.loadEnvFile('.env.local')
} catch {}

export default defineConfig({
  site: 'https://www.noticias.dev',
  adapter: vercel({
    // la portada y el RSS se regeneran en segundo plano cada 30 minutos
    isr: { expiration: 60 * 30 },
  }),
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
