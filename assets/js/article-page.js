import {
  watchArticle, watchComments, watchRatings, addComment, setRating, summarize,
  formatDate, articleUrl, ARTICLE_ID_RE, CONFIG
} from "./db.js";
import { sanitizeHtml, escapeHtml, safeUrl } from "./sanitize.js";

const root = document.getElementById("article-root");
const ID_RE = /^\d{2}-\d{2}-\d{3}$/;

// New public URLs are /a/{randomCode}. Older numbered article URLs remain supported.
const lastSeg = decodeURIComponent(location.pathname.replace(/\/+$/, "").split("/").pop() || "").replace(/\.html$/, "");
const fromPath = (ARTICLE_ID_RE.exec(lastSeg) || [])[1];
const params = new URLSearchParams(location.search);
const shortCode = (params.get("short") || "").trim();
const legacyId = fromPath || (params.get("id") || "").trim();

const ORG = "929 FIRE AND RESCUE VOLUNTEER - RADIO COMMUNICATION INC.";
const crumbsBase = `<a href="/">Home</a> <span>/</span> <a href="/blog/">Blog</a> <span>/</span> <a href="/blog/">Articles 2026</a>`;

function showState(title, text) {
  document.title = `${title} | ${ORG}`;
  root.innerHTML = `
    <header class="article-hero no-gallery"><div class="article-wrap">
      <nav class="crumbs" aria-label="Breadcrumb">${crumbsBase}</nav>
      <h1 class="article-title" style="font-size:clamp(1.8rem,4.5vw,3rem)">${escapeHtml(title)}</h1>
    </div></header>
    <div class="state-box"><p>${escapeHtml(text)}</p>
      <a class="btn btn--primary" href="/blog/">Browse all articles</a></div>`;
}

let stopComments = null, stopRatings = null, rendered = "";
let loadingTimer = setTimeout(() => {
  if (!rendered) showState("Can't load the article", "The article database did not respond. Please check your connection and try again.");
}, 15000);

function watchResolvedArticle(articleId) {
  if (!/^\d{2}-\d{2}-\d{3}$/.test(articleId || "")) {
    clearTimeout(loadingTimer);
    showState("Article not found", "This link is not associated with a published article.");
    return;
  }
  watchArticle(articleId, article => {
    clearTimeout(loadingTimer);
    if (!article) return showState("Article not found", "We couldn't find an article with this number. It may have been removed.");
    if (article.status !== "published") return showState("Article unavailable", "This article is no longer available.");
    const sig = JSON.stringify([article.updatedAt, article.title, article.status]);
    if (sig === rendered) return;
    rendered = sig;
    render(article);
    if (stopComments) stopComments();
    if (stopRatings) stopRatings();
    stopRatings = initRatings(article.id);
    stopComments = initComments(article.id);
  }, () => {
    clearTimeout(loadingTimer);
    showState("Can't load the article", "We couldn't reach the article database. Please try again in a moment.");
  });
}

async function resolveAndWatch() {
  try {
    if (shortCode) {
      const mapping = await getShortLink(shortCode);
      if (mapping && mapping.type === "article" && mapping.articleId) return watchResolvedArticle(mapping.articleId);
      // Compatibility for legacy article IDs opened through /a/{id}.
      if (/^\d{2}-\d{2}-\d{3}$/.test(shortCode)) {
        const legacy = await getArticle(shortCode);
        if (legacy) return watchResolvedArticle(shortCode);
      }
      clearTimeout(loadingTimer);
      return showState("Article not found", "This short link does not point to an available article.");
    }
    watchResolvedArticle(legacyId);
  } catch {
    clearTimeout(loadingTimer);
    showState("Can't load the article", "We couldn't resolve this article link. Please try again in a moment.");
  }
}
resolveAndWatch();

/* ------------------------------ Rendering ------------------------------ */
function render(a) {
  const images = a.images.map(i => ({ url: safeUrl(i.url), caption: i.caption || "" })).filter(i => i.url);
  const avatar = a.authorAvatar && /^\/[^/]/.test(a.authorAvatar) ? a.authorAvatar : "/assets/img/logo-192.png";
  const title = a.title || "Untitled";

  document.title = `${title} | ${ORG}`;
  const plain = (a.subtitle || (a.content || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 200);
  setMeta('meta[name="description"]', plain);

  // Keep the canonical short address in the browser bar.
  try {
    const want = articleUrl(a);
    if (location.pathname !== want) history.replaceState(null, "", want + location.hash);
  } catch { /* not critical */ }

  const pad = n => String(n).padStart(2, "0");
  root.innerHTML = `
    <article>
      <header class="article-hero ${images.length ? "" : "no-gallery"}">
        <div class="article-wrap">
          <nav class="crumbs" aria-label="Breadcrumb">${crumbsBase} <span>/</span>
            <span class="crumb-current">${escapeHtml(a.id)} · ${escapeHtml(title)}</span></nav>
          ${a.category ? `<span class="article-tag">${escapeHtml(a.category)}</span>` : ""}
          <h1 class="article-title">${escapeHtml(title)}</h1>
          ${a.subtitle ? `<p class="article-subtitle">${escapeHtml(a.subtitle)}</p>` : ""}
          <div class="byline">
            <span class="author"><img src="${escapeHtml(avatar)}" alt=""><span>${escapeHtml(a.author || "929 Volunteers")}</span></span>
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
              <time datetime="${escapeHtml(a.publishDate)}">${escapeHtml(formatDate(a.publishDate))}</time>
            </span>
            <span>No. ${escapeHtml(a.id)}</span>
          </div>
        </div>
      </header>

      ${images.length ? `
      <section class="article-gallery article-wrap" aria-label="Article photo gallery">
        <div class="gallery-shell" data-gallery>
          <div class="gallery-topline">
            <span class="gallery-label">PHOTO GALLERY</span>
            <span class="gallery-count" data-gallery-count>01 / ${pad(images.length)}</span>
          </div>
          <div class="gallery-stage">
            ${images.length > 1 ? `<button class="gallery-arrow gallery-prev" type="button" aria-label="Previous photo" data-gallery-prev><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>` : ""}
            <div class="gallery-slides">
              ${images.map((img, i) => `
              <figure class="gallery-slide ${i === 0 ? "is-active" : ""}">
                <img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.caption || `${title} – photo ${i + 1}`)}" referrerpolicy="no-referrer" ${i ? 'loading="lazy"' : ""}>
                ${img.caption ? `<figcaption>${escapeHtml(img.caption)}</figcaption>` : ""}
              </figure>`).join("")}
            </div>
            ${images.length > 1 ? `<button class="gallery-arrow gallery-next" type="button" aria-label="Next photo" data-gallery-next><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>` : ""}
          </div>
          ${images.length > 1 ? `
          <div class="gallery-bottom">
            <div class="gallery-dots" aria-label="Choose a photo">
              ${images.map((_, i) => `<button class="gallery-dot ${i === 0 ? "is-active" : ""}" type="button" aria-label="Show photo ${i + 1}"></button>`).join("")}
            </div>
            <span class="gallery-hint">Use arrows or swipe to browse photos</span>
          </div>` : ""}
        </div>
      </section>` : ""}

      <div class="article-body"><div class="article-wrap">
        <div id="article-content">${sanitizeHtml(a.content)}</div>
        <div class="article-end">
          <a class="btn btn--dark" href="/blog/">← All Articles</a>
          <a class="btn btn--primary" style="color:#fff" href="/#contact">Contact Us</a>
        </div>
      </div></div>

      <section class="engage" aria-label="Rating and comments"><div class="article-wrap">
        <div class="panel" id="rating-panel">
          <h2>Rate this article</h2>
          <p class="sub">Tap a star to give your rating. You can change it later.</p>
          <div class="rate-row">
            <div class="stars" id="rate-stars" role="radiogroup" aria-label="Rate this article from 1 to 5 stars">
              ${[1, 2, 3, 4, 5].map(n => `<button class="star-btn" type="button" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? "s" : ""}" data-star="${n}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.4l-5.9 3.3 1.2-6.6L2.5 9.5l6.6-.9z"/></svg></button>`).join("")}
            </div>
            <div class="rate-summary" id="rate-summary"><strong>–</strong><span>No ratings yet</span></div>
          </div>
          <p class="rate-note" id="rate-note" role="status"></p>
        </div>

        <div class="panel" id="comments-panel">
          <h2>Comments <span id="comment-count" style="color:var(--muted);font-weight:600"></span></h2>
          <p class="sub">Share your thoughts. Your email address is required but is never shown publicly.${CONFIG.AUTO_APPROVE_COMMENTS ? "" : " Comments appear after review by our team."}</p>
          <form class="cform" id="comment-form" novalidate>
            <div class="row">
              <div><label for="c-name">Name</label><input id="c-name" name="name" maxlength="60" autocomplete="name" required></div>
              <div><label for="c-email">Email</label><input id="c-email" name="email" type="email" maxlength="120" autocomplete="email" required></div>
            </div>
            <div><label for="c-text">Comment</label><textarea id="c-text" name="text" maxlength="${CONFIG.MAX_COMMENT_LENGTH}" required></textarea></div>
            <input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
            <p class="msg" id="comment-msg" role="status"></p>
            <div class="foot">
              <p class="hint"><span id="c-left">${CONFIG.MAX_COMMENT_LENGTH}</span> characters left</p>
              <button class="btn btn--primary" type="submit">Post Comment</button>
            </div>
          </form>
          <ul class="comment-list" id="comment-list"></ul>
          <p class="empty" id="comment-empty">No comments yet. Be the first to share your thoughts.</p>
        </div>
      </div></section>
    </article>`;

  initGallery(root.querySelector("[data-gallery]"));
}

function setMeta(sel, value) {
  const el = document.querySelector(sel);
  if (el) el.setAttribute("content", value);
}

/* ------------------------------- Gallery ------------------------------- */
function initGallery(gallery) {
  if (!gallery) return;
  const slides = [...gallery.querySelectorAll(".gallery-slide")];
  const dots = [...gallery.querySelectorAll(".gallery-dot")];
  const count = gallery.querySelector("[data-gallery-count]");
  let active = 0, startX = 0;

  const show = i => {
    active = (i + slides.length) % slides.length;
    slides.forEach((s, n) => { s.classList.toggle("is-active", n === active); s.setAttribute("aria-hidden", n === active ? "false" : "true"); });
    dots.forEach((d, n) => { d.classList.toggle("is-active", n === active); n === active ? d.setAttribute("aria-current", "true") : d.removeAttribute("aria-current"); });
    count.textContent = `${String(active + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
  };
  slides.forEach(s => {                       // a broken URL should never leave an empty black slide
    const img = s.querySelector("img");
    img.addEventListener("error", () => {
      img.replaceWith(Object.assign(document.createElement("div"), {
        textContent: "This image could not be loaded.",
        style: "display:grid;place-items:center;height:clamp(250px,55vw,590px);color:rgba(255,255,255,.6);font-size:.9rem"
      }));
    }, { once: true });
  });
  if (slides.length < 2) return;
  gallery.querySelector("[data-gallery-prev]").addEventListener("click", () => show(active - 1));
  gallery.querySelector("[data-gallery-next]").addEventListener("click", () => show(active + 1));
  dots.forEach((d, i) => d.addEventListener("click", () => show(i)));
  const stage = gallery.querySelector(".gallery-stage");
  stage.addEventListener("touchstart", e => { startX = e.changedTouches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", e => {
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 45) show(active + (dx < 0 ? 1 : -1));
  }, { passive: true });
  gallery.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft") show(active - 1);
    if (e.key === "ArrowRight") show(active + 1);
  });
  show(0);
}

/* ------------------------------- Ratings ------------------------------- */
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }

function voterId() {
  let id = lsGet("929_voter");
  if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = "v" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    lsSet("929_voter", id);
  }
  return id;
}

function initRatings(id) {
  const stars = [...document.querySelectorAll("#rate-stars .star-btn")];
  const summary = document.getElementById("rate-summary");
  const note = document.getElementById("rate-note");
  const me = voterId();
  let mine = 0, busy = false;

  const paint = n => stars.forEach((s, i) => {
    s.classList.toggle("is-on", i < n);
    s.setAttribute("aria-checked", String(mine === i + 1));
  });
  stars.forEach((btn, i) => {
    btn.addEventListener("mouseenter", () => paint(i + 1));
    btn.addEventListener("focus", () => paint(i + 1));
    btn.addEventListener("mouseleave", () => paint(mine));
    btn.addEventListener("blur", () => paint(mine));
    btn.addEventListener("click", async () => {
      if (busy || mine === i + 1) return;
      busy = true; note.textContent = "Saving…";
      try {
        await setRating(id, me, i + 1);
        note.textContent = "Thank you for rating this article!";
      } catch {
        note.textContent = "Sorry, your rating couldn't be saved. Please try again.";
      }
      busy = false;
    });
  });

  return watchRatings(id, data => {
    mine = Number(data[me] && data[me].value) || 0;
    paint(mine);
    const s = summarize(data);
    summary.innerHTML = s.count
      ? `<strong>${s.average.toFixed(1)} <span style="font-size:1rem;color:var(--muted);font-weight:600">/ 5</span></strong>
         <span>${s.count} rating${s.count > 1 ? "s" : ""} · ${s.total} star${s.total > 1 ? "s" : ""} in total</span>`
      : `<strong>–</strong><span>No ratings yet</span>`;
  });
}

/* ------------------------------- Comments ------------------------------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function initComments(id) {
  const form = document.getElementById("comment-form");
  const list = document.getElementById("comment-list");
  const empty = document.getElementById("comment-empty");
  const countEl = document.getElementById("comment-count");
  const msg = document.getElementById("comment-msg");
  const left = document.getElementById("c-left");
  const textEl = form.elements.text;
  let all = [];

  const say = (text, ok) => { msg.textContent = text; msg.className = `msg ${ok ? "msg--ok" : "msg--err"} is-shown`; };
  const rememberedEmail = lsGet("929_commenter");
  if (rememberedEmail) { try { const r = JSON.parse(rememberedEmail); form.elements.name.value = r.name || ""; form.elements.email.value = r.email || ""; } catch { /* ignore */ } }

  textEl.addEventListener("input", () => { left.textContent = String(CONFIG.MAX_COMMENT_LENGTH - textEl.value.length); });

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (form.elements.website.value) return;                        // honeypot: bots fill hidden fields
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim().toLowerCase();
    const text = textEl.value.trim();
    if (name.length < 2) return say("Please enter your name.", false);
    if (!EMAIL_RE.test(email)) return say("Please enter a valid email address.", false);
    if (text.length < 3) return say("Please write a comment.", false);
    if (text.length > CONFIG.MAX_COMMENT_LENGTH) return say(`Comments are limited to ${CONFIG.MAX_COMMENT_LENGTH} characters.`, false);

    const wait = CONFIG.COMMENT_COOLDOWN_MS - (Date.now() - Number(lsGet("929_last_comment") || 0));
    if (wait > 0) return say(`Please wait ${Math.ceil(wait / 1000)} seconds before posting another comment.`, false);
    if (all.some(c => c.email === email && c.text === text)) return say("You've already posted this comment.", false);

    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await addComment(id, { name, email, text });
      lsSet("929_last_comment", String(Date.now()));
      lsSet("929_commenter", JSON.stringify({ name, email }));
      textEl.value = ""; left.textContent = String(CONFIG.MAX_COMMENT_LENGTH);
      say(CONFIG.AUTO_APPROVE_COMMENTS ? "Thank you! Your comment has been posted." : "Thank you! Your comment was submitted and will appear after review.", true);
    } catch {
      say("Sorry, your comment couldn't be submitted. Please try again.", false);
    }
    btn.disabled = false;
  });

  return watchComments(id, comments => {
    all = comments;
    const shown = comments.filter(c => c.status === "approved");
    countEl.textContent = shown.length ? `(${shown.length})` : "";
    empty.hidden = shown.length > 0;
    list.innerHTML = shown.map(c => `
      <li class="comment">
        <div class="comment__head">
          <span class="comment__avatar" aria-hidden="true">${escapeHtml((c.name || "?").trim().charAt(0).toUpperCase())}</span>
          <div><div class="comment__name">${escapeHtml(c.name || "Visitor")}</div>
          <div class="comment__time">${escapeHtml(new Date(c.createdAt || Date.now()).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }))}</div></div>
        </div>
        <p class="comment__text">${escapeHtml(c.text)}</p>
      </li>`).join("");
  });
}
