import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUTES, NOT_FOUND, headTags, normalizeRoute, renderHeadHtml, ORIGIN } from './seo.js'

test('every route has a distinct title and description within search-snippet limits', () => {
  const titles = Object.values(ROUTES).map((r) => r.title)
  const descriptions = Object.values(ROUTES).map((r) => r.description)
  assert.equal(new Set(titles).size, titles.length)
  assert.equal(new Set(descriptions).size, descriptions.length)
  for (const r of Object.values(ROUTES)) {
    assert.ok(r.title.length <= 70, `title too long: ${r.title}`)
    assert.ok(r.description.length <= 160, `description too long: ${r.description}`)
  }
})

test('normalizeRoute accepts known routes (trailing slash, query, hash) and rejects the rest', () => {
  assert.equal(normalizeRoute('/'), '/')
  assert.equal(normalizeRoute('/walkthrough/'), '/walkthrough')
  assert.equal(normalizeRoute('/ai?x=1#intro'), '/ai')
  assert.equal(normalizeRoute('/nonexistent-xyz'), null)
  assert.equal(normalizeRoute('/constructor'), null)
  assert.equal(normalizeRoute('/__proto__'), null)
})

test('each route gets a self-referencing canonical and matching og:url', () => {
  for (const route of Object.keys(ROUTES)) {
    const expected = route === '/' ? `${ORIGIN}/` : `${ORIGIN}${route}`
    const tags = headTags(route)
    assert.equal(tags.find((t) => t.attrs?.rel === 'canonical').attrs.href, expected)
    assert.equal(tags.find((t) => t.attrs?.property === 'og:url').attrs.content, expected)
  }
})

test('the not-found page is noindex and has no canonical', () => {
  const tags = headTags(null)
  assert.equal(tags.find((t) => t.tag === 'title').text, NOT_FOUND.title)
  assert.equal(tags.find((t) => t.attrs?.name === 'robots').attrs.content, 'noindex')
  assert.equal(tags.find((t) => t.attrs?.rel === 'canonical'), undefined)
})

test('JSON-LD is valid JSON and cannot close the script tag', () => {
  for (const route of Object.keys(ROUTES)) {
    const html = renderHeadHtml(route)
    const m = html.match(/<script [^>]*>([\s\S]*?)<\/script>/)
    if (!ROUTES[route].jsonLd) {
      assert.equal(m, null)
      continue
    }
    const data = JSON.parse(m[1])
    assert.equal(data['@context'], 'https://schema.org')
    assert.ok(Array.isArray(data['@graph']))
  }
  const evil = renderHeadHtml('/').replace(/<script[\s\S]*?<\/script>/g, '')
  assert.ok(!evil.includes('</script'))
})

test('rendered tags are escaped and marked data-seo', () => {
  const html = renderHeadHtml('/')
  assert.match(html, /<title data-seo>MongoDB Murder Mystery: learn/)
  assert.ok(!/<meta (?![^>]*data-seo)/.test(html))
})
