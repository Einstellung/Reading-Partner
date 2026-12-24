# Lumen Static Website (`readwithlumen.com`)

Static marketing and legal site deployed via **Cloudflare Pages** from `site/` (zero build step, zero external JS/font dependencies).

## Structure

- `index.html` — English-default landing page (SEO, AI crawlers, Creem review safe) with structured data (`SoftwareApplication` + `FAQPage`), Paper + Ink + Moss Green design system, feature spotlights, pricing, Cloudflare R2 downloads, TestFlight QR, and FAQ.
- `i18n.js` — Lightweight zero-dependency `EN | 中文` switcher supporting `?lang=zh` / `?lang=en` and `localStorage["lumen-site-lang"]`. Swaps copy, `<html lang>`, `<title>`, `<meta description>`, and matched EN/ZH screenshots.
- `styles.css` — Shared design tokens (matching the app's `src/styles.css` light & dark modes) used by both `index.html` and the legal pages.
- `privacy.html`, `terms.html`, `refund.html` — Legal policy pages.
- `robots.txt`, `sitemap.xml`, `llms.txt` — Search engine and AI crawler metadata.
- `assets/` — v0.31.10 WebP screenshots (`{hero,visuals,audiobook,home,phone}-{en,zh}.webp`), social card (`og-hero.png`), app icon (`icon.png`), and iOS TestFlight QR (`testflight-qr.svg`).

## Local Preview

```sh
python3 -m http.server 8765 -d site
```

Open `http://127.0.0.1:8765/` for English or `http://127.0.0.1:8765/?lang=zh` for Simplified Chinese.

## Updating Screenshots

Screenshots are captured from the built-in demo mode (`bun run demo`) at 2× DPI and encoded with Pillow to WebP (`1600px` wide desktop, `786px` wide mobile, `quality=88, method=6`), plus `og-hero.png` (`1280×800`).
