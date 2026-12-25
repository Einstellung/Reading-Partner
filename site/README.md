# Lumen Static Website (`readwithlumen.com`)

Static marketing and legal site deployed via **Cloudflare Pages** from `site/` (zero build step, zero external JS dependencies).

## Structure

- `index.html` — English-default landing page (SEO, AI crawlers, Creem review safe) with structured data (`SoftwareApplication` + `FAQPage`), Paper · Ink · Moss editorial design system, Newsreader + Inter typography, gallery-framed feature spotlights, strictly bounded iPad + iPhone composition, architectural hairline bento, pricing, flagship 2-tier Download Hub (Cloudflare R2 + iPad & iPhone TestFlight QR), and FAQ.
- `i18n.js` — Lightweight zero-dependency `EN | 中文` switcher supporting `?lang=zh` / `?lang=en` and `localStorage["lumen-site-lang"]`. Swaps copy, `<html lang>`, `<title>`, `<meta description>`, and matched EN/ZH screenshots.
- `styles.css` — Shared design tokens (matching the app's `src/styles.css` light & dark modes) used by both `index.html` and the legal pages.
- `privacy.html`, `terms.html`, `refund.html` — Legal policy pages.
- `robots.txt`, `sitemap.xml`, `llms.txt` — Search engine and AI crawler metadata.
- `assets/` — Versioned v0.31.10 WebP screenshots (`{hero,visuals,audiobook,home,ipad,phone}-v2-{en,zh}.webp`), social card (`og-hero-v2.png`), app icon (`icon.png`), and iOS TestFlight QR (`testflight-qr.svg`).

## Cache Busting

All four HTML files reference `styles.css?v=20261224-4`, `i18n.js?v=20261224-4` (`index.html`), and versioned `*-v2-*` assets so Cloudflare Pages and browsers never serve stale stylesheets or screenshots.

## Local Preview

```sh
python3 -m http.server 8765 -d site
```

Open `http://127.0.0.1:8765/` for English or `http://127.0.0.1:8765/?lang=zh` for Simplified Chinese.

## Updating Screenshots

Screenshots are captured from the built-in demo mode (`bun run demo`) at 2× DPI and encoded with Pillow to WebP (`1600×1000` desktop, `1400×978` iPad, `786×1704` phone, `quality=88, method=6`), plus `og-hero-v2.png` (`1200×630`).
