# javierotero.dev

Personal site and CV of **Javier Otero**, AEM Backend Developer: https://www.javierotero.dev

Plain HTML and CSS, no build step, hosted on Cloudflare Pages. Every push to `main` is deployed automatically.

## Structure

| File | Purpose |
|---|---|
| `index.html` | The page (Spanish) with Schema.org `Person` data |
| `styles.css` | All styles; light/dark themes via CSS custom properties |
| `theme.js` | Applies the saved theme before first paint and wires the toggle |
| `assets/` | Photo (WebP + JPEG fallback) and social preview image (`og.jpg`, 1200×630) |
| `_headers` | Security headers (strict CSP, HSTS) and caching for Cloudflare Pages |
| `404.html` | Not-found page, served automatically by Cloudflare Pages |

## Run locally

```bash
python3 -m http.server 8000
```


## License

The code is MIT-licensed; the personal content (texts and photos) is all rights reserved. See [LICENSE](LICENSE).
