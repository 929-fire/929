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

// Short, readable URL slug built from the title, e.g. "Fire Safety Seminar 2026" -> "fire-safety-seminar-2026".
export function slugify(title) {
  const base = String(title || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (base.length <= 40) return base;
  const cut = base.slice(0, 40);
  const at = cut.lastIndexOf("-");
  return (at > 15 ? cut.slice(0, at) : cut).replace(/-+$/, "");
}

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

// Reserve a case-sensitive short code in Firebase before assigning it. The transaction
// prevents two CMS users from claiming the same code at the same time.
const randomShortCode = () => {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const pick = chars => chars[Math.floor(Math.random() * chars.length)];
  return Array.from({ length: 3 }, () => pick(letters)).join("") +
    Array.from({ length: 3 }, () => pick(digits)).join("");
};

async function reserveShortCode(record) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const code = randomShortCode();
    const result = await runTransaction(ref(db, `shortLinks/${code}`), current =>
      current === null ? { ...record, createdAt: Date.now() } : undefined,
      { applyLocally: false }
    );
    if (result.committed) return code;
  }
  throw new Error("Unable to allocate a unique short link. Please publish again.");
}

export async function createUrlShortLink(destination) {
  const url = String(destination || "").trim();
  if (!/^https?:\/\//i.test(url)) throw new Error("Enter a valid http:// or https:// URL.");
  const code = await reserveShortCode({ type: "url", url });
  return code;
}

export async function getShortLink(code) {
  const snap = await get(ref(db, `shortLinks/${code}`));
  return snap.exists() ? snap.val() : null;
}

export async function createArticle(d) {
  const id = await nextArticleId(d.publishDate);
  const code = await reserveShortCode({ type: "article", articleId: id });
  const now = Date.now();
  try {
    await set(ref(db, `articles/${id}`), {
      ...articleRecord(d), id, slug: slugify(d.title), shortCode: code,
      status: "published", createdAt: now, updatedAt: now, createdBy: clip(d.createdBy, 120)
    });
  } catch (error) {
    // Release the reserved code if the article write fails, so it can be safely reused.
    await set(ref(db, `shortLinks/${code}`), null).catch(() => {});
    throw error;
  }
  return { id, shortCode: code };
}

export async function updateArticle(id, d) {
  await update(ref(db, `articles/${id}`), { ...articleRecord(d), updatedAt: Date.now(), updatedBy: clip(d.updatedBy, 120) });
}

export const setArticleStatus = (id, status) =>
  update(ref(db, `articles/${id}`), { status, updatedAt: Date.now() });

// Permanently removes the article, its engagement data, and its reserved article short code.
export async function deleteArticle(id) {
  const article = await getArticle(id);
  const changes = { [`articles/${id}`]: null, [`comments/${id}`]: null, [`ratings/${id}`]: null };
  if (article?.shortCode) changes[`shortLinks/${article.shortCode}`] = null;
  await update(ref(db), changes);
}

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

/* ------------------------------- Helpers ------------------------------- */
export function manilaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "";
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
}
// Public article address:  /blog/article-2026/MM-DD-XXX-short-title
// Only the leading MM-DD-XXX number identifies the article; the title part is for readability, so a link
// still works if the title is edited later or the slug is left off.
export const ARTICLE_ID_RE = /^(\d{2}-\d{2}-\d{3})(?:-.*)?$/;
export const articleUrl = (idOrArticle, title) => {
  const a = typeof idOrArticle === "object" && idOrArticle ? idOrArticle : { id: idOrArticle, title };
  // New articles use database-backed random codes; old records retain a compatible ID fallback.
  return `/a/${encodeURIComponent(a.shortCode || a.id)}`;
};
// Full address for sharing. Built from the address the site is actually opened on, so it is correct on any domain.
export const siteArticleUrl = (idOrArticle, title) => `${location.origin}${articleUrl(idOrArticle, title)}`;
