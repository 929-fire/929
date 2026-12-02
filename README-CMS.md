# 929 Article CMS – notes

- Login: /login/  → Dashboard: /cms/  → Public articles: /blog/article-2026/MM-DD-XXX (list at /blog/article-2026)
- Firebase config: assets/js/firebase-init.js (your config, unchanged). If your Realtime Database is not in the
  default region, set DATABASE_URL in that file.
- Accounts / password hashes: login/auth.js (passwords are stored only as SHA-256 hashes; see comment there for how to change).
- Comments wait for approval; set AUTO_APPROVE_COMMENTS in assets/js/db.js to publish them immediately.
- Deploy on Vercel as-is: vercel.json holds the rewrites for the article URLs.

## Security limits (please read)
Your Firebase rules (".read": true, ".write": true) and the browser-side login mean anyone who knows the
database URL can read or change all data, including visitor email addresses, without logging in.
Safer options: Firebase Authentication for admins with write rules requiring auth, and keeping emails readable by admins only.
