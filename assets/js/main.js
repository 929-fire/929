/* 929 Fire Rescue Volunteer and Radio Communication Incorporated
   Shared behaviour: responsive navigation, PH clock, modals, consent,
   reveal-on-scroll and accessible interaction handling.
   Lightweight, defensive and progressively enhanced. */
(function () {
  "use strict";

  var doc = document;
  var win = window;
  var $ = function (selector, root) {
    return (root || doc).querySelector(selector);
  };
  var $$ = function (selector, root) {
    return Array.prototype.slice.call((root || doc).querySelectorAll(selector));
  };

  function safeFocus(element) {
    if (!element || typeof element.focus !== "function") return;
    try { element.focus({ preventScroll: true }); }
    catch (error) { element.focus(); }
  }

  /* ---------- Mobile navigation ---------- */
  var navToggle = $(".nav-toggle");
  var nav = $("#site-nav");

  function setNav(open) {
    if (!navToggle || !nav) return;
    nav.classList.toggle("is-open", !!open);
    navToggle.setAttribute("aria-expanded", String(!!open));
    navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  if (navToggle && nav) {
    navToggle.addEventListener("click", function () {
      setNav(navToggle.getAttribute("aria-expanded") !== "true");
    });

    nav.addEventListener("click", function (event) {
      var link = event.target.closest("a");
      if (link) setNav(false);
    });

    doc.addEventListener("click", function (event) {
      if (navToggle.getAttribute("aria-expanded") !== "true") return;
      if (!nav.contains(event.target) && !navToggle.contains(event.target)) {
        setNav(false);
      }
    });

    doc.addEventListener("keydown", function (event) {
      if (event.key === "Escape") setNav(false);
    });

    var resizeFrame = 0;
    win.addEventListener("resize", function () {
      if (resizeFrame) win.cancelAnimationFrame(resizeFrame);
      resizeFrame = win.requestAnimationFrame(function () {
        if (win.innerWidth > 960) setNav(false);
      });
    }, { passive: true });
  }

  /* ---------- Highlight current section in the menu ---------- */
  var sectionLinks = $$('.nav a[href^="#"]');
  if (sectionLinks.length && "IntersectionObserver" in win) {
    var sectionMap = Object.create(null);
    sectionLinks.forEach(function (link) {
      var id = link.getAttribute("href").slice(1);
      if (id) sectionMap[id] = link;
    });

    var sectionObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        sectionLinks.forEach(function (link) { link.classList.remove("is-active"); });
        var activeLink = sectionMap[entry.target.id];
        if (activeLink) activeLink.classList.add("is-active");
      });
    }, { rootMargin: "-42% 0px -48% 0px", threshold: 0 });

    Object.keys(sectionMap).forEach(function (id) {
      var section = doc.getElementById(id);
      if (section) sectionObserver.observe(section);
    });
  }

  /* ---------- Philippine date and time ---------- */
  var dateElement = $("#ph-date");
  var timeElement = $("#ph-time");
  if (dateElement && timeElement && win.Intl && Intl.DateTimeFormat) {
    try {
      var dateFormatter = new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });
      var timeFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
      });

      var clockTimer = null;
      function updateClock() {
        var now = new Date();
        dateElement.textContent = dateFormatter.format(now);
        timeElement.textContent = timeFormatter.format(now);
      }
      function startClock() {
        if (clockTimer !== null) return;
        updateClock();
        clockTimer = win.setInterval(updateClock, 1000);
      }
      function stopClock() {
        if (clockTimer === null) return;
        win.clearInterval(clockTimer);
        clockTimer = null;
      }
      doc.addEventListener("visibilitychange", function () {
        if (doc.hidden) stopClock();
        else startClock();
      });
      startClock();
    } catch (error) {
      /* Leave the static clock fallback visible if Intl/timezone is unavailable. */
    }
  }

  /* ---------- Accessible modals ---------- */
  var lastFocusedElement = null;
  var activeModal = null;
  var focusableSelector =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function openModal(id) {
    var modal = doc.getElementById(id);
    if (!modal) return false;

    if (activeModal && activeModal !== modal) closeModal(true);

    lastFocusedElement = doc.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    doc.body.classList.add("modal-open");
    activeModal = modal;

    var modalBody = $(".modal__body", modal);
    if (modalBody) modalBody.scrollTop = 0;
    safeFocus($(".modal__close", modal) || modal);
    return true;
  }

  function closeModal(keepBodyLock) {
    if (!activeModal) return;
    var closingModal = activeModal;
    activeModal = null;
    closingModal.classList.remove("is-open");
    closingModal.setAttribute("aria-hidden", "true");

    if (!keepBodyLock) {
      doc.body.classList.remove("modal-open");
      safeFocus(lastFocusedElement);
      lastFocusedElement = null;
    }
  }

  doc.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== "function") return;

    var opener = target.closest("[data-modal-open]");
    if (opener) {
      if (openModal(opener.getAttribute("data-modal-open"))) event.preventDefault();
      return;
    }

    if (target.closest("[data-modal-close]")) {
      closeModal(false);
      return;
    }

    if (activeModal && target === activeModal) closeModal(false);
  });

  doc.addEventListener("keydown", function (event) {
    if (!activeModal) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closeModal(false);
      return;
    }

    if (event.key !== "Tab") return;
    var items = $$(focusableSelector, activeModal).filter(function (element) {
      return element.getClientRects().length > 0;
    });
    if (!items.length) {
      event.preventDefault();
      safeFocus(activeModal);
      return;
    }

    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && doc.activeElement === first) {
      event.preventDefault();
      safeFocus(last);
    } else if (!event.shiftKey && doc.activeElement === last) {
      event.preventDefault();
      safeFocus(first);
    }
  });

  /* Open legal dialogs directly from a supported hash. */
  var hashModals = {
    "#privacy": "modal-privacy",
    "#terms": "modal-terms",
    "#cookie-policy": "modal-cookie"
  };
  if (hashModals[win.location.hash]) openModal(hashModals[win.location.hash]);

  /* ---------- Copy-to-clipboard ---------- */
  $$("[data-copy]").forEach(function (button) {
    button.addEventListener("click", function () {
      var value = button.getAttribute("data-copy");
      if (!value) return;

      var originalText = button.textContent;
      function showCopied() {
        button.textContent = "Copied!";
        button.setAttribute("aria-live", "polite");
        win.setTimeout(function () {
          button.textContent = originalText;
          button.removeAttribute("aria-live");
        }, 1500);
      }

      if (navigator.clipboard && navigator.clipboard.writeText && win.isSecureContext) {
        navigator.clipboard.writeText(value).then(showCopied).catch(function () {
          button.textContent = "Copy unavailable";
          win.setTimeout(function () { button.textContent = originalText; }, 1500);
        });
      } else {
        var helper = doc.createElement("textarea");
        helper.value = value;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        doc.body.appendChild(helper);
        helper.select();
        var copied = false;
        try { copied = doc.execCommand("copy"); } catch (error) { copied = false; }
        helper.remove();
        if (copied) showCopied();
        else {
          button.textContent = "Copy unavailable";
          win.setTimeout(function () { button.textContent = originalText; }, 1500);
        }
      }
    });
  });

  /* ---------- Show / hide password ---------- */
  var passwordToggle = $(".toggle-pass");
  if (passwordToggle) {
    passwordToggle.addEventListener("click", function () {
      var input = doc.getElementById(passwordToggle.getAttribute("data-target"));
      if (!input) return;
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      passwordToggle.textContent = show ? "Hide" : "Show";
      passwordToggle.setAttribute("aria-pressed", String(show));
    });
  }

  /* ---------- Cookie consent ---------- */
  var consentKey = "929_cookie_consent";
  var cookieBanner = $("#cookie-banner");
  function readConsent() {
    try {
      var saved = JSON.parse(win.localStorage.getItem(consentKey) || "null");
      return saved && saved.choice ? saved.choice : null;
    } catch (error) {
      return null;
    }
  }
  function saveConsent(choice) {
    try {
      win.localStorage.setItem(consentKey, JSON.stringify({
        choice: choice,
        date: new Date().toISOString()
      }));
    } catch (error) {
      /* Consent UI still works when storage is blocked. */
    }
  }
  function hideCookieBanner() {
    if (!cookieBanner || cookieBanner.hidden) return;
    cookieBanner.classList.remove("is-visible");
    win.setTimeout(function () {
      if (!cookieBanner.classList.contains("is-visible")) cookieBanner.hidden = true;
    }, 480);
  }

  if (cookieBanner) {
    if (!readConsent()) {
      cookieBanner.hidden = false;
      win.requestAnimationFrame(function () {
        win.requestAnimationFrame(function () {
          if (cookieBanner) cookieBanner.classList.add("is-visible");
        });
      });
    }

    $$("[data-cookie]", cookieBanner).forEach(function (button) {
      button.addEventListener("click", function () {
        saveConsent(button.getAttribute("data-cookie"));
        hideCookieBanner();
      });
    });
  }

  /* ---------- Login form (server endpoint is optional) ---------- */
  var loginForm = $("#login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", function (event) {
      var endpoint = loginForm.getAttribute("data-endpoint");
      var message = $("#form-msg");
      if (!endpoint) {
        event.preventDefault();
        if (message) {
          message.textContent =
            "Member login is not connected to a server yet. Please contact a 929 administrator.";
          message.classList.add("is-shown");
        }
        return;
      }
      loginForm.action = endpoint;
      loginForm.method = "post";
    });
  }

  /* ---------- Reveal on scroll ---------- */
  var revealElements = $$(".reveal");
  if (revealElements.length) {
    if ("IntersectionObserver" in win) {
      var revealObserver = new IntersectionObserver(function (entries, observer) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.12, rootMargin: "0px 0px -32px 0px" });

      revealElements.forEach(function (element) {
        revealObserver.observe(element);
      });
    } else {
      revealElements.forEach(function (element) { element.classList.add("in"); });
    }
  }
})();
