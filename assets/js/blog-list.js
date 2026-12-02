import { watchArticles, formatDate, articleUrl } from "./db.js";
import { escapeHtml, safeUrl } from "./sanitize.js";

const grid = document.getElementById("post-grid");
const empty = document.getElementById("post-empty");

watchArticles(list => {
  const posts = list
    .filter(a => a.status === "published")
    .sort((a, b) => (b.publishDate || "").localeCompare(a.publishDate || "") || b.id.localeCompare(a.id));
  empty.hidden = posts.length > 0;
  empty.textContent = "No articles have been published yet. Please check back soon.";
  grid.innerHTML = posts.map(a => {
    const img = a.images[0] && safeUrl(a.images[0].url);
    const blurb = a.subtitle || (a.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    return `
      <a class="post" href="${articleUrl(escapeHtml(a.id))}">
        <div class="post__img ${img ? "" : "is-empty"}" ${img ? `style="background-image:url('${escapeHtml(encodeURI(img).replace(/'/g, "%27"))}')"` : ""}>
          ${img ? "" : '<img src="/assets/img/logo-192.png" alt="">'}
          ${a.category ? `<span class="post__tag">${escapeHtml(a.category)}</span>` : ""}
        </div>
        <div class="post__body">
          <span class="post__meta">${escapeHtml(formatDate(a.publishDate))} · No. ${escapeHtml(a.id)}</span>
          <h2 class="post__title">${escapeHtml(a.title)}</h2>
          <p class="post__sub">${escapeHtml(blurb)}</p>
          <span class="post__more">Read article →</span>
        </div>
      </a>`;
  }).join("");
}, () => {
  empty.hidden = false;
  empty.textContent = "We couldn't load the articles right now. Please try again in a moment.";
});
