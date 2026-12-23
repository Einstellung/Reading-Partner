# Lumen Static Website (`site/`)

Self-contained static product website for Lumen, built with plain HTML/CSS and zero external CDN dependencies. Designed to deploy directly on **Cloudflare Pages** (commercial use allowed on the free tier) for Creem MoR review, App Store links, and Google OAuth verification.

## Files

- `index.html` — Product overview, screenshots, BYOK details, Phase 1 pricing (Free 1 active book / $9.99 one-time Lumen Pro), downloads, and FAQ.
- `privacy.html` — Full Privacy Policy (migrated from `origin/gh-pages:index.html` and updated for upcoming account/licensing flows).
- `terms.html` — Terms of Service.
- `refund.html` — 14-day Refund Policy (Creem MoR + Apple/Google Play notes).
- `styles.css` — Shared editorial stylesheet with light and dark mode support.
- `assets/` — Self-contained icon and screenshots copied from the repository.

## Local Preview

```bash
python3 -m http.server 8787 --directory site
```

Then open <http://127.0.0.1:8787/>.

## Deploy to Cloudflare Pages

1. In Cloudflare Dashboard, go to **Workers & Pages → Create → Pages → Connect to Git** and select this repository.
2. Build settings:
   - **Root directory**: `site`
   - **Build command**: *(leave empty)*
   - **Build output directory**: *(leave default / `.`)*
3. Deploy and attach your **custom domain** (e.g., `yourdomain.com`). Free subdomains like `*.pages.dev` or `*.vercel.app` will be rejected by Creem review.

## Pre-Submission Checklist for Creem

1. **Custom domain active** over HTTPS and serving `index.html`, `privacy.html`, `terms.html`, and `refund.html`.
2. **Email Routing configured**: In Cloudflare Dashboard, enable **Email Routing** and forward `support@<your-domain>` to your personal inbox.
3. **Replace contact email**: Update `einstellungsu@gmail.com` across `site/index.html`, `site/privacy.html`, `site/terms.html`, and `site/refund.html` to `support@<your-domain>`.
4. **Match Creem dashboard**: Confirm the exact same email is entered in Creem **Settings → Business Details**.
5. **Swap checkout link**: Once Creem approves your store and creates the $9.99 Lumen Pro product, replace `href="#download"` on the Lumen Pro button in `site/index.html` with your live Creem checkout URL.
