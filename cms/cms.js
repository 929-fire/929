import { currentUser, logout } from "/login/auth.js";
import {
  watchArticles, watchAllComments, watchAllRatings, createArticle, updateArticle, setArticleStatus,
  deleteArticle, setCommentStatus, deleteComment, summarize, manilaToday, formatDate, articleUrl, siteArticleUrl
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
const state = { articles: [], comments: [], ratings: {}, loaded: { a: false, c: false, r: false } };
let editorActive = false;

const connBanner = $("#conn");
const onErr = e => {
  connBanner.hidden = false;
  connBanner.textContent = "Can't read from the database (" + (e && e.code ? e.code : "connection problem") + "). Check your Firebase rules and database URL in assets/js/firebase-init.js.";
};

watchArticles(list => { state.articles = list; state.loaded.a = true; connBanner.hidden = true; refresh(); }, onErr);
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
  const nav = { overview: "overview", articles: "articles", archived: "archived", comments: "comments", ratings: "ratings", new: "articles", edit: "articles" }[name] || "overview";
  $$("#cms-nav a").forEach(a => { const on = a.dataset.route === nav; a.classList.toggle("is-active", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  const titles = { overview: "Overview", articles: "Articles", archived: "Archived Articles", comments: "Comments", ratings: "Star Ratings", new: "New Article", edit: "Edit Article" };
  $("#page-title").textContent = titles[name] || "Overview";
  document.title = `${titles[name] || "Overview"} | 929 Content Portal`;

  if (!ready()) { view.innerHTML = loading; return; }
  if (name === "new" || name === "edit") return renderEditor(name === "edit" ? arg : null, fresh);
  ({ articles: renderArticles, archived: renderArchived, comments: renderComments, ratings: renderRatings }[name] || renderOverview)();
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
        <td class="t-main"><div class="t-title">${archived ? esc(a.title) : `<a href="${articleUrl(esc(a.id))}" target="_blank" rel="noopener">${esc(a.title)}</a>`}</div>
          <div class="small muted">${esc(a.category || "No category")} · ${esc(a.author || "")}</div></td>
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
    try { await navigator.clipboard.writeText(siteArticleUrl(id)); toast("Link copied: " + esc(siteArticleUrl(id))); }
    catch { toast(esc(siteArticleUrl(id))); }
  } else if (act === "archive") {
    if (await confirmBox("Archive this article?", `“${a.title}” will be hidden from the website but kept here. You can restore it any time.`, "Archive", false))
      run(() => setArticleStatus(id, "archived"), "Article archived.");
  } else if (act === "restore") {
    run(() => setArticleStatus(id, "published"), "Article restored and live again.");
  } else if (act === "delete") {
    if (await confirmBox("Delete permanently?", `“${a.title}” (${id}) and all of its comments and ratings will be permanently deleted. This cannot be undone.`, "Delete forever"))
      run(() => deleteArticle(id), "Article deleted.");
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

  view.innerHTML = `
    <form class="editor" id="ed" novalidate>
      ${existing ? `<div class="idnote"><span>Article No. <code>${esc(existing.id)}</code></span><span>Public link: <code>/blog/article-2026/${esc(existing.id)}</code></span>${existing.status === "archived" ? `<span class="badge badge--off">Archived</span>` : ""}</div>`
        : `<div class="idnote"><span>The article number is assigned automatically from the publication date, e.g. <code>${esc(manilaToday().slice(5))}-001</code>.</span></div>`}
      <section class="card">
        <h2>Article details</h2>
        <div class="fgrid">
          <div class="fld"><label for="f-cat">Category / section</label>
            <input type="text" id="f-cat" list="cats" maxlength="60" value="${esc(a.category)}" placeholder="e.g. Community Activity"><datalist id="cats">${CATEGORIES.map(c => `<option value="${c}">`).join("")}</datalist></div>
          <div class="fld"><label for="f-date">Publication date *</label>
            <input type="date" id="f-date" value="${esc(a.publishDate)}" required>
            ${existing ? `<p class="help">Changing the date does not change the article number or link.</p>` : ""}</div>
          <div class="fld full"><label for="f-title">Title *</label>
            <input type="text" id="f-title" maxlength="200" value="${esc(a.title)}" required><p class="err" id="e-title" hidden></p></div>
          <div class="fld full"><label for="f-sub">Subtitle / short description</label>
            <input type="text" id="f-sub" maxlength="400" value="${esc(a.subtitle)}" placeholder="Optional"></div>
          <div class="fld"><label for="f-author">Author name *</label>
            <input type="text" id="f-author" maxlength="80" value="${esc(a.author)}" required><p class="err" id="e-author" hidden></p></div>
        </div>
      </section>

      <section class="card">
        <h2>Article content *</h2>
        <div class="rte" id="rte">
          <div class="rte__bar" role="toolbar" aria-label="Formatting">
            <button type="button" data-cmd="p" title="Normal paragraph">P</button>
            <button type="button" data-cmd="lead" title="Large opening paragraph">Lead</button>
            <button type="button" data-cmd="h2" title="Heading">H2</button>
            <button type="button" data-cmd="h3" title="Sub-heading">H3</button>
            <span class="sep"></span>
            <button type="button" data-cmd="bold" title="Bold"><b>B</b></button>
            <button type="button" data-cmd="italic" title="Italic"><i>I</i></button>
            <button type="button" data-cmd="underline" title="Underline"><u>U</u></button>
            <span class="sep"></span>
            <button type="button" data-cmd="ul" title="Bulleted list">• List</button>
            <button type="button" data-cmd="ol" title="Numbered list">1. List</button>
            <button type="button" data-cmd="quote" title="Quote">❝</button>
            <button type="button" data-cmd="callout" title="Highlighted box">Box</button>
            <span class="sep"></span>
            <button type="button" data-cmd="link" title="Add link">Link</button>
            <button type="button" data-cmd="image" title="Insert an image by URL">Image</button>
            <button type="button" data-cmd="clear" title="Clear formatting">Clear</button>
            <span class="sep"></span>
            <button type="button" data-cmd="src" title="Edit HTML">&lt;/&gt;</button>
          </div>
          <div class="rte__area" id="rte-area" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Article content" data-placeholder="Write your article here. Long articles are fully supported."></div>
          <textarea class="rte__src" id="rte-src" spellcheck="false" aria-label="Article HTML"></textarea>
        </div>
        <p class="err" id="e-content" hidden></p>
      </section>

      <section class="card">
        <h2>Photo gallery</h2>
        <p class="muted small" style="margin-top:-8px">Paste the web address (URL) of each photo. They appear as a slideshow in the published article, in the order shown. Use direct image links (ending in .jpg, .png, .webp…).</p>
        <div id="imgs"></div>
        <button type="button" class="add-img" id="add-img"><b aria-hidden="true">+</b> Add another image URL</button>
      </section>

      <div class="form-actions">
        <a class="btn btn--line" href="${existing && existing.status === "archived" ? "#/archived" : "#/articles"}">Cancel</a>
        <button class="btn btn--primary" type="submit" id="save" style="color:#fff">${existing ? "Save Changes" : "Publish Article"}</button>
      </div>
    </form>`;

  /* --- rich text editor --- */
  const area = $("#rte-area"), src = $("#rte-src"), rte = $("#rte");
  area.innerHTML = sanitizeHtml(a.content);
  let saved = null;
  const keepRange = () => { const s = getSelection(); if (s.rangeCount && area.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
  const restoreRange = () => { area.focus(); if (saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(saved); } };
  ["keyup", "mouseup", "input"].forEach(ev => area.addEventListener(ev, keepRange));
  const blockOf = () => { let n = getSelection().anchorNode; while (n && n !== area) { if (n.nodeType === 1 && /^(P|H2|H3|BLOCKQUOTE|LI|DIV)$/.test(n.tagName)) return n; n = n.parentNode; } return null; };
  const exec = (c, v) => document.execCommand(c, false, v);

  const commands = {
    p: () => exec("formatBlock", "p"), h2: () => exec("formatBlock", "h2"), h3: () => exec("formatBlock", "h3"),
    lead: () => { exec("formatBlock", "p"); const b = blockOf(); if (b && b.tagName === "P") b.classList.toggle("lead"); },
    bold: () => exec("bold"), italic: () => exec("italic"), underline: () => exec("underline"),
    ul: () => exec("insertUnorderedList"), ol: () => exec("insertOrderedList"),
    quote: () => exec("formatBlock", "blockquote"),
    callout: () => exec("insertHTML", `<div class="callout"><h3>Heading</h3><p>Write your highlighted message here.</p></div><p><br></p>`),
    link: () => {
      const url = prompt("Link address (https://…)", "https://");
      const ok = safeUrl(url, { allowMail: true, allowRelative: true });
      if (url && ok) exec("createLink", ok); else if (url) toast("That link isn't valid. Use an address starting with https://", true);
    },
    image: () => {
      const url = prompt("Image address (https://…)", "https://");
      const ok = safeUrl(url);
      if (url && ok) exec("insertHTML", `<figure><img src="${esc(ok)}" alt=""><figcaption>Caption</figcaption></figure><p><br></p>`);
      else if (url) toast("That image address isn't valid.", true);
    },
    clear: () => { exec("removeFormat"); exec("formatBlock", "p"); const b = blockOf(); if (b) b.removeAttribute("class"); }
  };
  $(".rte__bar").addEventListener("mousedown", e => { if (e.target.closest("button")) e.preventDefault(); });   // keep selection
  $(".rte__bar").addEventListener("click", e => {
    const btn = e.target.closest("button[data-cmd]");
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (cmd === "src") {
      const on = !rte.classList.contains("is-src");
      if (on) src.value = sanitizeHtml(area.innerHTML); else area.innerHTML = sanitizeHtml(src.value);
      rte.classList.toggle("is-src", on); btn.classList.toggle("is-on", on);
      $$(".rte__bar button").forEach(b => { if (b !== btn) b.disabled = on; });
      return;
    }
    restoreRange(); commands[cmd](); keepRange();
  });
  area.addEventListener("paste", e => {          // paste cleaned content only (Word / web pages bring a lot of junk)
    e.preventDefault();
    const html = e.clipboardData.getData("text/html"), text = e.clipboardData.getData("text/plain");
    if (html) exec("insertHTML", sanitizeHtml(html));
    else exec("insertHTML", esc(text).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join(""));
  });
  const getContent = () => sanitizeHtml(rte.classList.contains("is-src") ? src.value : area.innerHTML);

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
    toast(existing ? `Changes saved. <a href="${articleUrl(esc(newId))}" target="_blank" rel="noopener">View article</a>`
      : `Published as <strong>${esc(newId)}</strong>. <a href="${articleUrl(esc(newId))}" target="_blank" rel="noopener">View article</a>`);
    editorActive = false;
    location.hash = "#/articles";
  });
}

render(true);
