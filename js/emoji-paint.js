// Replace emoji in text nodes with Twemoji PNGs (color emoji fonts often tofu on Linux).
(() => {
  'use strict';
  if (typeof window === 'undefined' || window.__ahrensEmojiPaintInit) return;
  window.__ahrensEmojiPaintInit = true;

  const TWEMOJI_BASE = 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/';
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE', 'SVG', 'NOSCRIPT']);
  const EMOJI_RE = /(\p{Extended_Pictographic}\uFE0F?)(\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;

  function codePointsHex(emoji) {
    return [...String(emoji || '')]
      .map((c) => c.codePointAt(0))
      .filter((cp) => cp && cp !== 0xfe0f)
      .map((cp) => cp.toString(16))
      .join('-');
  }

  function twemojiUrl(emoji) {
    const cp = codePointsHex(emoji);
    return cp ? `${TWEMOJI_BASE}${cp}.png` : '';
  }

  function imgFor(emoji) {
    const url = twemojiUrl(emoji);
    if (!url) return document.createTextNode(emoji);
    const img = document.createElement('img');
    img.className = 'em-img';
    img.alt = '';
    img.width = 18;
    img.height = 18;
    img.decoding = 'async';
    img.draggable = false;
    img.src = url;
    return img;
  }

  function shouldSkipTextNode(node) {
    const p = node.parentElement;
    if (!p) return true;
    if (p.closest('[data-no-twemoji], .twemoji-done')) return true;
    if (p.closest('.em-img')) return true;
    let el = p;
    while (el) {
      if (SKIP.has(el.tagName)) return true;
      el = el.parentElement;
    }
    return false;
  }

  function paintTextNode(node) {
    if (shouldSkipTextNode(node)) return;
    const text = node.nodeValue;
    if (!text || !/\p{Extended_Pictographic}/u.test(text)) return;
    const frag = document.createDocumentFragment();
    let last = 0;
    let found = false;
    for (const m of text.matchAll(EMOJI_RE)) {
      const i = m.index;
      if (i > last) frag.appendChild(document.createTextNode(text.slice(last, i)));
      frag.appendChild(imgFor(m[0]));
      last = i + m[0].length;
      found = true;
    }
    if (!found) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    const wrap = document.createElement('span');
    wrap.className = 'twemoji-inline';
    wrap.appendChild(frag);
    node.parentNode.replaceChild(wrap, node);
  }

  function paint(root) {
    if (!root || !root.nodeType) return;
    const base = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    if (!base) return;
    const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(paintTextNode);
  }

  function paintDocument() {
    if (!document.body) return;
    paint(document.body);
    document.body.classList.add('twemoji-done');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', paintDocument, { once: true });
  } else {
    paintDocument();
  }

  const mo = new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.type === 'characterData' && rec.target.nodeType === Node.TEXT_NODE) {
        paintTextNode(rec.target);
        continue;
      }
      rec.addedNodes.forEach((n) => {
        if (n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE) paint(n);
      });
    }
  });
  const startObserver = () => {
    if (!document.body) return;
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }

  window.AhrensEmoji = { paint, twemojiUrl, imgFor };
})();