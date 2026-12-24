# Lumen Static Website (`site/`)

Self-contained static product website for **Lumen** (<https://readwithlumen.com>), built with plain HTML/CSS and zero external CDN dependencies. Designed to deploy directly on **Cloudflare Pages** (commercial use allowed on the free tier) for Creem MoR review, App Store links, and search/AI indexing.

## Files

- `index.html` — Product overview, screenshots, BYOK details, Phase 1 pricing (Free 1 active book / $9.99 one-time Lumen Pro), downloads, FAQ, OG/Twitter cards, and JSON-LD (`SoftwareApplication` + `FAQPage`).
- `privacy.html` — Full Privacy Policy (`https://readwithlumen.com/privacy`).
- `terms.html` — Terms of Service (`https://readwithlumen.com/terms`).
- `refund.html` — 14-day Refund Policy (`https://readwithlumen.com/refund`).
- `styles.css` — Shared editorial stylesheet with light and dark mode support.
- `robots.txt` — Search and AI crawler allowance pointing to `sitemap.xml`.
- `sitemap.xml` — Canonical XML sitemap for `https://readwithlumen.com`.
- `llms.txt` — Concise factual product summary for AI agents and search tools.
- `assets/` — Self-contained icon and screenshots copied from the repository.

## Configured Domain & Contact

- Canonical domain: `https://readwithlumen.com`
- Support email: `support@readwithlumen.com` (configure Cloudflare Email Routing to forward this address to your personal inbox, and enter the exact same email in Creem **Settings → Business Details**).

## Local Preview

```bash
python3 -m http.server 8787 --directory site
```

Then open <http://127.0.0.1:8787/>.

## Deploy to Cloudflare Pages

1. Push `main` to GitHub (`git push origin main`).
2. In Cloudflare Dashboard, go to **Workers & Pages → Create → Pages → Connect to Git** and select this repository.
3. Build settings:
   - **Root directory**: `site`
   - **Build command**: *(leave empty)*
   - **Build output directory**: *(leave default / `.`)*
4. Deploy and attach custom domain **`readwithlumen.com`** (optionally add a 301 redirect from `www.readwithlumen.com` to `readwithlumen.com`).
5. Enable **Email Routing** on `readwithlumen.com` and forward `support@readwithlumen.com` to your inbox.
6. Once Creem approves your store and creates the $9.99 Lumen Pro product, replace `href="#download"` on the Lumen Pro button in `site/index.html` with your live Creem checkout URL.
