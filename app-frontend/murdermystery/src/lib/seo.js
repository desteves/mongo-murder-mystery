// Per-route <head> metadata: one source of truth for the build (vite.config.js writes a static page per route, so crawlers that
// do not run JavaScript still see distinct titles, descriptions, canonicals and structured data) and for the router (which
// keeps the tags right after client-side navigation). Pure functions, no DOM access except in applyHead().

export const ORIGIN = 'https://mongomurdermystery.com'
export const SITE_NAME = 'MongoDB Murder Mystery'
const OG_IMAGE = { url: `${ORIGIN}/og.png`, width: '2088', height: '1404', alt: 'MongoDB Murder Mystery: a detective board with clues in MongoDB City' }

const WEBSITE = { '@type': 'WebSite', '@id': `${ORIGIN}/#website`, name: SITE_NAME, url: `${ORIGIN}/`, inLanguage: 'en' }

export const ROUTES = {
  '/': {
    title: 'MongoDB Murder Mystery: learn MongoDB by solving a crime',
    description: 'A free, hands-on game for learning MongoDB queries. Explore a real database, follow the clues and find out whodunnit.',
    ogTitle: SITE_NAME,
    ogDescription: 'Can you find out #whodunnit? Learn MongoDB by solving a murder.',
    jsonLd: [
      WEBSITE,
      {
        '@type': 'WebApplication',
        name: SITE_NAME,
        url: `${ORIGIN}/`,
        description: 'A free game for learning MongoDB queries by solving a murder in MongoDB City.',
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Any (web browser)',
        isAccessibleForFree: true,
        inLanguage: 'en',
        license: 'https://opensource.org/license/mit',
        isPartOf: { '@id': `${ORIGIN}/#website` },
      },
    ],
  },
  '/walkthrough': {
    title: 'MongoDB Murder Mystery walkthrough: step-by-step queries',
    description: 'Step-by-step lessons that teach MongoDB queries while you investigate the case. No MongoDB experience needed.',
    jsonLd: [
      {
        '@type': 'LearningResource',
        name: 'MongoDB Murder Mystery walkthrough',
        url: `${ORIGIN}/walkthrough`,
        description: 'Step-by-step lessons that teach MongoDB queries while you investigate a murder.',
        learningResourceType: 'tutorial',
        educationalLevel: 'Beginner',
        teaches: 'MongoDB queries',
        isAccessibleForFree: true,
        inLanguage: 'en',
        isPartOf: { '@id': `${ORIGIN}/#website` },
      },
    ],
  },
  '/ai': {
    title: 'AI Track: let an agent query the database | MongoDB Murder Mystery',
    description: 'Ask an AI agent to query the murder-mystery database for you in plain English. Beta.',
  },
  '/about': {
    title: 'About MongoDB Murder Mystery: goals, limits and privacy',
    description: 'What you learn, how the game works, what is logged, and its limits.',
    jsonLd: [{ '@type': 'AboutPage', name: `About ${SITE_NAME}`, url: `${ORIGIN}/about`, isPartOf: { '@id': `${ORIGIN}/#website` } }],
  },
}

export const NOT_FOUND = { title: `Page not found | ${SITE_NAME}`, description: 'This page does not exist.' }

/** '/walkthrough/' -> '/walkthrough'; '/' stays '/'. Returns null for paths that are not a known route. */
export function normalizeRoute(path) {
  const clean = String(path || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return Object.hasOwn(ROUTES, clean) ? clean : null
}

const meta = (attrs) => ({ tag: 'meta', attrs })

/** Descriptors for every managed head tag. `route` is a normalized path, or null for the not-found page. */
export function headTags(route) {
  const r = route ? ROUTES[route] : NOT_FOUND
  const tags = [{ tag: 'title', text: r.title }, meta({ name: 'description', content: r.description })]
  if (!route) return [...tags, meta({ name: 'robots', content: 'noindex' })]

  const url = route === '/' ? `${ORIGIN}/` : `${ORIGIN}${route}`
  const ogTitle = r.ogTitle || r.title
  const ogDescription = r.ogDescription || r.description
  tags.push(
    { tag: 'link', attrs: { rel: 'canonical', href: url } },
    meta({ property: 'og:type', content: 'website' }),
    meta({ property: 'og:site_name', content: SITE_NAME }),
    meta({ property: 'og:title', content: ogTitle }),
    meta({ property: 'og:description', content: ogDescription }),
    meta({ property: 'og:url', content: url }),
    meta({ property: 'og:image', content: OG_IMAGE.url }),
    meta({ property: 'og:image:width', content: OG_IMAGE.width }),
    meta({ property: 'og:image:height', content: OG_IMAGE.height }),
    meta({ property: 'og:image:alt', content: OG_IMAGE.alt }),
    meta({ name: 'twitter:card', content: 'summary_large_image' }),
    meta({ name: 'twitter:title', content: ogTitle }),
    meta({ name: 'twitter:description', content: ogDescription }),
    meta({ name: 'twitter:image', content: OG_IMAGE.url }),
    meta({ name: 'twitter:image:alt', content: OG_IMAGE.alt }),
  )
  if (r.jsonLd) tags.push({ tag: 'script', attrs: { type: 'application/ld+json' }, text: JSON.stringify({ '@context': 'https://schema.org', '@graph': r.jsonLd }) })
  return tags
}

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const escapeText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
// JSON inside <script>: "<" must not be able to close the tag.
const escapeJson = (s) => s.replace(/</g, '\\u003c')

/** The managed tags as an HTML string (used at build time). Every tag carries data-seo so the router can swap them. */
export function renderHeadHtml(route) {
  return headTags(route)
    .map(({ tag, attrs = {}, text }) => {
      const a = Object.entries({ ...attrs, 'data-seo': '' })
        .map(([k, v]) => (v === '' ? k : `${k}="${escapeAttr(v)}"`))
        .join(' ')
      if (tag === 'script') return `<script ${a}>${escapeJson(text)}</script>`
      if (tag === 'title') return `<title ${a}>${escapeText(text)}</title>`
      return `<${tag} ${a}>`
    })
    .join('\n    ')
}

export const HEAD_START = '<!--seo:start-->'
export const HEAD_END = '<!--seo:end-->'

/** Browser only: replace the managed tags for `route` (null = not found). */
export function applyHead(route, doc = document) {
  doc.head.querySelectorAll('[data-seo]').forEach((el) => el.remove())
  for (const { tag, attrs = {}, text } of headTags(route)) {
    const el = doc.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    el.setAttribute('data-seo', '')
    if (text !== undefined) el.textContent = text
    doc.head.appendChild(el)
  }
}
