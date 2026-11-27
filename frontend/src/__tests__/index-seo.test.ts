import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('initial SEO metadata', () => {
  it('does not advertise a placeholder domain before scripts run', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
    const document = new DOMParser().parseFromString(html, 'text/html')
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    const openGraph = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')

    expect(canonical?.getAttribute('href')).toBeNull()
    expect(openGraph?.content).not.toContain('your-domain.example')
  })
})
