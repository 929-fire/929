import { currentUser, logout } from "/login/auth.js";
import {
  watchArticles, watchAllComments, watchAllRatings, createArticle, updateArticle, setArticleStatus,
  deleteArticle, setCommentStatus, deleteComment, summarize, manilaToday, formatDate, articleUrl, siteArticleUrl, siteShortUrl,
  createUrlShortLink, deleteShortLink, watchShortLinks, ensureArticleCodes
} from "/assets/js/db.js";
import { sanitizeHtml, escapeHtml as esc, safeUrl } from "/assets/js/sanitize.js";

/* ------------------------------ Access guard ------------------------------ */
const user = currentUser();
if (!user) { location.replace("/login/"); throw new Error("Not signed in"); }

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $("#view");

$("#u-name").textContent = user.name;
$("#u-email").textContent = user.email;
$("#u-avatar").src = user.avatar;
$("#logout").addEventListener("click", () => { logout(); location.replace("/login/"); });

/* ------------------------------ Shared state ------------------------------ */
const state = { articles: [], comments: [], ratings: {}, links: [], loaded: { a: false, c: false, r: false } };
let editorActive = false;

const connBanner = $("#conn");
const onErr = e => {
  connBanner.hidden = false;
  connBanner.textContent = "Can't read from the database (" + (e && e.code ? e.code : "connection problem") + "). Check your Firebase rules and database URL in assets/js/firebase-init.js.";
};

let coding = false;
watchArticles(list => {
  state.articles = list; state.loaded.a = true; connBanner.hidden = true; refresh();
  // articles published before short links existed get their own short link (once, automatically)
  const missing = list.filter(a => !a.shortCode);
  if (missing.length && !coding) { coding = true; ensureArticleCodes(missing).catch(() => {}).finally(() => { coding = false; }); }
}, onErr);
watchShortLinks(list => { state.links = list; refresh(); }, () => {});
watchAllComments(list => { state.comments = list; state.loaded.c = true; refresh(); }, onErr);
watchAllRatings(obj => { state.ratings = obj; state.loaded.r = true; refresh(); }, onErr);

const ready = () => state.loaded.a && state.loaded.c && state.loaded.r;
const ratingOf = id => summarize(state.ratings[id]);
const commentsOf = id => state.comments.filter(c => c.articleId === id);
const byDate = (a, b) => (b.publishDate || "").localeCompare(a.publishDate || "") || b.id.localeCompare(a.id);
const titleOf = id => (state.articles.find(a => a.id === id) || {}).title || id;

function refresh() {
  const pub = state.articles.filter(a => a.status === "published").length;
  const arc = state.articles.filter(a => a.status === "archived").length;
  const pend = state.comments.filter(c => c.status === "pending").length;
  $("#n-articles").textContent = pub || "";
  $("#n-archived").textContent = arc || "";
  $("#n-comments").textContent = pend || "";
  if (!editorActive) render();            // never redraw while someone is typing in the editor
}

/* ------------------------------ UI helpers ------------------------------ */
function toast(html, err) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.innerHTML = html;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), err ? 7000 : 5000);
}

const dlg = $("#confirm");
function confirmBox(title, text, okLabel = "Confirm", danger = true) {
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = text;
  const ok = $("#confirm-ok");
  ok.textContent = okLabel;
  ok.className = "btn " + (danger ? "btn--primary" : "btn--dark");
  return new Promise(resolve => {
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true });
    dlg.returnValue = "cancel";
    dlg.showModal();
  });
}

async function run(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast("Something went wrong: " + esc(e && e.message ? e.message : "please try again"), true); return false; }
}

const stars = avg => {
  const n = Math.round(avg);
  return `<span class="mini-stars" aria-label="${avg.toFixed(1)} out of 5">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
};
const when = ts => new Date(ts || 0).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
const loading = `<div class="card empty-state"><strong>Loading…</strong>Connecting to the database.</div>`;

/* ------------------------------ Mobile nav ------------------------------ */
const burger = $("#burger"), scrim = $("#scrim");
function setNav(open) {
  document.body.classList.toggle("nav-open", open);
  scrim.hidden = !open;
  burger.setAttribute("aria-expanded", String(open));
  burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
burger.addEventListener("click", () => setNav(!document.body.classList.contains("nav-open")));
scrim.addEventListener("click", () => setNav(false));
document.addEventListener("keydown", e => { if (e.key === "Escape") setNav(false); });
$("#side").addEventListener("click", e => { if (e.target.closest("a")) setNav(false); });

/* ------------------------------ Router ------------------------------ */
function route() {
  const h = location.hash.replace(/^#/, "") || "/";
  const [, name = "", arg = ""] = h.split("/");
  return { name: name || "overview", arg: decodeURIComponent(arg) };
}
window.addEventListener("hashchange", () => { editorActive = false; render(true); });

function render(fresh) {
  const { name, arg } = route();
  const nav = { overview: "overview", articles: "articles", archived: "archived", comments: "comments", ratings: "ratings", shortlinks: "shortlinks", new: "articles", edit: "articles" }[name] || "overview";
  $$("#cms-nav a").forEach(a => { const on = a.dataset.route === nav; a.classList.toggle("is-active", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  const titles = { overview: "Overview", articles: "Articles", archived: "Archive", comments: "Comments", ratings: "Star Rating", shortlinks: "Short Link Converter", new: "Create New Article", edit: "Edit Article" };
  $("#page-title").textContent = titles[name] || "Overview";
  document.title = `${titles[name] || "Overview"} | 929 Content Management Dashboard`;

  if (!ready()) { view.innerHTML = loading; return; }
  if (name === "new" || name === "edit") return renderEditor(name === "edit" ? arg : null, fresh);
  ({ articles: renderArticles, archived: renderArchived, comments: renderComments, ratings: renderRatings, shortlinks: renderShortLinks }[name] || renderOverview)();
  if (fresh) window.scrollTo({ top: 0 });
}

/* ------------------------------ Overview ------------------------------ */
function renderOverview() {
  const pub = state.articles.filter(a => a.status === "published");
  const arc = state.articles.filter(a => a.status === "archived");
  const pend = state.comments.filter(c => c.status === "pending");
  let count = 0, total = 0;
  pub.forEach(a => { const s = ratingOf(a.id); count += s.count; total += s.total; });
  const recent = [...pub].sort(byDate).slice(0, 5);
  view.innerHTML = `
    <section class="stats" aria-label="Summary">
      <div class="stat stat--red"><small>Published</small><strong>${pub.length}</strong></div>
      <div class="stat"><small>Archived</small><strong>${arc.length}</strong></div>
      <div class="stat stat--amber"><small>Comments to review</small><strong>${pend.length}</strong></div>
      <div class="stat"><small>Total comments</small><strong>${state.comments.length}</strong></div>
      <div class="stat"><small>Ratings received</small><strong>${count}</strong></div>
      <div class="stat"><small>Stars received</small><strong>${total}</strong></div>
    </section>
    <div class="two-col">
      <section class="card"><div class="card-head"><h2>Recent articles</h2><a class="btn btn--line btn--sm" href="#/articles">View all</a></div>
        ${recent.length ? `<div class="clist">${recent.map(a => `
          <div class="citem"><div class="citem__head"><strong><a href="#/edit/${esc(a.id)}" style="text-decoration:none">${esc(a.title)}</a></strong></div>
          <div class="citem__meta">${esc(a.id)} · ${esc(formatDate(a.publishDate))} · ${stars(ratingOf(a.id).average)} ${ratingOf(a.id).count} rating(s) · ${commentsOf(a.id).length} comment(s)</div></div>`).join("")}</div>`
          : `<div class="empty-state"><strong>No articles yet</strong>Create your first article to get started.<br><br><a class="btn btn--primary btn--sm" style="color:#fff" href="#/new">New Article</a></div>`}
      </section>
      <section class="card"><div class="card-head"><h2>Comments awaiting review</h2><a class="btn btn--line btn--sm" href="#/comments">Manage</a></div>
        ${pend.length ? `<div class="clist">${pend.slice(0, 5).map(c => `
          <div class="citem is-pending"><div class="citem__head"><strong>${esc(c.name)}</strong><span class="citem__meta">${esc(c.articleId)}</span></div>
          <p class="citem__text">${esc(c.text.length > 160 ? c.text.slice(0, 160) + "…" : c.text)}</p></div>`).join("")}</div>`
          : `<div class="empty-state"><strong>All caught up</strong>No comments are waiting for review.</div>`}
      </section>
    </div>`;
}

/* ------------------------------ Article lists ------------------------------ */
function articleTable(list, archived) {
  if (!list.length) return `<div class="empty-state"><strong>${archived ? "No archived articles" : "No articles found"}</strong>${archived ? "Archived articles are kept here until you restore or delete them." : "Try a different search, or create a new article."}</div>`;
  return `<table class="tbl"><thead><tr><th>No.</th><th>Article</th><th>Published</th><th>Rating</th><th>Comments</th><th>Actions</th></tr></thead><tbody>
    ${list.map(a => {
      const r = ratingOf(a.id), cs = commentsOf(a.id), pend = cs.filter(c => c.status === "pending").length;
      return `<tr data-id="${esc(a.id)}">
        <td class="t-id" data-label="No.">${esc(a.id)}</td>
        <td class="t-main"><div class="t-title">${archived ? esc(a.title) : `<a href="${esc(articleUrl(a))}" target="_blank" rel="noopener">${esc(a.title)}</a>`}</div>
          <div class="small muted">${esc(a.category || "No category")} · ${esc(a.author || "")}</div>
          ${a.shortCode ? `<div class="small muted">Short link: <code class="code">/a/?${esc(a.shortCode)}</code></div>` : ""}</td>
        <td data-label="Published">${esc(formatDate(a.publishDate))}</td>
        <td data-label="Rating">${r.count ? `${stars(r.average)} <span class="small muted">${r.average.toFixed(1)} (${r.count})</span>` : `<span class="muted small">No ratings</span>`}</td>
        <td data-label="Comments">${cs.length}${pend ? ` <span class="badge badge--wait">${pend} new</span>` : ""}</td>
        <td class="t-actions"><div class="actions">
          ${archived ? `<button class="btn btn--line btn--sm" data-act="restore">Restore</button>`
            : `<a class="btn btn--line btn--sm" href="#/edit/${esc(a.id)}">Edit</a>
               <button class="btn btn--line btn--sm" data-act="copy" title="Copy public link">Copy link</button>
               <button class="btn btn--line btn--sm" data-act="archive">Archive</button>`}
          <button class="btn btn--danger btn--sm" data-act="delete">Delete</button>
        </div></td></tr>`;
    }).join("")}</tbody></table>`;
}

let search = "";
function listView(archived) {
  const all = state.articles.filter(a => (a.status === "archived") === archived).sort(byDate);
  const q = search.trim().toLowerCase();
  const list = q ? all.filter(a => [a.id, a.title, a.category, a.author, a.subtitle].join(" ").toLowerCase().includes(q)) : all;
  view.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div class="toolbar grow"><input class="grow" type="search" id="q" placeholder="Search by number, title, category or author…" value="${esc(search)}" aria-label="Search articles"></div>
        ${archived ? "" : `<a class="btn btn--primary btn--sm" style="color:#fff" href="#/new">+ New Article</a>`}
      </div>
      <div id="tbl">${articleTable(list, archived)}</div>
    </section>`;
  $("#q").addEventListener("input", e => {
    search = e.target.value;
    const q2 = search.trim().toLowerCase();
    const l2 = q2 ? all.filter(a => [a.id, a.title, a.category, a.author, a.subtitle].join(" ").toLowerCase().includes(q2)) : all;
    $("#tbl").innerHTML = articleTable(l2, archived);
  });
}
const renderArticles = () => listView(false);
const renderArchived = () => listView(true);

view.addEventListener("click", async e => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const row = btn.closest("[data-id]");
  const id = row && row.dataset.id;
  const act = btn.dataset.act;
  if (!id && !act.startsWith("c-")) return;
  const a = state.articles.find(x => x.id === id);

  if (act === "copy") {
    const link = siteArticleUrl(a);
    try { await navigator.clipboard.writeText(link); toast("Link copied: " + esc(link)); }
    catch { toast(esc(link)); }
  } else if (act === "archive") {
    if (await confirmBox("Archive this article?", `“${a.title}” will be hidden from the website but kept here. You can restore it any time.`, "Archive", false))
      run(() => setArticleStatus(id, "archived"), "Article archived.");
  } else if (act === "restore") {
    run(() => setArticleStatus(id, "published"), "Article restored and live again.");
  } else if (act === "delete") {
    if (await confirmBox("Delete permanently?", `“${a.title}” (${id}) and all of its comments and ratings will be permanently deleted. This cannot be undone.`, "Delete forever"))
      run(() => deleteArticle(id, a.shortCode), "Article deleted.");
  } else if (act === "c-approve" || act === "c-hide") {
    const [aid, key] = btn.closest("[data-c]").dataset.c.split("|");
    run(() => setCommentStatus(aid, key, act === "c-approve" ? "approved" : "hidden"), act === "c-approve" ? "Comment approved." : "Comment hidden.");
  } else if (act === "c-delete") {
    const [aid, key] = btn.closest("[data-c]").dataset.c.split("|");
    if (await confirmBox("Delete this comment?", "The comment will be permanently removed.", "Delete"))
      run(() => deleteComment(aid, key), "Comment deleted.");
  }
});

/* ------------------------------ Comments ------------------------------ */
const cf = { status: "all", article: "all" };
function renderComments() {
  const arts = [...new Set(state.comments.map(c => c.articleId))].sort();
  let list = state.comments;
  if (cf.status !== "all") list = list.filter(c => c.status === cf.status);
  if (cf.article !== "all") list = list.filter(c => c.articleId === cf.article);
  const badge = s => s === "approved" ? `<span class="badge badge--ok">Approved</span>` : s === "pending" ? `<span class="badge badge--wait">Pending</span>` : `<span class="badge badge--off">Hidden</span>`;
  view.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div class="toolbar">
          <label class="sr-only" for="f-status">Status</label>
          <select id="f-status">${[["all", "All comments"], ["pending", "Pending review"], ["approved", "Approved"], ["hidden", "Hidden"]].map(([v, l]) => `<option value="${v}" ${cf.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
          <label class="sr-only" for="f-art">Article</label>
          <select id="f-art"><option value="all">All articles</option>${arts.map(i => `<option value="${esc(i)}" ${cf.article === i ? "selected" : ""}>${esc(i)} – ${esc(titleOf(i).slice(0, 40))}</option>`).join("")}</select>
        </div>
        <span class="muted small">${list.length} comment${list.length === 1 ? "" : "s"}</span>
      </div>
      ${list.length ? `<div class="clist">${list.map(c => `
        <article class="citem ${c.status === "pending" ? "is-pending" : ""}" data-c="${esc(c.articleId)}|${esc(c.id)}">
          <div class="citem__head"><strong>${esc(c.name || "Visitor")}</strong>${badge(c.status)}</div>
          <div class="citem__meta"><a href="mailto:${esc(c.email)}">${esc(c.email)}</a> · ${esc(when(c.createdAt))} · on <a href="#/edit/${esc(c.articleId)}">${esc(c.articleId)}</a> ${esc(titleOf(c.articleId))}</div>
          <p class="citem__text">${esc(c.text)}</p>
          <div class="actions">
            ${c.status !== "approved" ? `<button class="btn btn--dark btn--sm" data-act="c-approve">Approve</button>` : ""}
            ${c.status !== "hidden" ? `<button class="btn btn--line btn--sm" data-act="c-hide">Hide</button>` : ""}
            <button class="btn btn--danger btn--sm" data-act="c-delete">Delete</button>
          </div>
        </article>`).join("")}</div>`
        : `<div class="empty-state"><strong>No comments here</strong>Visitor comments will show up as soon as they are submitted.</div>`}
    </section>`;
  $("#f-status").addEventListener("change", e => { cf.status = e.target.value; renderComments(); });
  $("#f-art").addEventListener("change", e => { cf.article = e.target.value; renderComments(); });
}

/* ------------------------------ Ratings ------------------------------ */
function renderRatings() {
  const list = [...state.articles].sort(byDate);
  let count = 0, total = 0;
  list.forEach(a => { const s = ratingOf(a.id); count += s.count; total += s.total; });
  view.innerHTML = `
    <section class="stats">
      <div class="stat stat--red"><small>Total stars</small><strong>${total}</strong></div>
      <div class="stat"><small>Ratings received</small><strong>${count}</strong></div>
      <div class="stat"><small>Overall average</small><strong>${count ? (total / count).toFixed(1) : "–"}</strong></div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Ratings by article</h2></div>
      ${list.length ? `<table class="tbl"><thead><tr><th>No.</th><th>Article</th><th>Average</th><th>Ratings</th><th>Total stars</th><th>Breakdown</th></tr></thead><tbody>
        ${list.map(a => {
          const s = ratingOf(a.id), max = Math.max(1, ...s.dist);
          return `<tr><td class="t-id" data-label="No.">${esc(a.id)}</td>
            <td class="t-main"><div class="t-title">${esc(a.title)}</div>${a.status === "archived" ? `<span class="badge badge--off">Archived</span>` : ""}</td>
            <td data-label="Average">${s.count ? `${stars(s.average)} <strong>${s.average.toFixed(1)}</strong>` : `<span class="muted small">–</span>`}</td>
            <td data-label="Ratings">${s.count}</td><td data-label="Total stars"><strong>${s.total}</strong></td>
            <td data-label="Breakdown"><div class="bars">${[5, 4, 3, 2, 1].map(n => `<div class="bar"><span>${n}★</span><span class="track"><span class="fill" style="width:${(s.dist[n - 1] / max) * 100}%"></span></span><span>${s.dist[n - 1]}</span></div>`).join("")}</div></td></tr>`;
        }).join("")}</tbody></table>`
        : `<div class="empty-state"><strong>No articles yet</strong>Ratings appear here once visitors start rating published articles.</div>`}
    </section>`;
}


/* ------------------------------ Short Link Converter ------------------------------ */
const sl = { draft: "", out: null, err: "" };
function normalizeUrl(v) {
  v = String(v || "").trim();
  if (!v) return "";
  if (v.startsWith("/") && !v.startsWith("//")) v = location.origin + v;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(v) && /^[^\s/]+\.[^\s/]{2,}/.test(v)) v = "https://" + v;   // "example.com/page"
  return safeUrl(v);
}
function renderShortLinks() {
  const mine = state.links.filter(l => l.type === "url");
  view.innerHTML = `
    <section class="card ed-card">
      <header class="ed-head"><span class="ed-step" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg></span>
        <div><h2>SHORT LINK CONVERTER</h2><p>Paste an article URL or any web page link. You get a short link that opens the original address when someone visits it. (Published articles already get their own short link automatically.)</p></div></header>
      <form class="sl-form" id="sl-form" novalidate>
        <div class="fld grow"><label for="sl-url">Link to shorten</label>
          <input type="url" id="sl-url" placeholder="https://example.com/your-long-link" value="${esc(sl.draft)}" inputmode="url" autocomplete="off"></div>
        <button class="btn btn--primary" type="submit" id="sl-go" style="color:#fff">Generate Short Link</button>
      </form>
      <p class="err" id="sl-err" ${sl.err ? "" : "hidden"}>${esc(sl.err)}</p>
      <div class="sl-out" id="sl-out" ${sl.out ? "" : "hidden"}>
        <span class="sl-out__label">Your short link</span>
        <div class="sl-row"><input type="text" id="sl-val" readonly value="${esc(sl.out ? siteShortUrl(sl.out.code) : "")}" aria-label="Generated short link">
          <button class="btn btn--dark" type="button" id="sl-copy">Copy Link</button></div>
        <p class="small">Opens: <a href="${esc(sl.out ? sl.out.url : "#")}" target="_blank" rel="noopener">${esc(sl.out ? sl.out.url : "")}</a></p>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Your short links</h2><span class="muted small">${mine.length} link${mine.length === 1 ? "" : "s"}</span></div>
      ${mine.length ? `<table class="tbl"><thead><tr><th>Short link</th><th>Original address</th><th>Created</th><th>Actions</th></tr></thead><tbody>
        ${mine.map(l => `<tr data-code="${esc(l.code)}">
          <td class="t-id" data-label="Short link"><a href="${esc("/s/?" + l.code)}" target="_blank" rel="noopener">/s/?${esc(l.code)}</a></td>
          <td class="t-main"><div class="t-url small">${esc(l.url)}</div></td>
          <td data-label="Created">${esc(when(l.createdAt))}</td>
          <td class="t-actions"><div class="actions"><button class="btn btn--line btn--sm" data-sl="copy">Copy link</button><button class="btn btn--danger btn--sm" data-sl="del">Delete</button></div></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty-state"><strong>No short links yet</strong>Links you generate above are listed here.</div>`}
    </section>`;

  const input = $("#sl-url");
  input.addEventListener("input", () => { sl.draft = input.value; });
  $("#sl-form").addEventListener("submit", async e => {
    e.preventDefault();
    const url = normalizeUrl(input.value);
    if (!url) { sl.err = "Please paste a valid web address (starting with http:// or https://)."; sl.out = null; renderShortLinks(); $("#sl-url").focus(); return; }
    const btn = $("#sl-go"); btn.disabled = true; btn.textContent = "Generating…";
    try {
      const code = await createUrlShortLink(url);
      sl.out = { code, url }; sl.err = ""; sl.draft = "";
      try { await navigator.clipboard.writeText(siteShortUrl(code)); toast("Short link created and copied."); } catch { toast("Short link created."); }
    } catch (err) { sl.err = "Couldn't create the short link: " + (err && err.message ? err.message : "please try again"); }
    if (route().name === "shortlinks") renderShortLinks();
  });
  const copyBtn = $("#sl-copy");
  copyBtn.addEventListener("click", async () => {
    const v = $("#sl-val"); v.select();
    try { await navigator.clipboard.writeText(v.value); } catch { document.execCommand("copy"); }
    copyBtn.textContent = "Copied ✓"; setTimeout(() => { copyBtn.textContent = "Copy Link"; }, 1800);
  });
}
view.addEventListener("click", async e => {
  const b = e.target.closest("[data-sl]"); if (!b) return;
  const code = b.closest("[data-code]").dataset.code;
  if (b.dataset.sl === "copy") {
    try { await navigator.clipboard.writeText(siteShortUrl(code)); toast("Link copied: " + esc(siteShortUrl(code))); } catch { toast(esc(siteShortUrl(code))); }
  } else if (await confirmBox("Delete this short link?", "Anyone who has this link will no longer be redirected.", "Delete")) {
    run(() => deleteShortLink(code), "Short link deleted.");
  }
});

/* ------------------------------ Editor ------------------------------ */
const CATEGORIES = ["Announcement", "Community Activity", "Event", "Training", "Update", "Safety Tips"];
try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch { /* ignore */ }

function renderEditor(id, fresh) {
  const existing = id ? state.articles.find(a => a.id === id) : null;
  if (id && !existing) {
    view.innerHTML = `<div class="card empty-state"><strong>Article not found</strong>It may have been deleted.<br><br><a class="btn btn--dark btn--sm" href="#/articles">Back to articles</a></div>`;
    return;
  }
  if (editorActive && !fresh) return;
  editorActive = true;
  window.scrollTo({ top: 0 });

  const a = existing || { category: "", title: "", subtitle: "", author: user.name, publishDate: manilaToday(), content: "", images: [] };
  const rows = a.images.length ? a.images : [{ url: "", caption: "" }];

  const publicPath = existing ? articleUrl(existing) : "/a/?XXX000";
  view.innerHTML = `
    <form class="editor" id="ed" novalidate>
      <div class="idnote">
        ${existing ? `<span>Article No. <code>${esc(existing.id)}</code></span>` : `<span>Article number is assigned automatically</span>`}
        <span class="idnote__link">${existing ? "Short link" : "Short link (random code created when you publish)"}: <code id="link-prev">${esc(publicPath)}</code></span>
        ${existing && existing.status === "archived" ? `<span class="badge badge--off">Archived</span>` : ""}
      </div>

      <section class="card ed-card">
        <header class="ed-head"><span class="ed-step" aria-hidden="true">1</span><div><h2>Article details</h2><p>Category, title and author shown at the top of the published article.</p></div></header>
        <div class="fgrid">
          <div class="fld"><label for="f-cat">Category / section</label>
            <input type="text" id="f-cat" list="cats" maxlength="60" value="${esc(a.category)}" placeholder="e.g. Community Activity" autocomplete="off"><datalist id="cats">${CATEGORIES.map(c => `<option value="${c}">`).join("")}</datalist></div>
          <div class="fld"><label for="f-date">Publication date *</label>
            <input type="date" id="f-date" value="${esc(a.publishDate)}" required>
            ${existing ? `<p class="help">Changing the date does not change the article number or link.</p>` : ""}</div>
          <div class="fld full"><label for="f-title">Title *</label>
            <input type="text" id="f-title" maxlength="200" value="${esc(a.title)}" placeholder="Write a clear, short headline" required><p class="err" id="e-title" hidden></p></div>
          <div class="fld full"><label for="f-sub">Subtitle / short description</label>
            <input type="text" id="f-sub" maxlength="400" value="${esc(a.subtitle)}" placeholder="Optional — one sentence that summarises the article"></div>
          <div class="fld"><label for="f-author">Author name *</label>
            <input type="text" id="f-author" maxlength="80" value="${esc(a.author)}" required><p class="err" id="e-author" hidden></p></div>
        </div>
      </section>

      <section class="card ed-card">
        <header class="ed-head"><span class="ed-step" aria-hidden="true">2</span><div><h2>Article content *</h2><p>Just write — press Enter for a new paragraph. To format text, <b>double-click</b> a word (or <b>long-press</b> on a phone) or select a sentence, and a small toolbar appears.</p></div></header>
        <div class="rte" id="rte">
          <div class="rte__area" id="rte-area" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Article content" data-placeholder="Start writing your article here…"></div>
          <div class="fmt" id="fmt" role="toolbar" aria-label="Text formatting" hidden>
            <div class="fmt__tools">
              <button type="button" data-cmd="bold" title="Bold" aria-label="Bold"><b>B</b></button>
              <button type="button" data-cmd="italic" title="Italic" aria-label="Italic"><i>I</i></button>
              <button type="button" data-cmd="h2" title="Make heading / back to paragraph" aria-label="Heading">Heading</button>
              <button type="button" data-cmd="ul" title="Bulleted list" aria-label="Bulleted list">• List</button>
              <button type="button" data-cmd="link" title="Add link" aria-label="Add link">Link</button>
              <button type="button" data-cmd="clear" title="Clear formatting" aria-label="Clear formatting">Clear</button>
            </div>
            <div class="fmt__link" id="fmt-link" hidden>
              <input type="url" id="fmt-url" placeholder="https://…" aria-label="Link address" inputmode="url" autocomplete="off">
              <button type="button" class="ok" data-apply>Apply</button><button type="button" data-cancel>Cancel</button>
            </div>
          </div>
        </div>
        <p class="rte__foot"><span id="wc">0 words</span></p>
        <p class="err" id="e-content" hidden></p>
      </section>

      <section class="card ed-card">
        <header class="ed-head"><span class="ed-step" aria-hidden="true">3</span><div><h2>Photo gallery</h2><p>Paste the web address (URL) of each photo — direct image links ending in .jpg, .png or .webp. They appear as a slideshow at the top of the published article, in the order shown.</p></div></header>
        <div id="imgs"></div>
        <button type="button" class="add-img" id="add-img"><b aria-hidden="true">+</b> Add another photo</button>
      </section>

      <div class="form-actions">
        <a class="btn btn--line" href="${existing && existing.status === "archived" ? "#/archived" : "#/articles"}">Cancel</a>
        <button class="btn btn--primary" type="submit" id="save" style="color:#fff">${existing ? "Save Changes" : "Publish Article"}</button>
      </div>
    </form>`;

  /* --- paragraph editor with a small pop-up formatting bar (shown on double-click / long-press / selection) --- */
  const area = $("#rte-area"), rte = $("#rte"), fmt = $("#fmt"), tools = $(".fmt__tools", fmt), linkForm = $("#fmt-link"), urlIn = $("#fmt-url");
  area.innerHTML = sanitizeHtml(a.content);
  const exec = (c, v) => document.execCommand(c, false, v);
  const countWords = () => { const n = (area.innerText || "").trim().split(/\s+/).filter(Boolean).length; $("#wc").textContent = `${n} word${n === 1 ? "" : "s"}`; };
  countWords();
  area.addEventListener("input", () => {
    // first text typed into an empty editor: put it inside a real paragraph straight away
    if (area.firstChild && area.firstChild.nodeType === 3) exec("formatBlock", "p");
    countWords();
  });

  const coarse = matchMedia("(pointer: coarse)").matches;
  let saved = null, linkMode = false, selTimer = 0;
  const selInArea = () => { const s = getSelection(); return s && s.rangeCount && !s.isCollapsed && area.contains(s.anchorNode) && area.contains(s.focusNode) ? s : null; };
  const blockOf = () => { let n = getSelection().anchorNode; while (n && n !== area) { if (n.nodeType === 1 && /^(P|H2|H3|BLOCKQUOTE|LI|DIV)$/.test(n.tagName)) return n; n = n.parentNode; } return null; };
  const hideBar = () => { fmt.hidden = true; linkMode = false; linkForm.hidden = true; tools.hidden = false; };
  const syncState = () => {
    $$("[data-cmd]", fmt).forEach(b => {
      const c = b.dataset.cmd; let on = false;
      try { on = c === "bold" || c === "italic" ? document.queryCommandState(c) : c === "ul" ? document.queryCommandState("insertUnorderedList") : c === "h2" ? (blockOf() || {}).tagName === "H2" : false; } catch { /* ignore */ }
      b.classList.toggle("is-on", !!on);
    });
  };
  function placeBar() {
    const s = selInArea();
    if (!s) { if (!linkMode) hideBar(); return; }
    const r = s.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return;
    fmt.hidden = false;
    const w = fmt.offsetWidth, h = fmt.offsetHeight, pad = 8, top0 = 70;
    let left = Math.min(Math.max(pad, r.left + r.width / 2 - w / 2), innerWidth - w - pad);
    let top = coarse ? r.bottom + 14 : r.top - h - 10;           // phones: below the text, clear of the native menu
    if (top < top0) top = r.bottom + 10;
    if (top + h > innerHeight - pad) top = Math.max(top0, r.top - h - 10);
    fmt.style.left = left + "px"; fmt.style.top = top + "px";
    if (!linkMode) syncState();
  }
  const schedule = (ms = 60) => { clearTimeout(selTimer); selTimer = setTimeout(placeBar, ms); };
  ["mouseup", "keyup", "touchend", "dblclick"].forEach(ev => area.addEventListener(ev, () => schedule(ev === "touchend" ? 350 : 30)));
  document.addEventListener("selectionchange", () => { if (editorActive && !linkMode) schedule(coarse ? 250 : 120); });
  addEventListener("scroll", () => { if (!fmt.hidden && !linkMode) placeBar(); }, { passive: true });
  area.addEventListener("blur", () => setTimeout(() => { if (!fmt.contains(document.activeElement) && !linkMode) hideBar(); }, 150));
  ["mousedown", "pointerdown"].forEach(ev => tools.addEventListener(ev, e => { if (e.target.closest("button")) e.preventDefault(); }));   // keep the text selected

  // A triple-click selects "to the start of the next paragraph"; pull the end back so only the chosen text is formatted.
  const trimSel = () => {
    const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
    const r = s.getRangeAt(0);
    if (r.endOffset !== 0 || r.endContainer === r.startContainer) return;
    const w = document.createTreeWalker(area, NodeFilter.SHOW_TEXT); let last = null, n;
    while ((n = w.nextNode())) if (r.comparePoint(n, 0) === 0 && n.nodeValue.trim()) last = n;
    if (last) { const nr = r.cloneRange(); nr.setEnd(last, last.nodeValue.length); s.removeAllRanges(); s.addRange(nr); }
  };
  const commands = {
    bold: () => exec("bold"), italic: () => exec("italic"), ul: () => exec("insertUnorderedList"),
    h2: () => exec("formatBlock", (blockOf() || {}).tagName === "H2" ? "p" : "h2"),
    clear: () => { exec("removeFormat"); exec("unlink"); exec("formatBlock", "p"); const b = blockOf(); if (b) b.removeAttribute("class"); },
    link: () => {
      const s = selInArea(); if (!s) return;
      saved = s.getRangeAt(0).cloneRange();
      linkMode = true; tools.hidden = true; linkForm.hidden = false; urlIn.value = "https://"; placeBar();
      setTimeout(() => { urlIn.focus(); urlIn.select(); }, 0);
    }
  };
  tools.addEventListener("click", e => {
    const btn = e.target.closest("button[data-cmd]"); if (!btn) return;
    area.focus(); trimSel(); commands[btn.dataset.cmd](); countWords();
    if (btn.dataset.cmd !== "link") schedule(0);
  });
  const endLink = () => { linkMode = false; linkForm.hidden = true; tools.hidden = false; };
  const applyLink = () => {
    const ok = safeUrl(urlIn.value.trim(), { allowMail: true, allowRelative: true });
    if (!ok) { toast("That link isn't valid. Use an address starting with https://", true); urlIn.focus(); return; }
    area.focus();
    if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
    exec("createLink", ok); endLink(); schedule(0);
  };
  linkForm.querySelector("[data-apply]").addEventListener("click", applyLink);
  linkForm.querySelector("[data-cancel]").addEventListener("click", () => {
    endLink(); area.focus();
    if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); }
    schedule(0);
  });
  urlIn.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); applyLink(); }
    if (e.key === "Escape") { e.preventDefault(); linkForm.querySelector("[data-cancel]").click(); }
  });
  area.addEventListener("keydown", e => { if (e.key === "Escape") hideBar(); });

  area.addEventListener("paste", e => {          // paste cleaned content only (Word / web pages bring a lot of junk)
    e.preventDefault();
    const html = e.clipboardData.getData("text/html"), text = e.clipboardData.getData("text/plain");
    if (html) exec("insertHTML", sanitizeHtml(html));
    else exec("insertHTML", esc(text).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join(""));
    countWords();
  });
  // Text typed straight into an empty editor can sit outside any paragraph; wrap it so it is styled like the rest.
  const getContent = () => {
    const box = document.createElement("div");
    box.innerHTML = sanitizeHtml(area.innerHTML);
    let run = null;
    for (const n of Array.from(box.childNodes)) {
      const block = n.nodeType === 1 && /^(P|H2|H3|H4|UL|OL|BLOCKQUOTE|FIGURE|DIV|HR)$/.test(n.tagName);
      if (block) { run = null; continue; }
      if (n.nodeType === 3 && !n.nodeValue.trim() && !run) { n.remove(); continue; }
      if (!run) { run = document.createElement("p"); box.insertBefore(run, n); }
      run.appendChild(n);
    }
    Array.from(box.querySelectorAll("p")).forEach(p => { if (!p.textContent.trim() && !p.querySelector("img")) p.remove(); });
    return box.innerHTML;
  };

  /* --- image URL rows --- */
  const wrap = $("#imgs");
  const rowHtml = (img, i) => `
    <div class="imgrow" data-row>
      <span class="n">${i + 1}</span>
      <div class="u"><label class="sr-only" for="iu-${i}">Image URL ${i + 1}</label><input type="url" id="iu-${i}" class="iu" placeholder="Image URL ${i + 1} — https://…" value="${esc(img.url || "")}" inputmode="url"></div>
      <div class="c"><label class="sr-only" for="ic-${i}">Caption ${i + 1}</label><input type="text" id="ic-${i}" class="ic" placeholder="Caption (optional)" maxlength="300" value="${esc(img.caption || "")}"></div>
      <div class="thumb" data-thumb>No preview</div>
      <div class="ctl"><button type="button" class="iconbtn" data-mv="-1" aria-label="Move image ${i + 1} up" title="Move up">↑</button>
        <button type="button" class="iconbtn" data-mv="1" aria-label="Move image ${i + 1} down" title="Move down">↓</button>
        <button type="button" class="iconbtn rm" data-rm aria-label="Remove image ${i + 1}" title="Remove">×</button></div>
    </div>`;
  const readRows = () => $$("[data-row]", wrap).map(r => ({ url: $(".iu", r).value.trim(), caption: $(".ic", r).value.trim() }));
  const paintRows = list => {
    wrap.innerHTML = list.map(rowHtml).join("");
    $$("[data-row]", wrap).forEach(updateThumb);
  };
  function updateThumb(row) {
    const url = $(".iu", row).value.trim(), t = $("[data-thumb]", row);
    t.classList.remove("bad"); t.style.backgroundImage = ""; t.textContent = "No preview";
    if (!safeUrl(url)) { if (url) { t.classList.add("bad"); t.textContent = "Invalid URL"; } return; }
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.onload = () => { t.textContent = ""; t.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`; };
    probe.onerror = () => { t.classList.add("bad"); t.textContent = "Can't load"; };
    probe.src = url;
  }
  paintRows(rows);
  let tmr;
  wrap.addEventListener("input", e => { if (e.target.classList.contains("iu")) { clearTimeout(tmr); const row = e.target.closest("[data-row]"); e.target.classList.remove("is-bad"); tmr = setTimeout(() => updateThumb(row), 400); } });
  wrap.addEventListener("click", e => {
    const row = e.target.closest("[data-row]");
    if (!row) return;
    const list = readRows(), i = $$("[data-row]", wrap).indexOf(row);
    if (e.target.closest("[data-rm]")) { list.splice(i, 1); paintRows(list.length ? list : [{ url: "", caption: "" }]); }
    const mv = e.target.closest("[data-mv]");
    if (mv) { const j = i + Number(mv.dataset.mv); if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; paintRows(list); }
  });
  $("#add-img").addEventListener("click", () => {
    paintRows([...readRows(), { url: "", caption: "" }]);
    const inputs = $$(".iu", wrap); inputs[inputs.length - 1].focus();
  });

  /* --- submit --- */
  const form = $("#ed");
  const fail = (id, text, el) => { const p = $("#" + id); p.textContent = text; p.hidden = false; if (el) el.classList.add("is-bad"); };
  form.addEventListener("submit", async e => {
    e.preventDefault();
    $$(".err", form).forEach(p => { p.hidden = true; });
    $$(".is-bad", form).forEach(x => x.classList.remove("is-bad"));
    const data = {
      category: $("#f-cat").value.trim(), publishDate: $("#f-date").value, title: $("#f-title").value.trim(),
      subtitle: $("#f-sub").value.trim(), author: $("#f-author").value.trim(), content: getContent(),
      authorAvatar: existing ? existing.authorAvatar || user.avatar : user.avatar,
      images: readRows().filter(r => r.url)
    };
    let bad = null;
    if (!data.title) { fail("e-title", "Please enter a title.", $("#f-title")); bad = bad || $("#f-title"); }
    if (!data.author) { fail("e-author", "Please enter the author's name.", $("#f-author")); bad = bad || $("#f-author"); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.publishDate)) { toast("Please choose a publication date.", true); bad = bad || $("#f-date"); }
    const textLen = data.content.replace(/<[^>]*>/g, "").trim().length;
    if (!textLen && !/<img/.test(data.content)) { fail("e-content", "Please write the article content.", rte); bad = bad || area; }
    $$("[data-row]", wrap).forEach(r => { const u = $(".iu", r); if (u.value.trim() && !safeUrl(u.value)) { u.classList.add("is-bad"); toast("Image URLs must start with http:// or https://", true); bad = bad || u; } });
    if (bad) { bad.focus(); bad.scrollIntoView({ block: "center", behavior: "smooth" }); return; }

    const btn = $("#save"); btn.disabled = true; btn.textContent = "Saving…";
    let ok = false, newId = id;
    try {
      if (existing) { await updateArticle(existing.id, { ...data, updatedBy: user.email }); }
      else { newId = await createArticle({ ...data, createdBy: user.email }); }
      ok = true;
    } catch (err) { toast("Couldn't save: " + esc(err && err.message ? err.message : "please try again"), true); }
    btn.disabled = false; btn.textContent = existing ? "Save Changes" : "Publish Article";
    if (!ok) return;
    let saved = existing;
    if (!saved) { const { getArticle } = await import("/assets/js/db.js"); saved = await getArticle(newId).catch(() => null); }
    const liveUrl = esc(articleUrl(saved || newId));
    if (!existing && saved) { try { await navigator.clipboard.writeText(siteArticleUrl(saved)); } catch { /* clipboard blocked */ } }
    toast(existing ? `Changes saved. <a href="${liveUrl}" target="_blank" rel="noopener">View article</a>`
      : `Published! Short link <strong>${esc(saved && saved.shortCode ? siteArticleUrl(saved) : newId)}</strong> (copied). <a href="${liveUrl}" target="_blank" rel="noopener">View article</a>`);
    editorActive = false;
    location.hash = "#/articles";
  });
}

render(true);
