# noticias.dev

Portada de noticias de programación e IA que se actualiza sola. Mezcla Hacker News, Lobsters, blogs oficiales y el contenido de [midudev](https://midu.dev) (vídeos, shorts, reels y posts) en un único ranking, donde lo de midu entra con ventaja.

Hecha con [Astro](https://astro.build) y desplegada en Vercel con ISR: la portada y el RSS se regeneran en segundo plano cada 30 minutos.

## De dónde sale cada cosa

| Sección | Fuente | Configuración |
| --- | --- | --- |
| Vídeos y shorts | Canales `@midudev` y `@midulive` | `YOUTUBE_API_KEY` opcional. Sin ella se usa el RSS del canal y, si YouTube falla, su página pública. |
| Reels | Instagram API de `@midu.dev` | `INSTAGRAM_ACCESS_TOKEN` (token de larga duración de cuenta profesional, caduca a los 60 días). Sin él no hay reels. |
| Posts | Bluesky `@midu.dev` (API pública) | Nada. |
| Noticias | Hacker News, Lobsters y blogs oficiales (OpenAI, DeepMind, React, TypeScript, Node.js, GitHub, Chrome…) | Nada. |
| Fichas de repos | [ungh.cc](https://ungh.cc) (proxy cacheado de GitHub) y el feed Atom de commits | Nada: no usa la API de GitHub, así que no hay límite de 60 peticiones por hora. |
| Curación | Vercel AI Gateway (`anthropic/claude-haiku-5.5` por defecto) | Se activa con `AI_GATEWAY_API_KEY` o con `ENABLE_NEWS_AI=1` y OIDC de Vercel. Puede generar costes. Sin estas opciones se usa la selección local. |

### Cómo se decide qué noticias salen

1. Se juntan las candidatas de las últimas 48 h (Hacker News y Lobsters) y 4 días (blogs), puntuadas por votos, peso de la fuente y antigüedad.
2. Se fusionan duplicados por URL y por titulares parecidos.
3. Si midu ya ha contado un tema (mismos enlaces o mismos nombres propios en sus vídeos, shorts, reels o posts), su contenido ocupa ese hueco y la noticia externa no se repite.
4. Si hay IA disponible, elige las 15 más importantes y detecta lo que midu ya ha contado aunque esté dicho de otra forma. Si falla, se queda la ordenación del paso 1.
   Después redacta cada noticia con su entradilla como contexto: titular siempre en español, una frase informativa (con algún guiño ocasional, nunca en temas serios) y, cuando encaja, hasta tres propuestas de infografía animada de tipos distintos. Hay 19 tipos (terminal, diff, logs, traza de error, JSON, árbol de ficheros, git log, paleta de comandos, chat, checklist, ficha técnica, compatibilidad por navegador, comparativa, línea de tiempo, diagrama de pasos, gráfico de barras, tendencia, medidor y cifra destacada) y se dibujan con CSS en `src/components/visuals/`. Al componer la portada, cada noticia recibe la primera propuesta cuyo tipo no se haya usado ya, así que ningún tipo se repite. La IA solo escribe el contenido, nunca código, y los tipos con cifras o fechas solo se usan con datos que aparecen en la noticia. La redacción se guarda por URL en la Runtime Cache de Vercel durante 3 días, así que solo se paga por las noticias nuevas y no cambia entre refrescos. Si cambias las instrucciones, sube `COPY_VERSION` en `src/lib/curate.ts`.

Al pasar el ratón por un vídeo de YouTube aparece al instante su miniatura animada (precargada al entrar en pantalla) y, en cuanto YouTube retira sus controles, el vídeo real sin sonido (`src/scripts/video-preview.ts`). No se activa en móvil, con movimiento reducido ni con ahorro de datos.
5. La portada (`src/lib/front.ts`) junta noticias, vídeos y posts en un ranking: un vídeo de midu de hoy suele abrir la portada y va perdiendo peso con las horas.

## Desarrollo

```sh
pnpm install
cp .env.example .env   # todo es opcional
pnpm dev
```

- `pnpm build`: genera la salida para Vercel en `.vercel/output`.
- `pnpm check`: comprueba los tipos.

Las fuentes viven en `src/lib/sources/`, la curación en `src/lib/curate.ts` y la portada en `src/pages/index.astro`.
