# javierotero.dev

Personal site and CV of **Javier Otero**, AEM Backend Developer: https://www.javierotero.dev

Plain HTML and CSS, no build step, hosted on Cloudflare Pages. Every push to `main` is deployed automatically.

## Structure

| File | Purpose |
|---|---|
| `index.html` | The page (Spanish) with Schema.org `Person` data |
| `styles.css` | All styles; light/dark themes via CSS custom properties |
| `theme.js` | Applies the saved theme before first paint and wires the toggle |
| `assets/` | Photo (WebP + JPEG fallback) and social preview image (`og-v2.jpg`, 1200×630). Renamed when a photo changes, since `/assets/` is cached for a day |
| `_headers` | Security headers (strict CSP, HSTS) and caching for Cloudflare Pages |
| `404.html` | Not-found page, served automatically by Cloudflare Pages |

## Run locally

```bash
python3 -m http.server 8000
```


## License

The code is MIT-licensed; the personal content (texts and photos) is all rights reserved. See [LICENSE](LICENSE).

## CV downloads

The downloadable CVs in `cv/` are generated from the HTML sources in `cv-src/`:

| Source | Output | For |
|---|---|---|
| `visual-{es,en}.html` | `javier-otero-cv-{es,en}.pdf` | People: one designed A4 page |
| `ats-{es,en}.html` | `javier-otero-cv-ats-{es,en}.pdf` | ATS and AI screening: single column, plain text |
| `ats-{es,en}.html` | `javier-otero-cv-{es,en}.md` | LLMs and AI agents (also listed in `/llms.txt`) |

Edit the sources, then rebuild (needs Google Chrome, nothing else):

```bash
python3 scripts/build-cv.py
```

### Private version (email and phone)

For applications sent directly to a company, build the same PDFs with contact details:

```bash
python3 scripts/build-cv.py --private
```

It reads `cv-private.json` (`{"email": "...", "phone": "..."}`) and writes to `private/`. Both are
git-ignored, so the private PDFs are never committed or deployed.
