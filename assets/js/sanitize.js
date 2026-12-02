// Minimal allow-list HTML sanitiser for article content.
// Article HTML lives in a database that browsers can write to, so it is cleaned before
// it is ever inserted into a page (and again when pasted into the editor).
const ALLOWED = new Set([
  "P", "BR", "STRONG", "B", "EM", "I", "U", "S", "H2", "H3", "H4", "UL", "OL", "LI",
  "BLOCKQUOTE", "CITE", "A", "IMG", "FIGURE", "FIGCAPTION", "HR", "DIV", "SPAN"
]);
const DROP_WITH_CONTENT = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "FORM", "LINK", "META"]);
const CLASSES = new Set(["lead", "callout"]);

export function safeUrl(value, { allowMail = false, allowRelative = false } = {}) {
  const v = String(value || "").trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (allowMail && /^mailto:[^\s]+$/i.test(v)) return v;
  if (allowRelative && /^(\/(?!\/)|#)[^\s]*$/.test(v)) return v;
  return "";
}

function clean(node, out) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) { out.appendChild(document.createTextNode(child.nodeValue)); continue; }
    if (child.nodeType !== 1) continue;
    const tag = child.tagName.toUpperCase();
    if (DROP_WITH_CONTENT.has(tag)) continue;
    if (!ALLOWED.has(tag)) { clean(child, out); continue; }   // unwrap unknown tags, keep text
    const el = document.createElement(tag.toLowerCase());
    if (tag === "A") {
      const href = safeUrl(child.getAttribute("href"), { allowMail: true, allowRelative: true });
      if (!href) { clean(child, out); continue; }
      el.setAttribute("href", href);
      if (/^https?:/i.test(href)) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
    } else if (tag === "IMG") {
      const src = safeUrl(child.getAttribute("src"));
      if (!src) continue;
      el.setAttribute("src", src);
      el.setAttribute("alt", (child.getAttribute("alt") || "").slice(0, 300));
      el.setAttribute("loading", "lazy");
      el.setAttribute("referrerpolicy", "no-referrer");
    }
    const cls = (child.getAttribute("class") || "").split(/\s+/).filter(c => CLASSES.has(c));
    if (cls.length && (tag === "P" || tag === "DIV")) el.className = cls.join(" ");
    clean(child, el);
    out.appendChild(el);
  }
}

export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  const box = document.createElement("div");
  clean(doc.body, box);
  return box.innerHTML;
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
