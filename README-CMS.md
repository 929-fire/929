# 929 Article CMS – notes

- Login: /login/  → Dashboard: /cms/  → Public articles: /a/?Rtz482 (random short code, list at /blog/)  · Short Link Converter links: /s/?Xk4829
- Firebase config: assets/js/firebase-init.js (your config, unchanged). If your Realtime Database is not in the
  default region, set DATABASE_URL in that file.
- Accounts / password hashes: login/auth.js (passwords are stored only as SHA-256 hashes; see comment there for how to change).
- Comments wait for approval; set AUTO_APPROVE_COMMENTS in assets/js/db.js to publish them immediately.
- Article links: only the MM-DD-XXX number matters; the title part is for readability. Rewrites are included for
  Vercel (vercel.json), Netlify/Cloudflare Pages (_redirects) and Apache/cPanel (.htaccess). On any other host,
  404.html forwards article links to the article page, so links still open (the host may report status 404 first).
- Copy link in the CMS uses the domain the dashboard is opened on, so no domain is hard-coded.

## Security limits (please read)
Your Firebase rules (".read": true, ".write": true) and the browser-side login mean anyone who knows the
database URL can read or change all data, including visitor email addresses, without logging in.
Safer options: Firebase Authentication for admins with write rules requiring auth, and keeping emails readable by admins only.

## Short links (no rewrite rules needed)
- Every published article gets a unique random code (3 letters + 3 digits) stored in Firebase at /shortlinks/{code}
  and on the article. Codes are claimed with a database transaction, so duplicates cannot happen.
- /a/?CODE opens the article (same layout as the sample); /s/?CODE redirects to the address saved with the
  dashboard's Short Link Converter. Both are real folders with an index.html, so they work on any static host.
- Old links like /blog/article-2026/12-02-001-title are still forwarded by 404.html.
