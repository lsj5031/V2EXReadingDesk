// ==UserScript==
// @name         V2EX Reading Desk
// @namespace    https://github.com/lsj5031/V2EXReadingDesk
// @version      0.3.0
// @description  A calmer V2EX reading layer with adjustable typography, topic navigation, local unread tracking, and reading progress.
// @author       lsj5031
// @match        https://www.v2ex.com/*
// @match        https://v2ex.com/*
// @run-at       document-idle
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  if (window.top !== window.self || !/^(?:www\.)?v2ex\.com$/i.test(location.hostname)) return;

  const NS = "vrd";
  const STORAGE_KEY = "v2ex-reading-desk:v1";
  const UI = {
    style: `${NS}-style`,
    toolbar: `${NS}-toolbar`,
    topicBar: `${NS}-topic-bar`,
    progress: `${NS}-progress`,
    toast: `${NS}-toast`,
    focusClass: `${NS}-focus-mode`,
    topicClass: `${NS}-topic-page`,
    topicDocumentClass: `${NS}-topic-document`,
  };
  const state = loadState();
  let homeTopics = [];
  let searchInput = null;
  let toastTimer = 0;
  let scanTimer = 0;
  let progressTick = 0;
  let replyStats = { total: 0, linked: 0 };
  let lastUrl = pageKey();

  function loadState() {
    const fallback = { read: {}, focus: false, textScale: 1 };
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!parsed || typeof parsed !== "object") return fallback;
      const textScale = Number(parsed.textScale);
      return {
        read: parsed.read && typeof parsed.read === "object" ? parsed.read : {},
        focus: parsed.focus === true,
        textScale: [0.95, 1, 1.1, 1.2].includes(textScale) ? textScale : 1,
      };
    } catch {
      return fallback;
    }
  }

  function saveState() {
    try {
      const entries = Object.entries(state.read)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 500);
      state.read = Object.fromEntries(entries);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Reading Desk is best-effort and never blocks the forum.
    }
  }

  function pageKey() {
    return `${location.pathname}${location.search}`;
  }

  function isTopicPage() {
    return /^\/t\/\d+/.test(location.pathname);
  }

  function topicKey(url = location.href) {
    try {
      const parsed = new URL(url, location.href);
      const match = parsed.pathname.match(/^\/t\/(\d+)/);
      return match ? `/t/${match[1]}` : null;
    } catch {
      return null;
    }
  }

  function absoluteUrl(raw) {
    try {
      const url = new URL(raw, location.href);
      if (url.origin !== location.origin || !/^\/t\/\d+/.test(url.pathname)) return null;
      return `${url.origin}${url.pathname}`;
    } catch {
      return null;
    }
  }

  function text(element) {
    return String(element?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function first(root, selectors) {
    for (const selector of selectors) {
      const match = root.querySelector(selector);
      if (match) return match;
    }
    return null;
  }

  function topicTitleLink(root) {
    const preferred = first(root, [
      "a.item_title",
      "a.topic-link",
      ".item_title a",
      ".topic-link",
    ]);
    if (preferred && absoluteUrl(preferred.href)) return preferred;

    return [...root.querySelectorAll('a[href^="/t/"]')].find((link) => {
      const href = absoluteUrl(link.href);
      return href && text(link).length > 1;
    }) || null;
  }

  function topicNodeLink(root, titleLink) {
    const candidates = [
      ...root.querySelectorAll('.topic_info a, .topic-meta a, .item_info a, a[href^="/go/"]'),
    ];
    return candidates.find((link) => link !== titleLink && text(link)) || null;
  }

  function topicCells() {
    const main = document.querySelector("#Main") || document.body;
    const roots = [...main.querySelectorAll(".cell.item")];
    const unique = [];
    const seen = new Set();
    for (const root of roots) {
      const titleLink = topicTitleLink(root);
      const key = titleLink && absoluteUrl(titleLink.href);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push({ root, titleLink, key, nodeLink: topicNodeLink(root, titleLink) });
    }
    return unique;
  }

  function isRead(key) {
    return Boolean(key && state.read[key]);
  }

  function setRead(key, read, announce = true) {
    if (!key) return;
    if (read) state.read[key] = Date.now();
    else delete state.read[key];
    saveState();
    refreshHomeTopics();
    const topicBar = document.getElementById(UI.topicBar);
    if (topicBar?._vrdUpdate) topicBar._vrdUpdate();
    if (announce) showToast(read ? "Marked as read" : "Moved back to unread");
  }

  function showToast(message) {
    const element = document.getElementById(UI.toast) || createToast();
    element.textContent = message;
    element.dataset.show = "true";
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      element.dataset.show = "false";
    }, 1800);
  }

  function createToast() {
    const element = document.createElement("div");
    element.id = UI.toast;
    element.setAttribute("role", "status");
    document.body.appendChild(element);
    return element;
  }

  function ensureStyles() {
    if (document.getElementById(UI.style)) return;
    const style = document.createElement("style");
    style.id = UI.style;
    style.textContent = `
      :root {
        --vrd-accent: #5b63d3;
        --vrd-accent-strong: #454ebd;
        --vrd-ink: #334155;
        --vrd-muted: #7c8798;
        --vrd-line: rgba(80, 94, 120, .15);
        --vrd-surface: rgba(255, 255, 255, .94);
        --vrd-shadow: 0 12px 32px rgba(39, 49, 74, .14);
      }
      #${UI.toolbar}, #${UI.topicBar} {
        box-sizing: border-box;
        color: var(--vrd-ink);
        font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      #${UI.toolbar} {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin: 0 0 12px;
        padding: 12px 14px;
        border: 1px solid var(--vrd-line);
        border-radius: 12px;
        background: var(--vrd-surface);
        box-shadow: 0 4px 18px rgba(39, 49, 74, .06);
      }
      .${NS}-brand {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        margin-right: auto;
        color: var(--vrd-ink);
        font-weight: 700;
        letter-spacing: .01em;
        white-space: nowrap;
      }
      .${NS}-brand-mark {
        display: grid;
        width: 24px;
        height: 24px;
        place-items: center;
        border-radius: 8px;
        background: linear-gradient(135deg, #6c73df, #8f83e8);
        color: white;
        font-size: 13px;
        box-shadow: 0 4px 10px rgba(91, 99, 211, .3);
      }
      .${NS}-search-wrap {
        display: inline-flex;
        align-items: center;
        flex: 1 1 220px;
        min-width: 180px;
        max-width: 360px;
        border: 1px solid var(--vrd-line);
        border-radius: 9px;
        background: rgba(246, 247, 251, .9);
        transition: border-color .18s ease, box-shadow .18s ease;
      }
      .${NS}-search-wrap:focus-within {
        border-color: rgba(91, 99, 211, .65);
        box-shadow: 0 0 0 3px rgba(91, 99, 211, .12);
      }
      .${NS}-search-icon { padding-left: 10px; color: var(--vrd-muted); }
      .${NS}-search {
        width: 100%;
        min-width: 0;
        padding: 8px 10px;
        border: 0;
        outline: 0;
        background: transparent;
        color: inherit;
        font: inherit;
      }
      .${NS}-select, .${NS}-button {
        box-sizing: border-box;
        min-height: 34px;
        border: 1px solid var(--vrd-line);
        border-radius: 8px;
        background: transparent;
        color: var(--vrd-ink);
        cursor: pointer;
        font: inherit;
        transition: background .18s ease, border-color .18s ease, color .18s ease, transform .18s ease;
      }
      .${NS}-select { padding: 0 28px 0 10px; }
      .${NS}-button { padding: 0 11px; white-space: nowrap; }
      .${NS}-button:hover, .${NS}-select:hover { border-color: rgba(91, 99, 211, .5); background: rgba(91, 99, 211, .07); }
      .${NS}-button:focus-visible, .${NS}-select:focus-visible, .${NS}-read-toggle:focus-visible, .${NS}-search:focus-visible, .${NS}-reply-context a:focus-visible, .${NS}-reply-context button:focus-visible { outline: 3px solid rgba(91, 99, 211, .28); outline-offset: 2px; }
      .${NS}-button:active { transform: translateY(1px); }
      .${NS}-button[data-active="true"] { border-color: rgba(91, 99, 211, .5); background: rgba(91, 99, 211, .12); color: var(--vrd-accent-strong); }
      .${NS}-count { color: var(--vrd-muted); font-size: 12px; white-space: nowrap; }
      .${NS}-topic-tools { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .${NS}-topic-bar {
        position: sticky;
        top: 8px;
        z-index: 1000;
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 50px;
        margin: 0 0 14px;
        padding: 10px 13px;
        overflow: hidden;
        border: 1px solid rgba(91, 99, 211, .18);
        border-radius: 12px;
        background: linear-gradient(110deg, rgba(247, 247, 255, .98), rgba(255, 255, 255, .94));
        color: var(--vrd-ink);
        font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 5px 20px rgba(65, 74, 140, .08);
      }
      .${NS}-topic-bar-copy { min-width: 0; flex: 1; }
      .${NS}-topic-kicker { color: var(--vrd-accent); font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
      .${NS}-topic-title { margin-top: 2px; overflow: hidden; color: var(--vrd-ink); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
      .${NS}-topic-status { color: var(--vrd-muted); font-size: 12px; }
      .${NS}-topic-tools {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 7px;
      }
      .${NS}-text-size {
        min-width: 34px;
        padding: 0 8px;
        font-weight: 700;
      }
      body.${UI.topicClass} #Main .topic_content,
      body.${UI.topicClass} #Main .reply_content {
        color: #3d4757;
        font-size: var(--vrd-reader-font-size, 16px);
        line-height: 1.78;
        letter-spacing: .008em;
      }
      body.${UI.topicClass} #Main .topic_content {
        max-width: 78ch;
      }
      body.${UI.topicClass} #Main .reply_content {
        max-width: 78ch;
      }
      body.${UI.topicClass} #Main .vrd-reply {
        position: relative;
        scroll-margin-top: 84px;
        border-left: 2px solid rgba(124, 135, 152, .18);
        transition: border-color .2s ease, background .2s ease, box-shadow .2s ease;
      }
      body.${UI.topicClass} #Main .vrd-reply .no {
        display: inline-flex;
        min-width: 22px;
        justify-content: center;
        border-radius: 999px;
        color: var(--vrd-accent-strong);
        font-weight: 700;
      }
      body.${UI.topicClass} #Main .vrd-reply[data-vrd-linked="true"] {
        border-left: 3px solid rgba(91, 99, 211, .35);
      }
      body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="2"],
      body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="3"] {
        border-left-color: rgba(136, 102, 210, .4);
      }
      body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="2"] { margin-left: 10px; }
      body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="3"] { margin-left: 20px; }
      body.${UI.topicClass} #Main .vrd-reply-context {
        display: flex;
        align-items: center;
        gap: 6px;
        width: fit-content;
        max-width: 100%;
        margin: 0 0 8px;
        padding: 4px 8px;
        overflow: hidden;
        border: 1px solid rgba(91, 99, 211, .16);
        border-radius: 6px;
        background: rgba(91, 99, 211, .06);
        color: var(--vrd-muted);
        font-size: 12px;
        line-height: 1.35;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      body.${UI.topicClass} #Main .vrd-reply-context a,
      body.${UI.topicClass} #Main .vrd-reply-context button {
        overflow: hidden;
        border: 0;
        padding: 0;
        background: transparent;
        color: var(--vrd-accent-strong);
        cursor: pointer;
        font: inherit;
        font-weight: 650;
        text-align: left;
        text-overflow: ellipsis;
        text-decoration: none;
      }
      body.${UI.topicClass} #Main .vrd-reply-context a:hover,
      body.${UI.topicClass} #Main .vrd-reply-context button:hover { text-decoration: underline; }
      body.${UI.topicClass} #Main .vrd-reply-has-quote .vrd-quote {
        display: block;
        margin: 0 0 10px;
        padding: 8px 12px;
        border-left: 3px solid rgba(124, 135, 152, .3);
        border-radius: 0 6px 6px 0;
        background: rgba(124, 135, 152, .07);
        color: #536174;
        font-size: .92em;
      }
      body.${UI.topicClass} #Main .vrd-reply-has-quote .vrd-quote::before {
        display: block;
        margin-bottom: 4px;
        color: var(--vrd-muted);
        content: "Quoted context";
        font-size: 11px;
        font-weight: 700;
        letter-spacing: .04em;
        text-transform: uppercase;
      }
      body.${UI.topicClass} #Main .vrd-reply-highlight {
        background: rgba(255, 244, 190, .55) !important;
        box-shadow: 0 0 0 4px rgba(242, 190, 54, .16);
      }
      body.${UI.topicClass} #Main .vrd-reply-highlight .reply_content { color: #26364b; }
      body.${UI.topicClass} #Main .topic_content p,
      body.${UI.topicClass} #Main .reply_content p {
        margin-top: 0;
        margin-bottom: 1em;
      }
      body.${UI.topicClass} #Main .topic_content img,
      body.${UI.topicClass} #Main .reply_content img {
        max-width: 100%;
        height: auto;
        border-radius: 8px;
      }
      html.${UI.topicDocumentClass} { scroll-padding-top: 84px; }
      #${UI.progress} {
        position: fixed;
        z-index: 2147483000;
        top: 0;
        left: 0;
        width: 0;
        height: 3px;
        background: linear-gradient(90deg, #6b72dc, #a089ed);
        box-shadow: 0 1px 6px rgba(91, 99, 211, .45);
        pointer-events: none;
        transition: width .12s ease-out;
      }
      #${UI.toast} {
        position: fixed;
        z-index: 2147483001;
        right: 18px;
        bottom: 18px;
        max-width: min(300px, calc(100vw - 36px));
        padding: 10px 13px;
        border: 1px solid rgba(255, 255, 255, .25);
        border-radius: 9px;
        background: rgba(40, 47, 67, .94);
        color: #fff;
        box-shadow: var(--vrd-shadow);
        font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        opacity: 0;
        transform: translateY(7px);
        transition: opacity .18s ease, transform .18s ease;
        pointer-events: none;
      }
      #${UI.toast}[data-show="true"] { opacity: 1; transform: translateY(0); }
      .${NS}-read-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
        width: 28px;
        height: 28px;
        margin-right: 8px;
        padding: 0;
        border: 1px solid var(--vrd-line);
        border-radius: 50%;
        background: transparent;
        color: var(--vrd-muted);
        cursor: pointer;
        font: 15px/1 sans-serif;
        transition: color .18s ease, background .18s ease, transform .18s ease;
      }
      .${NS}-read-toggle:hover { background: rgba(91, 99, 211, .1); color: var(--vrd-accent); transform: scale(1.06); }
      .${NS}-read-toggle[data-read="true"] { border-color: rgba(91, 99, 211, .28); background: rgba(91, 99, 211, .1); color: var(--vrd-accent); }
      @media (prefers-reduced-motion: reduce) {
        html { scroll-behavior: auto; }
      }
      .${NS}-topic-read { opacity: .62; transition: opacity .2s ease, background .2s ease; }
      .${NS}-topic-read:hover { opacity: .9; }
      .${NS}-topic-hidden { display: none !important; }
      body.${UI.focusClass} #Rightbar { display: none !important; }
      body.${UI.focusClass} #Main { float: none !important; width: 100% !important; max-width: 900px !important; margin-right: auto !important; margin-left: auto !important; }
      body.${UI.focusClass} #Wrapper { max-width: 1100px !important; }
      body.${UI.topicClass} #Main .cell { padding-top: 16px; padding-bottom: 16px; }
      ins.adsbygoogle,
      iframe[id^="aswift_"],
      iframe[id^="google_ads"],
      #pro-campaign-container {
        display: none !important;
      }
      #Main div:has(> ins.adsbygoogle) { display: none !important; }
      @media (max-width: 680px) {
        #${UI.toolbar} { align-items: stretch; gap: 8px; padding: 10px; }
        .${NS}-brand { width: 100%; margin-right: 0; }
        .${NS}-search-wrap { max-width: none; flex-basis: 100%; }
        .${NS}-select, .${NS}-button { flex: 1 1 auto; }
        .${NS}-count { align-self: center; }
        #${UI.topicBar} { align-items: flex-start; flex-wrap: wrap; top: 4px; }
        .${NS}-topic-bar-copy { flex-basis: calc(100% - 44px); }
        .${NS}-topic-tools { width: 100%; margin-left: 40px; justify-content: flex-start; }
        body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="2"] { margin-left: 6px; }
        body.${UI.topicClass} #Main .vrd-reply[data-vrd-depth="3"] { margin-left: 12px; }
      }
      @media (prefers-reduced-motion: reduce) {
        #${UI.toast}, .${NS}-button, .${NS}-read-toggle, .${NS}-topic-read, .${NS}-reply { transition: none; }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function makeButton(label, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${NS}-button ${className}`.trim();
    button.textContent = label;
    return button;
  }

  function insertBeforeContent(element, root) {
    const firstCell = root.querySelector(".cell.item, .item");
    if (firstCell) firstCell.before(element);
    else root.prepend(element);
  }

  function makeReadToggle(topic) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${NS}-read-toggle`;
    button.textContent = "✓";
    button.title = "Toggle read status";
    button.setAttribute("aria-label", "Toggle read status");
    button.setAttribute("aria-pressed", String(isRead(topic.key)));
    button.dataset.read = String(isRead(topic.key));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setRead(topic.key, !isRead(topic.key));
    });
    return button;
  }

  function decorateTopic(topic) {
    topic.root.classList.toggle(`${NS}-topic-read`, isRead(topic.key));
    if (topic.root.querySelector(`.${NS}-read-toggle`)) return;
    const anchor = topicTitleLink(topic.root);
    if (!anchor) return;
    anchor.before(makeReadToggle(topic));
  }

  function buildHomeToolbar(root) {
    const toolbar = document.createElement("section");
    toolbar.id = UI.toolbar;
    toolbar.setAttribute("aria-label", "V2EX Reading Desk");

    const brand = document.createElement("div");
    brand.className = `${NS}-brand`;
    brand.innerHTML = '<span class="vrd-brand-mark" aria-hidden="true">◒</span><span>Reading Desk</span>';

    const searchWrap = document.createElement("label");
    searchWrap.className = `${NS}-search-wrap`;
    searchWrap.innerHTML = '<span class="vrd-search-icon" aria-hidden="true">⌕</span>';
    searchInput = document.createElement("input");
    searchInput.className = `${NS}-search`;
    searchInput.type = "search";
    searchInput.placeholder = "Search topics…";
    searchInput.setAttribute("aria-label", "Search topics");
    searchWrap.appendChild(searchInput);

    const filter = document.createElement("select");
    filter.className = `${NS}-select`;
    filter.setAttribute("aria-label", "Topic filter");
    filter.innerHTML = '<option value="all">All topics</option><option value="unread">Unread only</option><option value="read">Read only</option>';

    const count = document.createElement("span");
    count.className = `${NS}-count`;

    const focusButton = makeButton("Focus", "vrd-focus-button");
    focusButton.title = "Hide the sidebar for a calmer reading layout";
    focusButton.addEventListener("click", () => toggleFocus(focusButton));

    const clearButton = makeButton("Clear read");
    clearButton.addEventListener("click", () => {
      const keys = homeTopics.map((topic) => topic.key);
      for (const key of keys) delete state.read[key];
      saveState();
      refreshHomeTopics();
      showToast("Visible topics are unread again");
    });

    const update = () => {
      const query = searchInput.value.trim().toLowerCase();
      const mode = filter.value;
      let visible = 0;
      let unread = 0;
      for (const topic of homeTopics) {
        const haystack = `${text(topic.titleLink)} ${text(topic.nodeLink)} ${text(topic.root)}`.toLowerCase();
        const read = isRead(topic.key);
        const matchesQuery = !query || haystack.includes(query);
        const matchesMode = mode === "all" || (mode === "read" ? read : !read);
        const shown = matchesQuery && matchesMode;
        topic.root.classList.toggle(`${NS}-topic-hidden`, !shown);
        topic.root.classList.toggle(`${NS}-topic-read`, read);
        const toggle = topic.root.querySelector(`.${NS}-read-toggle`);
        if (toggle) {
          toggle.dataset.read = String(read);
          toggle.setAttribute("aria-pressed", String(read));
        }
        if (shown) visible += 1;
        if (!read) unread += 1;
      }
      count.textContent = `${visible} shown · ${unread} unread`;
    };

    searchInput.addEventListener("input", update);
    filter.addEventListener("change", update);
    toolbar.append(brand, searchWrap, filter, count, clearButton, focusButton);
    insertBeforeContent(toolbar, root);
    toolbar._vrdUpdate = update;
    updateFocusButton(focusButton);
    return toolbar;
  }

  function refreshHomeTopics() {
    if (!homeTopics.length) return;
    for (const topic of homeTopics) {
      topic.root.classList.toggle(`${NS}-topic-read`, isRead(topic.key));
      const toggle = topic.root.querySelector(`.${NS}-read-toggle`);
      if (toggle) {
        const read = isRead(topic.key);
        toggle.dataset.read = String(read);
        toggle.setAttribute("aria-pressed", String(read));
      }
    }
    const toolbar = document.getElementById(UI.toolbar);
    if (toolbar?._vrdUpdate) toolbar._vrdUpdate();
  }

  function toggleFocus(button) {
    state.focus = !state.focus;
    saveState();
    document.body.classList.toggle(UI.focusClass, state.focus);
    document.body.classList.toggle(UI.topicClass, isTopicPage());
    document.documentElement.classList.toggle(UI.topicDocumentClass, isTopicPage());
    applyTextScale();
    updateFocusButton(button || document.querySelector(".vrd-focus-button"));
  }

  function updateFocusButton(button) {
    if (!button) return;
    button.dataset.active = String(state.focus);
    button.setAttribute("aria-pressed", String(state.focus));
    button.textContent = state.focus ? "Exit focus" : "Focus";
  }

  function ensureHome() {
    const root = document.querySelector("#Main");
    if (!root || isTopicPage()) return;
    homeTopics = topicCells();
    if (!homeTopics.length) return;
    for (const topic of homeTopics) decorateTopic(topic);
    const toolbar = document.getElementById(UI.toolbar) || buildHomeToolbar(root);
    if (toolbar?._vrdUpdate) toolbar._vrdUpdate();
    document.body.classList.toggle(UI.focusClass, state.focus);
    document.body.classList.toggle(UI.topicClass, isTopicPage());
    document.documentElement.classList.toggle(UI.topicDocumentClass, isTopicPage());
    applyTextScale();
  }

  function threadTitle() {
    const main = document.querySelector("#Main") || document.body;
    return text(first(main, [".topic-title", "h1", ".item_title"]));
  }

  function makeTopicBar() {
    const main = document.querySelector("#Main");
    if (!main || document.getElementById(UI.topicBar)) return;
    const bar = document.createElement("section");
    bar.id = UI.topicBar;
    bar.setAttribute("aria-label", "Reading Desk topic controls");

    const copy = document.createElement("div");
    copy.className = `${NS}-topic-bar-copy`;
    const kicker = document.createElement("div");
    kicker.className = `${NS}-topic-kicker`;
    kicker.textContent = "Reading Desk";
    const title = document.createElement("div");
    title.className = `${NS}-topic-title`;
    title.textContent = threadTitle() || "Current topic";
    const status = document.createElement("div");
    status.className = `${NS}-topic-status`;
    copy.append(kicker, title, status);

    const mark = makeButton(isRead(topicKey()) ? "Unread" : "Mark read");
    mark.title = "Keep this topic in your local reading history";
    mark.setAttribute("aria-pressed", String(isRead(topicKey())));

    const focus = makeButton(state.focus ? "Exit focus" : "Focus", "vrd-focus-button");
    focus.title = "Hide the sidebar for a calmer reading layout";
    focus.addEventListener("click", () => toggleFocus(focus));
    mark.addEventListener("click", () => setRead(topicKey(), !isRead(topicKey())));

    const back = makeButton("← Feed");
    back.addEventListener("click", () => {
      if (history.length > 1) history.back();
      else location.href = "/";
    });

    const top = makeButton("Top");
    top.addEventListener("click", () => window.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    }));

    const smaller = makeButton("A−", `${NS}-text-size`);
    smaller.title = "Decrease reading text size";
    smaller.setAttribute("aria-label", "Decrease reading text size");
    smaller.addEventListener("click", () => adjustTextScale(-1));

    const larger = makeButton("A+", `${NS}-text-size`);
    larger.title = "Increase reading text size";
    larger.setAttribute("aria-label", "Increase reading text size");
    larger.addEventListener("click", () => adjustTextScale(1));

    const tools = document.createElement("div");
    tools.className = `${NS}-topic-tools`;
    tools.append(mark, focus, back, top, smaller, larger);
    bar.append(copy, tools);
    insertBeforeContent(bar, main);

    const update = () => {
      const read = isRead(topicKey());
      mark.textContent = read ? "Unread" : "Mark read";
      mark.dataset.active = String(read);
      mark.setAttribute("aria-pressed", String(read));
      const linkedLabel = replyStats.linked ? ` · ${replyStats.linked} linked` : "";
      status.textContent = `${read ? "Read locally" : "Unread · progress is saved only in this browser"}${linkedLabel || (replyStats.total ? ` · ${replyStats.total} replies` : "")}`;
      smaller.disabled = state.textScale <= 0.95;
      larger.disabled = state.textScale >= 1.2;
      smaller.title = `Decrease text size · ${Math.round(state.textScale * 100)}%`;
      larger.title = `Increase text size · ${Math.round(state.textScale * 100)}%`;
    };
    bar._vrdUpdate = update;
    update();
  }

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function replyCells() {
    const main = document.querySelector("#Main") || document.body;
    return [...main.querySelectorAll('.cell[id^="r_"]')].filter((cell) => {
      return Boolean(cell.querySelector(".reply_content"));
    });
  }

  function openingCell() {
    const main = document.querySelector("#Main") || document.body;
    const content = first(main, [".topic_content:not(.reply_content)", ".topic_content"]);
    return content?.closest(".cell") || null;
  }

  function replyAuthor(cell) {
    const link = cell.querySelector('a[href^="/member/"]');
    return link ? text(link).replace(/^@/, "") : "";
  }

  function replyFloor(cell) {
    const floor = cell.querySelector(".no");
    return text(floor);
  }

  function replyReference(content, authors) {
    const raw = text(content);
    const match = raw.match(/^\s*(?:回复\s*)?@([\w-]+)(?:[\s,:：]|$)/iu);
    if (!match) return null;
    const username = match[1].toLowerCase();
    return [...authors].reverse().find((entry) => entry.name.toLowerCase() === username) || null;
  }

  function quoteElement(content) {
    return content.querySelector("blockquote, .quote, .reply-quote, [class*='quote']");
  }

  function wrapPlainQuote(content) {
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();
    if (!node || !/^\s*(?:>|「|“|")/.test(node.nodeValue || "")) return null;
    const match = node.nodeValue.match(/^[^\r\n]*(?:\r?\n|$)/);
    if (!match || !match[0].trim()) return null;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, match[0].length);
    const wrapper = document.createElement("span");
    wrapper.className = `${NS}-quote`;
    try {
      range.surroundContents(wrapper);
      return wrapper;
    } catch {
      return null;
    }
  }

  function highlightReply(target) {
    target.classList.remove(`${NS}-reply-highlight`);
    window.requestAnimationFrame(() => target.classList.add(`${NS}-reply-highlight`));
    window.setTimeout(() => target.classList.remove(`${NS}-reply-highlight`), 1500);
  }

  function jumpToReply(target) {
    if (!target) return;
    target.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    highlightReply(target);
  }

  function makeReplyContext(target, username) {
    const context = document.createElement("div");
    context.className = `${NS}-reply-context`;
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↳";
    const floor = replyFloor(target);
    const label = `@${username}${floor ? ` · #${floor}` : " · opening post"}`;
    const control = target.id ? document.createElement("a") : document.createElement("button");
    if (target.id) control.href = `#${target.id}`;
    else control.type = "button";
    control.className = `${NS}-reply-context-link`;
    control.textContent = label;
    control.title = `Jump to ${username}'s ${floor ? "reply" : "opening post"}`;
    control.setAttribute("aria-label", `Jump to ${username}'s ${floor ? `reply ${floor}` : "opening post"}`);
    control.addEventListener("click", (event) => {
      event.preventDefault();
      jumpToReply(target);
    });
    context.append(arrow, control);
    return context;
  }

  function decorateReplies() {
    if (!isTopicPage()) return;
    const cells = replyCells();
    const opener = openingCell();
    const openerName = opener ? replyAuthor(opener) : "";
    const authors = opener && openerName ? [{ cell: opener, name: openerName, depth: 0 }] : [];
    const links = [];
    for (const cell of cells) {
      const content = cell.querySelector(".reply_content");
      const author = replyAuthor(cell);
      cell.classList.add(`${NS}-reply`);
      cell.removeAttribute("data-vrd-linked");
      cell.removeAttribute("data-vrd-depth");
      cell.dataset.vrdFloor = replyFloor(cell);
      const quote = quoteElement(content) || wrapPlainQuote(content);
      quote?.classList.add(`${NS}-quote`);
      cell.classList.toggle(`${NS}-reply-has-quote`, Boolean(quote));
      cell.querySelector(`.${NS}-reply-context`)?.remove();
      const entry = { cell, name: author, depth: 1 };
      const target = replyReference(content, authors);
      if (target) {
        entry.depth = Math.min(3, target.depth + 1);
        cell.dataset.vrdLinked = "true";
        cell.dataset.vrdDepth = String(entry.depth);
        content.before(makeReplyContext(target.cell, target.name));
        links.push(entry);
      }
      authors.push(entry);
    }
    replyStats = { total: cells.length, linked: links.length };
    const bar = document.getElementById(UI.topicBar);
    if (bar?._vrdUpdate) bar._vrdUpdate();
  }

  function adjustTextScale(delta) {
    const scales = [0.95, 1, 1.1, 1.2];
    const current = scales.indexOf(state.textScale);
    const next = Math.min(scales.length - 1, Math.max(0, current + delta));
    state.textScale = scales[next];
    saveState();
    applyTextScale();
    const bar = document.getElementById(UI.topicBar);
    if (bar?._vrdUpdate) bar._vrdUpdate();
  }

  function applyTextScale() {
    document.body?.style.setProperty("--vrd-reader-font-size", `${16 * state.textScale}px`);
  }

  function ensureProgress() {
    if (!isTopicPage()) return;
    if (!document.getElementById(UI.progress)) {
      const progress = document.createElement("div");
      progress.id = UI.progress;
      progress.setAttribute("aria-hidden", "true");
      document.body.appendChild(progress);
    }
    updateProgress();
  }

  function updateProgress() {
    if (!isTopicPage()) return;
    if (progressTick) return;
    progressTick = window.requestAnimationFrame(() => {
      progressTick = 0;
      const root = document.documentElement;
      const scrollTop = window.scrollY || root.scrollTop;
      const max = root.scrollHeight - root.clientHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 1;
      const progress = document.getElementById(UI.progress);
      if (progress) progress.style.width = `${ratio * 100}%`;
      if (ratio > 0.72 && !isRead(topicKey())) {
        state.read[topicKey()] = Date.now();
        saveState();
        const bar = document.getElementById(UI.topicBar);
        if (bar?._vrdUpdate) bar._vrdUpdate();
      }
    });
  }

  function ensureTopic() {
    if (!isTopicPage()) return;
    makeTopicBar();
    decorateReplies();
    ensureProgress();
    document.body.classList.toggle(UI.focusClass, state.focus);
    document.body.classList.toggle(UI.topicClass, isTopicPage());
    document.documentElement.classList.toggle(UI.topicDocumentClass, isTopicPage());
    applyTextScale();
  }

  const AD_INS = "ins.adsbygoogle";
  const AD_FRAMES = 'iframe[id^="aswift_"], iframe[id^="google_ads"]';
  const AD_CONTAINER = "#pro-campaign-container";

  function isAdOnlyChild(element) {
    if (element.matches(`script, ${AD_INS}, ${AD_FRAMES}`)) return true;
    const label = `${element.className || ""} ${element.id || ""}`;
    return /(^|[\s_-])(ad|ads|advert|sponsor)/i.test(label);
  }

  function removeAdSubtree(ad) {
    let node = ad;
    while (node.parentElement && !node.parentElement.matches("#Main, #Rightbar, body")) {
      const parent = node.parentElement;
      const hasRealContent = [...parent.children].some((child) => child !== node && !isAdOnlyChild(child));
      if (hasRealContent) break;
      node = parent;
    }
    node.remove();
  }

  function cleanAds() {
    document.querySelectorAll(`${AD_INS}, ${AD_CONTAINER}`).forEach(removeAdSubtree);
    document.querySelectorAll(AD_FRAMES).forEach((frame) => {
      if (!frame.closest(AD_INS)) frame.remove();
    });
    for (const box of document.querySelectorAll("#Rightbar .box")) {
      const header = box.querySelector(".cell_tab, .inner .fade, .cell .fade");
      if (header && /广告|推广|赞助|sponsor|advert/i.test(text(header))) removeAdSubtree(box);
    }
  }

  function render() {
    if (pageKey() === lastUrl && document.readyState !== "loading") {
      ensureStyles();
      cleanAds();
      ensureHome();
      ensureTopic();
      return;
    }
    lastUrl = pageKey();
    homeTopics = [];
    replyStats = { total: 0, linked: 0 };
    document.getElementById(UI.toolbar)?.remove();
    document.getElementById(UI.topicBar)?.remove();
    document.getElementById(UI.progress)?.remove();
    ensureStyles();
    cleanAds();
    ensureHome();
    ensureTopic();
  }

  function observeNavigation() {
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    const notify = () => window.setTimeout(render, 50);
    history.pushState = function (...args) {
      const result = originalPush.apply(this, args);
      notify();
      return result;
    };
    history.replaceState = function (...args) {
      const result = originalReplace.apply(this, args);
      notify();
      return result;
    };
    window.addEventListener("popstate", notify);
    window.addEventListener("hashchange", notify);
  }

  function scheduleRender() {
    window.clearTimeout(scanTimer);
    scanTimer = window.setTimeout(render, 120);
  }

  function keyboardShortcuts(event) {
    const target = event.target;
    const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (editing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "/" && !isTopicPage()) {
      event.preventDefault();
      searchInput?.focus();
    }
    if (event.key.toLowerCase() === "f") toggleFocus();
    if (event.key.toLowerCase() === "r" && isTopicPage()) setRead(topicKey(), !isRead(topicKey()));
  }

  function init() {
    ensureStyles();
    applyTextScale();
    createToast();
    observeNavigation();
    document.addEventListener("keydown", keyboardShortcuts);
    window.addEventListener("scroll", updateProgress, { passive: true });
    const observer = new MutationObserver((mutations) => {
      const generatedSelector = `#${UI.toolbar}, #${UI.topicBar}, #${UI.progress}, #${UI.toast}, .${NS}-read-toggle, .${NS}-reply, .${NS}-reply-context`;
      const relevant = mutations.some((mutation) => {
        if (mutation.target instanceof Element && mutation.target.closest(generatedSelector)) return false;
        return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
          return node instanceof Element && !node.matches(generatedSelector) && !node.closest(generatedSelector);
        });
      });
      if (relevant) scheduleRender();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    render();
  }

  init();
})();
