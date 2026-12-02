// Data layer for the article system (Firebase Realtime Database).
//
// Data model
//   /articles/{MM-DD-XXX}          article record (content, images, status: "published" | "archived", ...)
//   /counters/{MM-DD}              last sequence number used for that publication day
//   /comments/{articleId}/{key}    visitor comments  (status: "pending" | "approved" | "hidden")
//   /ratings/{articleId}/{voterId} one star value (1-5) per visitor/device
import { app, DATABASE_URL } from "./firebase-init.js";
import {
  getDatabase, ref, get, set, update, push, onValue, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

export const CONFIG = {
  // true  = visitor comments show immediately; false = they wait for approval in the CMS.
  AUTO_APPROVE_COMMENTS: false,
  COMMENT_COOLDOWN_MS: 30 * 1000,
  MAX_COMMENT_LENGTH: 1000
};

const db = DATABASE_URL ? getDatabase(app, DATABASE_URL) : getDatabase(app);

const toList = snap => {
  const v = snap.val();
  return v ? Object.entries(v).map(([id, rec]) => ({ ...rec, id: rec && rec.id ? rec.id : id })) : [];
};
const values = x => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x) : []);

export function normalizeArticle(a) {
  if (!a) return null;
  return {
    ...a,
    images: values(a.images).filter(i => i && i.url),
    status: a.status || "published"
  };
}

/* ------------------------------ Articles ------------------------------ */
export function watchArticles(cb, onError) {
  return onValue(ref(db, "articles"), snap => cb(toList(snap).map(normalizeArticle)), onError);
}

export async function getArticle(id) {
  const snap = await get(ref(db, `articles/${id}`));
  return snap.exists() ? normalizeArticle({ id, ...snap.val() }) : null;
}

export function watchArticle(id, cb, onError) {
  return onValue(ref(db, `articles/${id}`), snap => cb(snap.exists() ? normalizeArticle({ id, ...snap.val() }) : null), onError);
}

// Article numbers follow the publication date: MM-DD-001, MM-DD-002, ...
export async function nextArticleId(dateStr) {
  const [, , mm, dd] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr) || [];
  if (!mm) throw new Error("Invalid publication date.");
  const key = `${mm}-${dd}`;
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await runTransaction(ref(db, `counters/${key}`), cur => (Number(cur) || 0) + 1);
    const id = `${key}-${String(res.snapshot.val()).padStart(3, "0")}`;
    if (!(await get(ref(db, `articles/${id}`))).exists()) return id;   // skip numbers already taken
  }
  throw new Error("Could not allocate an article number.");
}

const clip = (s, n) => String(s ?? "").slice(0, n);

function articleRecord(d) {
  return {
    category: clip(d.category, 60),
    title: clip(d.title, 200),
    subtitle: clip(d.subtitle, 400),
    author: clip(d.author, 80),
    authorAvatar: clip(d.authorAvatar, 300),
    publishDate: d.publishDate,
    content: String(d.content || ""),
    images: (d.images || []).filter(i => i && i.url).map(i => ({ url: clip(i.url, 1500), caption: clip(i.caption, 300) }))
  };
}

export async function createArticle(d) {
  const id = await nextArticleId(d.publishDate);
  const now = Date.now();
  const shortCode = await claimCode({ type: "article", articleId: id, createdAt: now });   // unique short link for this article
  await set(ref(db, `articles/${id}`), { ...articleRecord(d), id, shortCode, status: "published", createdAt: now, updatedAt: now, createdBy: clip(d.createdBy, 120) });
  return id;
}

export async function updateArticle(id, d) {
  await update(ref(db, `articles/${id}`), { ...articleRecord(d), updatedAt: Date.now(), updatedBy: clip(d.updatedBy, 120) });
}

export const setArticleStatus = (id, status) =>
  update(ref(db, `articles/${id}`), { status, updatedAt: Date.now() });

// Permanently removes the article together with its comments and ratings.
export const deleteArticle = (id, shortCode) =>
  update(ref(db), { [`articles/${id}`]: null, [`comments/${id}`]: null, [`ratings/${id}`]: null, ...(shortCode ? { [`shortlinks/${shortCode}`]: null } : {}) });

/* ------------------------------ Comments ------------------------------ */
export function watchComments(articleId, cb, onError) {
  return onValue(ref(db, `comments/${articleId}`), snap => {
    cb(toList(snap).map(c => ({ ...c, articleId })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
  }, onError);
}

export function watchAllComments(cb, onError) {
  return onValue(ref(db, "comments"), snap => {
    const out = [];
    const all = snap.val() || {};
    for (const [articleId, group] of Object.entries(all)) {
      for (const [key, c] of Object.entries(group || {})) out.push({ ...c, id: key, articleId });
    }
    cb(out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
  }, onError);
}

export async function addComment(articleId, { name, email, text }) {
  const r = push(ref(db, `comments/${articleId}`));
  await set(r, {
    name: clip(name, 60).trim(),
    email: clip(email, 120).trim().toLowerCase(),
    text: clip(text, CONFIG.MAX_COMMENT_LENGTH).trim(),
    status: CONFIG.AUTO_APPROVE_COMMENTS ? "approved" : "pending",
    createdAt: Date.now()
  });
  return r.key;
}

export const setCommentStatus = (articleId, key, status) =>
  update(ref(db, `comments/${articleId}/${key}`), { status });
export const deleteComment = (articleId, key) =>
  update(ref(db), { [`comments/${articleId}/${key}`]: null });

/* ------------------------------- Ratings ------------------------------- */
export function summarize(ratingsObj) {
  const dist = [0, 0, 0, 0, 0];
  let total = 0, count = 0;
  for (const r of Object.values(ratingsObj || {})) {
    const v = Number(r && r.value);
    if (v >= 1 && v <= 5) { dist[v - 1]++; total += v; count++; }
  }
  return { count, total, average: count ? total / count : 0, dist };
}

export function watchRatings(articleId, cb, onError) {
  return onValue(ref(db, `ratings/${articleId}`), snap => cb(snap.val() || {}), onError);
}
export function watchAllRatings(cb, onError) {
  return onValue(ref(db, "ratings"), snap => cb(snap.val() || {}), onError);
}
// One rating per visitor/device per article: voting again replaces the earlier value.
export const setRating = (articleId, voterId, value) =>
  set(ref(db, `ratings/${articleId}/${voterId}`), { value, at: Date.now() });

/* ------------------------------ Short links ------------------------------
   /shortlinks/{code}  ->  { type: "article", articleId }   (created automatically when an article is published)
                           { type: "url", url }              (created with the Short Link Converter)
   A code is 3 letters + 3 digits (e.g. "Rtz482"). Codes are claimed with a database transaction, so two links
   can never get the same code, even if two people publish at the same moment. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";   // no I, O, l, o (easy to misread)
const DIGITS = "23456789";
export const CODE_RE = /^[A-Za-z]{3}[0-9]{3}$/;
const pick = (chars, n) => {
  const b = crypto.getRandomValues(new Uint32Array(n));
  return Array.from(b, x => chars[x % chars.length]).join("");
};
export const randomCode = () => pick(LETTERS, 3) + pick(DIGITS, 3);

// Reserve a fresh code for `payload`. Resolves to the code; retries on the (rare) collision.
export async function claimCode(payload) {
  for (let i = 0; i < 40; i++) {
    const code = randomCode();
    const res = await runTransaction(ref(db, `shortlinks/${code}`), cur => (cur ? undefined : payload));
    if (res.committed) return code;
  }
  throw new Error("Could not create a unique short link. Please try again.");
}

export async function getShortLink(code) {
  const snap = await get(ref(db, `shortlinks/${code}`));
  return snap.exists() ? snap.val() : null;
}

export function watchShortLinks(cb, onError) {
  return onValue(ref(db, "shortlinks"), snap => {
    const v = snap.val() || {};
    cb(Object.entries(v).map(([code, r]) => ({ ...r, code })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
  }, onError);
}

export async function createUrlShortLink(url) {
  return claimCode({ type: "url", url: clip(url, 2000), createdAt: Date.now() });
}
export const deleteShortLink = code => update(ref(db), { [`shortlinks/${code}`]: null });

// Give published articles that were created before short links existed their own code (done once, from the CMS).
export async function ensureArticleCodes(list) {
  for (const a of list) {
    if (a.shortCode) continue;
    const shortCode = await claimCode({ type: "article", articleId: a.id, createdAt: Date.now() });
    await update(ref(db, `articles/${a.id}`), { shortCode });
  }
}

/* ------------------------------- Helpers ------------------------------- */
export function manilaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "";
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
}

// Public addresses. Both point at real folders with an index.html (/a/ and /s/), with the code in the query string,
// so they work on every host without any rewrite rules:   https://your-domain/a/?Rtz482
export const articleUrl = a => (typeof a === "object" && a ? (a.shortCode ? `/a/?${a.shortCode}` : `/a/?id=${a.id}`) : `/a/?id=${a}`);
export const shortUrl = code => `/s/?${code}`;
export const siteArticleUrl = a => `${location.origin}${articleUrl(a)}`;
export const siteShortUrl = code => `${location.origin}${shortUrl(code)}`;
