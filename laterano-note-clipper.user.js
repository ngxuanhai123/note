// ==UserScript==
// @name         Laterano Notes Clipper — Lưu Nhanh Ảnh & Nội Dung
// @namespace    https://ngxuanhai123.github.io/note/
// @version      1.0.0
// @description  Lấy nhanh ảnh, văn bản bôi đen hoặc bài viết chính trên bất kỳ trang web nào và đẩy thẳng vào Laterano Notes (yêu cầu xác thực mật khẩu cá nhân trước khi mở khóa đăng).
// @author       Xuân Hải
// @match        *://*/*
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      luuhihi.ngxuanhai123.workers.dev
// @connect      *
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/ngxuanhai123/note/main/laterano-note-clipper.user.js
// @downloadURL  https://raw.githubusercontent.com/ngxuanhai123/note/main/laterano-note-clipper.user.js
// ==/UserScript==

(function () {
  'use strict';

  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (isBrowser) {
    if (window.__LATERANO_NOTE_CLIPPER_LOADED__) return;
    window.__LATERANO_NOTE_CLIPPER_LOADED__ = true;
  }

  const SERVER_URL = 'https://luuhihi.ngxuanhai123.workers.dev';
  const NOTE_APP_URL = 'https://ngxuanhai123.github.io/note/';
  const STORAGE_KEYS = {
    AUTH_TOKEN: 'laterano_note_auth_pass_v1',
    REMEMBER_AUTH: 'laterano_note_remember_auth_v1',
    HIDE_FAB: 'laterano_note_hide_fab_v1',
    HIDE_SELECTION_PILL: 'laterano_note_hide_sel_pill_v1',
    UPLOAD_IMAGES: 'laterano_note_upload_images_v1',
    LAST_CATEGORY: 'laterano_note_last_cat_v1',
    LAST_SUBCATEGORY: 'laterano_note_last_sub_v1'
  };

  // --- SAFE STORAGE WRAPPERS (Testable even outside Tampermonkey) ---
  function gmGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
    } catch (_) {}
    return fallback;
  }

  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, value);
    } catch (_) {}
  }

  function gmDel(key) {
    try {
      if (typeof GM_deleteValue === 'function') GM_deleteValue(key);
    } catch (_) {}
  }

  // --- URL & MARKDOWN HELPERS ---
  function sanitizeHttpUrl(rawUrl, baseUrl = (typeof location !== 'undefined' ? location.href : 'https://example.com')) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.startsWith('data:image/svg') || /^javascript:/i.test(trimmed)) return '';
    if (/^data:image\/(?:png|jpe?g|gif|webp|bmp|avif|ico);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed, baseUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch (_) {}
    return '';
  }

  function pickBestSrcFromSrcset(srcset, baseUrl) {
    if (!srcset || typeof srcset !== 'string') return '';
    const parts = srcset.split(',').map(s => s.trim()).filter(Boolean);
    let bestUrl = '';
    let bestScore = -1;
    for (const part of parts) {
      const tokens = part.split(/\s+/);
      const raw = tokens[0];
      const descriptor = tokens[1] || '';
      let score = 1;
      if (descriptor.endsWith('w')) score = parseFloat(descriptor) || 1;
      else if (descriptor.endsWith('x')) score = (parseFloat(descriptor) || 1) * 1000;
      const safe = sanitizeHttpUrl(raw, baseUrl);
      if (safe && score >= bestScore) {
        bestScore = score;
        bestUrl = safe;
      }
    }
    return bestUrl;
  }

  function resolveImgUrl(imgEl, baseUrl = (typeof location !== 'undefined' ? location.href : 'https://example.com')) {
    if (!imgEl || typeof imgEl.getAttribute !== 'function') return '';
    const srcset = imgEl.getAttribute('data-srcset') || imgEl.getAttribute('srcset') || '';
    const fromSrcset = pickBestSrcFromSrcset(srcset, baseUrl);
    const candidates = [
      imgEl.getAttribute('data-original'),
      imgEl.getAttribute('data-lazy-src'),
      imgEl.getAttribute('data-src'),
      fromSrcset,
      imgEl.currentSrc,
      imgEl.getAttribute('src')
    ];
    for (const c of candidates) {
      const safe = sanitizeHttpUrl(c, baseUrl);
      if (safe) return safe;
    }
    return '';
  }

  function cleanText(str) {
    return String(str || '').replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ');
  }

  function domToMarkdown(rootNode, baseUrl = (typeof location !== 'undefined' ? location.href : 'https://example.com')) {
    const extractedImages = [];
    const seenUrls = new Set();

    function addExtractedImage(url, alt) {
      if (!url || seenUrls.has(url)) return;
      seenUrls.add(url);
      extractedImages.push({ url, alt: cleanText(alt).trim() || 'Hình ảnh' });
    }

    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'CANVAS', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

    function walk(node, ctx = { listDepth: 0 }) {
      if (!node) return '';
      if (node.nodeType === 3) {
        return String(node.nodeValue || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
      }
      if (node.nodeType !== 1) return '';

      const tag = node.tagName ? node.tagName.toUpperCase() : '';
      if (SKIP_TAGS.has(tag)) return '';
      if (node.hidden || (node.getAttribute && node.getAttribute('aria-hidden') === 'true')) return '';

      if (tag === 'BR') return '  \n';
      if (tag === 'HR') return '\n\n---\n\n';

      if (tag === 'IMG') {
        const wAttr = parseInt(node.getAttribute('width') || '0', 10);
        const hAttr = parseInt(node.getAttribute('height') || '0', 10);
        if ((wAttr > 0 && wAttr < 32) || (hAttr > 0 && hAttr < 32)) return '';
        const src = resolveImgUrl(node, baseUrl);
        if (!src) return '';
        const alt = cleanText(node.getAttribute('alt') || node.getAttribute('title') || 'Ảnh').trim().replace(/[\[\]]/g, '');
        addExtractedImage(src, alt);
        return `\n\n![${alt || 'Ảnh'}](${src})\n\n`;
      }

      if (tag === 'PRE') {
        const codeNode = node.querySelector ? node.querySelector('code') : null;
        const target = codeNode || node;
        const classStr = `${target.className || ''} ${node.className || ''}`;
        const langMatch = classStr.match(/(?:language-|lang-)([a-z0-9_+-]+)/i);
        const lang = langMatch ? langMatch[1] : '';
        const rawCode = (target.textContent || '').replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
        return `\n\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n\n`;
      }

      if (tag === 'CODE') {
        const text = (node.textContent || '').trim();
        return text ? `\`${text.replace(/`/g, "'")}\`` : '';
      }

      const inner = () => {
        let out = '';
        const children = node.childNodes || [];
        for (let i = 0; i < children.length; i++) {
          out += walk(children[i], ctx);
        }
        return out;
      };

      if (/^H[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const text = cleanText(inner()).trim();
        return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
      }

      if (tag === 'STRONG' || tag === 'B') {
        const text = cleanText(inner()).trim();
        return text ? `**${text}**` : '';
      }

      if (tag === 'EM' || tag === 'I') {
        const text = cleanText(inner()).trim();
        return text ? `*${text}*` : '';
      }

      if (tag === 'DEL' || tag === 'S') {
        const text = cleanText(inner()).trim();
        return text ? `~~${text}~~` : '';
      }

      if (tag === 'A') {
        const href = sanitizeHttpUrl(node.getAttribute('href') || '', baseUrl);
        const body = inner().trim();
        if (!href) return body;
        if (!body) return href;
        // Preserve Markdown image wrapped in link without breaking syntax
        if (/^\n*!\[/.test(body)) return `\n\n${body.trim()}\n\n`;
        return `[${cleanText(body).replace(/[\[\]]/g, '')}](${href})`;
      }

      if (tag === 'BLOCKQUOTE') {
        const content = inner().trim().replace(/\n{3,}/g, '\n\n');
        if (!content) return '';
        const quoted = content.split('\n').map(line => `> ${line}`).join('\n');
        return `\n\n${quoted}\n\n`;
      }

      if (tag === 'UL' || tag === 'OL') {
        const items = [];
        let index = 1;
        const indent = '  '.repeat(ctx.listDepth || 0);
        const children = node.children || [];
        for (let i = 0; i < children.length; i++) {
          const ch = children[i];
          if (ch.tagName && ch.tagName.toUpperCase() === 'LI') {
            const liText = walk(ch, { listDepth: (ctx.listDepth || 0) + 1 }).trim().replace(/\n{2,}/g, '\n' + indent + '  ');
            if (liText) {
              const bullet = tag === 'OL' ? `${index++}.` : '-';
              items.push(`${indent}${bullet} ${liText}`);
            }
          }
        }
        return items.length ? `\n\n${items.join('\n')}\n\n` : '';
      }

      if (tag === 'TABLE') {
        const rows = Array.from(node.querySelectorAll('tr'));
        if (!rows.length) return '';
        const mdRows = [];
        rows.forEach((tr, rowIdx) => {
          const cells = Array.from(tr.children).filter(el => el.tagName === 'TH' || el.tagName === 'TD');
          if (!cells.length) return;
          const vals = cells.map(c => cleanText(c.textContent || '').trim().replace(/\|/g, '\\|'));
          mdRows.push(`| ${vals.join(' | ')} |`);
          if (rowIdx === 0) {
            mdRows.push(`| ${vals.map(() => '---').join(' | ')} |`);
          }
        });
        return mdRows.length ? `\n\n${mdRows.join('\n')}\n\n` : '';
      }

      const raw = inner();
      if (/^(P|DIV|SECTION|ARTICLE|FIGCAPTION|MAIN|HEADER|LI|TR|ADDRESS)$/.test(tag)) {
        const trimmed = raw.trim();
        if (!trimmed) return '';
        if (tag === 'LI') return trimmed;
        return `\n\n${trimmed}\n\n`;
      }

      return raw;
    }

    let markdown = walk(rootNode)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return { markdown, images: extractedImages };
  }

  function extractArticleElement(doc = document) {
    const selectors = [
      'article',
      'main article',
      '[role="main"] article',
      '.post-content',
      '.entry-content',
      '.article-content',
      '.article-body',
      '.markdown-body',
      'main',
      '[role="main"]'
    ];
    for (const sel of selectors) {
      const candidates = Array.from(doc.querySelectorAll(sel));
      let best = null;
      let bestLen = 0;
      for (const el of candidates) {
        const len = (el.innerText || el.textContent || '').trim().length;
        if (len > 150 && len > bestLen) {
          bestLen = len;
          best = el;
        }
      }
      if (best) return best;
    }

    // Fallback: largest dense paragraph container
    let topNode = doc.body;
    let maxScore = 0;
    const paragraphs = Array.from(doc.querySelectorAll('p'));
    const scores = new Map();
    for (const p of paragraphs) {
      const len = (p.textContent || '').trim().length;
      if (len < 40) continue;
      const parent = p.parentElement;
      if (!parent) continue;
      const next = (scores.get(parent) || 0) + len;
      scores.set(parent, next);
      if (next > maxScore) {
        maxScore = next;
        topNode = parent;
      }
    }
    return topNode || doc.body;
  }

  function scanPageImages(doc = document, baseUrl = location.href) {
    const found = [];
    const seen = new Set();
    const pushImg = (url, alt, priority = 0) => {
      const safe = sanitizeHttpUrl(url, baseUrl);
      if (!safe || seen.has(safe)) return;
      seen.add(safe);
      found.push({ url: safe, alt: cleanText(alt).trim() || 'Ảnh trang web', priority });
    };

    const metaOg = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
    if (metaOg) {
      pushImg(metaOg.getAttribute('content') || '', 'Ảnh đại diện bài viết', 3);
    }

    const imgs = Array.from(doc.querySelectorAll('img'));
    for (const img of imgs) {
      const rect = typeof img.getBoundingClientRect === 'function' ? img.getBoundingClientRect() : { width: 0, height: 0 };
      const nw = img.naturalWidth || 0;
      const nh = img.naturalHeight || 0;
      const visibleW = rect.width || img.width || 0;
      const visibleH = rect.height || img.height || 0;
      const isTooSmall = (nw > 0 && nw < 100 && nh > 0 && nh < 100) || (nw === 0 && visibleW > 0 && visibleW < 80 && visibleH < 80);
      if (isTooSmall) continue;
      const url = resolveImgUrl(img, baseUrl);
      if (url) {
        pushImg(url, img.getAttribute('alt') || img.getAttribute('title') || '', (nw >= 400 || visibleW >= 300) ? 2 : 1);
      }
      if (found.length >= 40) break;
    }

    return found.sort((a, b) => b.priority - a.priority);
  }

  // --- NETWORK BRIDGE (USES GM_xmlhttpRequest TO WORK ACROSS ALL ORIGINS) ---
  function gmRequest(options) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: options.method || 'GET',
          url: options.url,
          headers: options.headers || {},
          data: options.data,
          responseType: options.responseType || 'text',
          anonymous: true,
          timeout: options.timeout || 25000,
          onload: (res) => resolve({
            ok: res.status >= 200 && res.status < 300,
            status: res.status,
            text: typeof res.responseText === 'string' ? res.responseText : '',
            response: res.response,
            headers: res.responseHeaders || ''
          }),
          onerror: () => reject(new Error('Lỗi kết nối mạng (GM_xmlhttpRequest)')),
          ontimeout: () => reject(new Error('Quá thời gian phản hồi từ máy chủ'))
        });
      } else if (typeof fetch === 'function') {
        fetch(options.url, {
          method: options.method || 'GET',
          headers: options.headers || {},
          body: options.data
        }).then(async (res) => {
          const text = options.responseType === 'blob' ? '' : await res.text();
          const response = options.responseType === 'blob' ? await res.blob() : text;
          resolve({ ok: res.ok, status: res.status, text, response, headers: '' });
        }).catch(reject);
      } else {
        reject(new Error('Không tìm thấy API gửi yêu cầu mạng'));
      }
    });
  }

  async function verifyAuthPassword(password) {
    const cleanPass = String(password || '').trim();
    if (!cleanPass) return { ok: false, error: 'Vui lòng nhập mật khẩu mở khóa' };
    const res = await gmRequest({
      method: 'POST',
      url: `${SERVER_URL}/check`,
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ password: cleanPass })
    });
    let parsed = {};
    try { parsed = JSON.parse(res.text || '{}'); } catch (_) {}
    if (res.ok && parsed.success) return { ok: true };
    if (res.status === 401) return { ok: false, error: 'Mật khẩu không đúng!' };
    return { ok: false, error: parsed.error || `Lỗi máy chủ (${res.status})` };
  }

  async function fetchLiveCategories() {
    const res = await gmRequest({ method: 'GET', url: `${SERVER_URL}/data` });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(res.text || '{}');
    return Array.isArray(data.categories) ? data.categories : [];
  }

  function guessExtFromMime(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('avif')) return 'avif';
    if (m.includes('bmp')) return 'bmp';
    return 'jpg';
  }

  async function fetchBinaryBlob(imageUrl) {
    if (imageUrl.startsWith('data:image/')) {
      const [meta, b64] = imageUrl.split(',');
      const mimeMatch = meta.match(/^data:([^;]+);base64$/i);
      const mime = mimeMatch ? mimeMatch[1] : 'image/png';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    const res = await gmRequest({
      method: 'GET',
      url: imageUrl,
      responseType: 'blob',
      timeout: 20000
    });
    if (!res.ok || !(res.response instanceof Blob) || res.response.size === 0) {
      throw new Error(`Không tải được ảnh (${res.status})`);
    }
    return res.response;
  }

  async function uploadBlobToNoteServer(blob, authPass, preferredName = '') {
    if (!authPass) throw new Error('Chưa xác thực');
    const mime = (blob.type && blob.type.startsWith('image/')) ? blob.type : 'image/jpeg';
    const fileName = preferredName || `laterano-clip-${Date.now()}.${guessExtFromMime(mime)}`;
    const fileObj = new File([blob], fileName, { type: mime });

    // 1) Try Worker ImgBB Proxy (/upload-image) first so Worker KV quota stays minimal
    const fdImgBB = new FormData();
    fdImgBB.append('image', fileObj);
    const resImg = await gmRequest({
      method: 'POST',
      url: `${SERVER_URL}/upload-image`,
      headers: { 'Authorization': authPass },
      data: fdImgBB,
      timeout: 30000
    });
    if (resImg.status === 401) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    try {
      const jsonImg = JSON.parse(resImg.text || '{}');
      if (resImg.ok && jsonImg.success && jsonImg.url) {
        return { url: jsonImg.url, fileName, fileType: mime, fileSize: fileObj.size };
      }
    } catch (_) {}

    // 2) Fallback to Worker KV File Storage (/upload-file, <= 25MB)
    const fdFile = new FormData();
    fdFile.append('file', fileObj);
    const resFile = await gmRequest({
      method: 'POST',
      url: `${SERVER_URL}/upload-file`,
      headers: { 'Authorization': authPass },
      data: fdFile,
      timeout: 30000
    });
    if (resFile.status === 401) throw Object.assign(new Error('Unauthorized'), { status: 401 });
    const jsonFile = JSON.parse(resFile.text || '{}');
    if (resFile.ok && jsonFile.success && jsonFile.url) {
      return {
        url: jsonFile.url,
        fileName: jsonFile.fileName || fileName,
        fileType: jsonFile.fileType || mime,
        fileSize: jsonFile.fileSize || fileObj.size
      };
    }
    throw new Error(jsonFile.error || `Upload ảnh thất bại (${resFile.status})`);
  }

  async function postNoteToServer(noteData, authPass) {
    if (!authPass) throw Object.assign(new Error('Chưa mở khóa xác thực'), { status: 401 });
    const res = await gmRequest({
      method: 'POST',
      url: `${SERVER_URL}/note`,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authPass
      },
      data: JSON.stringify(noteData)
    });
    if (res.status === 401) throw Object.assign(new Error('Phiên xác thực hết hạn hoặc mật khẩu sai'), { status: 401 });
    const parsed = JSON.parse(res.text || '{}');
    if (!res.ok || !parsed.success) {
      throw new Error(parsed.error || `Lưu thất bại (${res.status})`);
    }
    return parsed;
  }

  function buildNotePayload({ title, category, subCategory, content, cover, isPublic, tags }) {
    const now = new Date().toISOString();
    const id = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `clip-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const tagList = Array.isArray(tags)
      ? tags
      : String(tags || '').split(',').map(s => s.trim()).filter(Boolean);

    return {
      id,
      title: String(title || '').trim(),
      category: category || 'Note hay',
      subCategory: subCategory || '',
      content: String(content || '').trim(),
      image: cover && cover.url ? cover.url : null,
      fileUrl: cover && cover.url ? cover.url : null,
      fileName: cover && cover.fileName ? cover.fileName : null,
      fileType: cover && cover.fileType ? cover.fileType : null,
      fileSize: cover && cover.fileSize ? cover.fileSize : null,
      isPublic: Boolean(isPublic),
      tags: tagList,
      createdAt: now,
      updatedAt: now,
      deletedAt: null
    };
  }

  // Expose testable helpers when imported under Node.js / CommonJS test environments
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      sanitizeHttpUrl,
      pickBestSrcFromSrcset,
      domToMarkdown,
      extractArticleElement,
      scanPageImages,
      buildNotePayload,
      verifyAuthPassword,
      postNoteToServer
    };
    return;
  }

  if (typeof document === 'undefined') return;

  // --- STATE (CLOSED INSIDE USERSCRIPT SCOPE; NEVER ON window) ---
  const state = {
    isOpen: false,
    isPickerActive: false,
    isUnlocked: false,
    isVerifying: false,
    isPublishing: false,
    authPass: '',
    categories: [],
    pageImages: [],      // { url, alt, localBlob?, fileName? }
    selectedCoverUrl: '',
    lastSelectionText: '',
    lastSelectionMd: '',
    toastTimer: null
  };

  // Restore saved credentials ONLY if user opted into remembering
  const savedRemember = !!gmGet(STORAGE_KEYS.REMEMBER_AUTH, true);
  const storedPass = gmGet(STORAGE_KEYS.AUTH_TOKEN, '');

  // --- CLOSED SHADOW DOM HOST (PROTECTS AUTH INPUT FROM PAGE SCRIPTS & CSS CONFLICTS) ---
  const hostEl = document.createElement('div');
  hostEl.id = 'laterano-note-clipper-host';
  hostEl.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;pointer-events:none;';
  const shadow = hostEl.attachShadow({ mode: 'closed' });

  const STYLE_TEXT = `
    :host { all: initial; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; }
    * { box-sizing: border-box; font-family: inherit; }
    .fab {
      position: fixed; right: 18px; bottom: 20px; pointer-events: auto;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 10px 15px; border-radius: 999px; cursor: pointer;
      background: #0d9488; color: #ffffff; border: 2px solid #0f172a;
      box-shadow: 3px 3px 0 #0f172a; font-size: 13px; font-weight: 800;
      transition: transform 0.14s ease, box-shadow 0.14s ease;
    }
    .fab:hover { transform: translate(-1px, -1px); box-shadow: 4px 4px 0 #0f172a; }
    .fab.hidden { display: none; }
    .fab-dot { width: 8px; height: 8px; border-radius: 50%; background: #fde047; border: 1.5px solid #0f172a; }
    .fab-dot.unlocked { background: #4ade80; }

    .sel-pill {
      position: fixed; display: none; pointer-events: auto; z-index: 2147483647;
      background: #0f172a; color: #ffffff; border: 2px solid #14b8a6;
      border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700;
      cursor: pointer; box-shadow: 0 8px 20px rgba(15, 23, 42, 0.35);
      align-items: center; gap: 6px;
    }
    .sel-pill.show { display: inline-flex; }

    .picker-hud {
      position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
      pointer-events: auto; display: none; align-items: center; gap: 10px;
      background: #0f172a; color: #f8fafc; padding: 10px 16px;
      border-radius: 14px; border: 2px solid #14b8a6; font-size: 13px; font-weight: 700;
      box-shadow: 0 12px 30px rgba(0,0,0,0.4);
    }
    .picker-hud.show { display: flex; }
    .picker-outline {
      position: fixed; pointer-events: none; display: none;
      border: 2.5px solid #14b8a6; background: rgba(20, 184, 166, 0.14);
      border-radius: 6px; transition: all 0.06s ease;
    }
    .picker-outline.show { display: block; }

    .drawer {
      position: fixed; top: 16px; right: 16px; width: min(440px, calc(100vw - 24px));
      max-height: calc(100vh - 32px); pointer-events: auto;
      background: #ffffff; color: #0f172a; border: 2.5px solid #0f172a;
      border-radius: 20px; box-shadow: 6px 6px 0 #0f172a;
      display: none; flex-direction: column; overflow: hidden;
    }
    .drawer.open { display: flex; }

    .hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 12px 16px; background: #f8fafc; border-bottom: 2px solid #e2e8f0;
    }
    .hdr-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 900; }
    .badge-brand {
      display: inline-flex; align-items: center; justify-content: center;
      width: 26px; height: 26px; border-radius: 8px;
      background: #0d9488; color: #fff; font-weight: 900; font-size: 13px; border: 1.5px solid #0f172a;
    }
    .hdr-actions { display: flex; align-items: center; gap: 6px; }
    .icon-btn {
      background: #ffffff; border: 1.5px solid #cbd5e1; border-radius: 9px;
      padding: 5px 9px; font-size: 12px; font-weight: 700; color: #334155; cursor: pointer;
    }
    .icon-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
    .icon-btn.danger { color: #b91c1c; border-color: #fecaca; background: #fef2f2; }

    .body { padding: 14px 16px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 12px; }
    .lock-card {
      background: #f8fafc; border: 2px dashed #94a3b8; border-radius: 16px;
      padding: 20px 16px; text-align: center; display: flex; flex-direction: column; gap: 12px;
    }
    .lock-icon { font-size: 32px; line-height: 1; }
    .lock-heading { margin: 0; font-size: 15px; font-weight: 800; color: #0f172a; }
    .lock-desc { margin: 0; font-size: 12px; color: #475569; line-height: 1.5; }

    label.lbl { display: block; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px; letter-spacing: 0.04em; }
    input[type="text"], input[type="password"], select, textarea {
      width: 100%; border: 1.5px solid #cbd5e1; border-radius: 10px;
      padding: 8px 10px; font-size: 13px; color: #0f172a; background: #ffffff; outline: none;
    }
    input:focus, select:focus, textarea:focus { border-color: #0d9488; box-shadow: 0 0 0 3px rgba(13, 148, 136, 0.14); }
    textarea { min-height: 130px; resize: vertical; line-height: 1.45; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }

    .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .grab-bar { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      border-radius: 10px; padding: 8px 10px; font-size: 12px; font-weight: 800;
      cursor: pointer; border: 1.5px solid #0f172a; transition: background 0.12s ease;
    }
    .btn-soft { background: #f1f5f9; color: #0f172a; border-color: #cbd5e1; }
    .btn-soft:hover { background: #e2e8f0; }
    .btn-accent { background: #0d9488; color: #ffffff; box-shadow: 2px 2px 0 #0f172a; }
    .btn-accent:hover { background: #0f766e; }
    .btn-accent:disabled, .btn-soft:disabled { opacity: 0.55; cursor: not-allowed; box-shadow: none; }

    .gallery-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .gallery-grid {
      display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 6px;
      scrollbar-width: thin;
    }
    .img-card {
      flex: 0 0 96px; border: 2px solid #e2e8f0; border-radius: 10px; padding: 4px;
      background: #f8fafc; display: flex; flex-direction: column; gap: 4px; align-items: stretch;
    }
    .img-card.is-cover { border-color: #0d9488; background: #f0fdfa; }
    .img-card img { width: 100%; height: 58px; object-fit: cover; border-radius: 6px; background: #e2e8f0; }
    .img-card-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; }
    .mini-btn {
      font-size: 10px; font-weight: 800; padding: 3px 4px; border-radius: 6px;
      border: 1px solid #cbd5e1; background: #fff; color: #334155; cursor: pointer;
    }
    .mini-btn:hover { background: #e2e8f0; }
    .mini-btn.active { background: #0d9488; color: #fff; border-color: #0d9488; }

    .chk-row { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; color: #334155; cursor: pointer; }
    .chk-row input { width: 15px; height: 15px; accent-color: #0d9488; }

    .status-box {
      padding: 8px 10px; border-radius: 10px; font-size: 12px; font-weight: 700;
      display: none; line-height: 1.4;
    }
    .status-box.show { display: block; }
    .status-box.ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .status-box.err { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
    .status-box.info { background: #e0f2fe; color: #075985; border: 1px solid #7dd3fc; }

    .ftr {
      padding: 10px 16px; border-top: 2px solid #e2e8f0; background: #f8fafc;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .ftr-link { font-size: 12px; font-weight: 800; color: #0d9488; text-decoration: none; }
    .ftr-link:hover { text-decoration: underline; }
    .hidden { display: none !important; }
  `;

  const styleEl = document.createElement('style');
  styleEl.textContent = STYLE_TEXT;
  shadow.appendChild(styleEl);

  // Build Shadow DOM elements safely without unescaped dynamic HTML
  const el = (tag, attrs = {}, text = '') => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'className') node.className = v;
      else if (k === 'type') node.type = v;
      else node.setAttribute(k, v);
    });
    if (text) node.textContent = text;
    return node;
  };

  // Floating button (hidden automatically on Laterano Notes itself to stay clean; Alt+S still works)
  const isOnNotePage = location.href.startsWith(NOTE_APP_URL);
  const fabBtn = el('button', { className: 'fab', type: 'button', title: 'Mở Laterano Notes Clipper (Alt+S)' });
  const fabDot = el('span', { className: 'fab-dot' });
  const fabLabel = el('span', {}, 'Lưu Note');
  fabBtn.append(fabDot, fabLabel);
  if (isOnNotePage || gmGet(STORAGE_KEYS.HIDE_FAB, false)) fabBtn.classList.add('hidden');

  const selPill = el('button', { className: 'sel-pill', type: 'button' }, '📌 Lưu vào Laterano Notes');
  const pickerOutline = el('div', { className: 'picker-outline' });
  const pickerHud = el('div', { className: 'picker-hud' });
  const pickerHudText = el('span', {}, '🎯 Bấm vào khối nội dung hoặc ảnh để lấy • ESC để xong');
  const pickerDoneBtn = el('button', { className: 'icon-btn', type: 'button' }, 'Xong (ESC)');
  pickerHud.append(pickerHudText, pickerDoneBtn);

  // Main Drawer
  const drawer = el('section', { className: 'drawer', role: 'dialog', 'aria-label': 'Laterano Notes Clipper' });

  const hdr = el('div', { className: 'hdr' });
  const hdrTitle = el('div', { className: 'hdr-title' });
  hdrTitle.append(el('span', { className: 'badge-brand' }, 'L'), el('span', {}, 'Laterano Notes Clipper'));
  const hdrActions = el('div', { className: 'hdr-actions' });
  const lockToggleBtn = el('button', { className: 'icon-btn hidden', type: 'button', title: 'Khóa lại & đăng xuất khỏi phiên này' }, '🔒 Khóa');
  const toggleFabBtn = el('button', { className: 'icon-btn', type: 'button', title: 'Ẩn/hiện nút nổi góc màn hình' }, '👁️ Nút');
  const closeBtn = el('button', { className: 'icon-btn', type: 'button', title: 'Đóng (Esc)' }, '✕');
  hdrActions.append(lockToggleBtn, toggleFabBtn, closeBtn);
  hdr.append(hdrTitle, hdrActions);

  const body = el('div', { className: 'body' });

  // 1) LOCKED AUTH SCREEN
  const lockCard = el('div', { className: 'lock-card' });
  const lockPassInput = el('input', { type: 'password', placeholder: 'Nhập mật khẩu Laterano Notes...', autocomplete: 'current-password' });
  const rememberChk = el('input', { type: 'checkbox' });
  rememberChk.checked = savedRemember;
  const rememberLbl = el('label', { className: 'chk-row' });
  rememberLbl.append(rememberChk, el('span', {}, 'Nhớ xác thực trong bộ nhớ bảo mật Tampermonkey'));
  const unlockBtn = el('button', { className: 'btn btn-accent', type: 'button' }, '🔓 Xác thực & Mở khóa');
  const lockMsg = el('div', { className: 'status-box' });
  lockCard.append(
    el('div', { className: 'lock-icon' }, '🔐'),
    el('h4', { className: 'lock-heading' }, 'Kho lưu trữ cá nhân đang khóa'),
    el('p', { className: 'lock-desc' }, 'Xác thực đúng mật khẩu máy chủ Laterano Notes để mở khóa tính năng lấy ảnh & đăng bài.'),
    lockPassInput,
    rememberLbl,
    unlockBtn,
    lockMsg
  );

  // 2) UNLOCKED COMPOSER SCREEN
  const composer = el('div', { className: 'hidden', style: 'display:flex;flex-direction:column;gap:10px;' });

  const grabBar = el('div', { className: 'grab-bar' });
  const grabSelBtn = el('button', { className: 'btn btn-soft', type: 'button', title: 'Lấy đoạn văn bản & ảnh đang bôi đen' }, '✂️ Bôi đen');
  const grabArticleBtn = el('button', { className: 'btn btn-soft', type: 'button', title: 'Trích xuất tự động nội dung bài viết chính' }, '📰 Bài viết');
  const grabPickBtn = el('button', { className: 'btn btn-soft', type: 'button', title: 'Click trực tiếp vào đoạn/ảnh trên trang để nhặt' }, '🎯 Chọn vùng');
  grabBar.append(grabSelBtn, grabArticleBtn, grabPickBtn);

  const titleInput = el('input', { type: 'text', placeholder: 'Tiêu đề ghi chú...' });
  const rowCat = el('div', { className: 'row-2' });
  const catSelect = el('select');
  const subSelect = el('select');
  const colCat = el('div');
  colCat.append(el('label', { className: 'lbl' }, 'Khu vực'), catSelect);
  const colSub = el('div');
  colSub.append(el('label', { className: 'lbl' }, 'Nhóm con'), subSelect);
  rowCat.append(colCat, colSub);

  const galleryWrap = el('div');
  const galleryHdr = el('div', { className: 'gallery-hdr' });
  const imgCountLbl = el('label', { className: 'lbl', style: 'margin:0;' }, 'Kho ảnh trên trang (0)');
  const uploadFileInput = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const pickFileBtn = el('button', { className: 'mini-btn', type: 'button' }, '+ Ảnh từ máy / Ctrl+V');
  galleryHdr.append(imgCountLbl, pickFileBtn, uploadFileInput);
  const galleryGrid = el('div', { className: 'gallery-grid' });
  galleryWrap.append(galleryHdr, galleryGrid);

  const contentArea = el('textarea', { placeholder: 'Nội dung Markdown (có thể dán Ctrl+V ảnh chụp màn hình trực tiếp vào khung này)...' });

  const rowMeta = el('div', { className: 'row-2' });
  const tagsInput = el('input', { type: 'text', placeholder: 'web-clip, tài liệu' });
  const colTags = el('div');
  colTags.append(el('label', { className: 'lbl' }, 'Thẻ (cách bởi dấu phẩy)'), tagsInput);
  const clearCoverBtn = el('button', { className: 'btn btn-soft', type: 'button', style: 'align-self:end;' }, '🧹 Xóa bìa');
  rowMeta.append(colTags, clearCoverBtn);

  const uploadImgChk = el('input', { type: 'checkbox' });
  uploadImgChk.checked = gmGet(STORAGE_KEYS.UPLOAD_IMAGES, true);
  const uploadImgLbl = el('label', { className: 'chk-row' });
  uploadImgLbl.append(uploadImgChk, el('span', {}, 'Tải ảnh lên Cloud / ImgBB (tránh link web nguồn bị hỏng sau này)'));

  const citeChk = el('input', { type: 'checkbox' });
  citeChk.checked = true;
  const citeLbl = el('label', { className: 'chk-row' });
  citeLbl.append(citeChk, el('span', {}, 'Tự động đính kèm liên kết nguồn trang web'));

  const publicChk = el('input', { type: 'checkbox' });
  publicChk.checked = false; // Mặc định RIÊNG TƯ theo yêu cầu lưu trữ cá nhân
  const publicLbl = el('label', { className: 'chk-row' });
  publicLbl.append(publicChk, el('span', {}, 'Cho phép hiển thị công khai (bỏ tích = chỉ cá nhân khi mở khóa)'));

  const statusBox = el('div', { className: 'status-box' });

  const titleWrap = el('div');
  titleWrap.append(el('label', { className: 'lbl' }, 'Tiêu đề'), titleInput);
  const contentWrap = el('div');
  contentWrap.append(el('label', { className: 'lbl' }, 'Nội dung (Markdown)'), contentArea);

  composer.append(grabBar, titleWrap, rowCat, galleryWrap, contentWrap, rowMeta, uploadImgLbl, citeLbl, publicLbl, statusBox);
  body.append(lockCard, composer);

  const ftr = el('div', { className: 'ftr' });
  const openAppLink = el('a', { className: 'ftr-link', href: NOTE_APP_URL, target: '_blank', rel: 'noopener noreferrer' }, '↗ Mở Laterano Notes');
  const publishBtn = el('button', { className: 'btn btn-accent hidden', type: 'button' }, '🚀 Đăng lên Laterano Notes');
  ftr.append(openAppLink, publishBtn);

  drawer.append(hdr, body, ftr);
  shadow.append(fabBtn, selPill, pickerOutline, pickerHud, drawer);
  document.documentElement.appendChild(hostEl);

  // --- UI HELPERS ---
  function showStatus(box, msg, type = 'info') {
    box.textContent = msg;
    box.className = `status-box show ${type}`;
  }

  function clearStatus(box) {
    box.textContent = '';
    box.className = 'status-box';
  }

  function renderCategoryDropdowns() {
    const cats = state.categories.length
      ? state.categories
      : [{ name: 'Note hay', subs: [] }];
    const savedCat = gmGet(STORAGE_KEYS.LAST_CATEGORY, '');
    const savedSub = gmGet(STORAGE_KEYS.LAST_SUBCATEGORY, '');

    catSelect.replaceChildren();
    cats.forEach(c => {
      const opt = el('option', { value: c.name }, c.name);
      catSelect.appendChild(opt);
    });
    if (savedCat && cats.some(c => c.name === savedCat)) {
      catSelect.value = savedCat;
    }

    const syncSubs = () => {
      const curCat = cats.find(c => c.name === catSelect.value);
      const subs = (curCat && Array.isArray(curCat.subs)) ? curCat.subs : [];
      subSelect.replaceChildren();
      subSelect.appendChild(el('option', { value: '' }, '(Không chọn nhóm con)'));
      subs.forEach(s => subSelect.appendChild(el('option', { value: s }, s)));
      if (savedSub && subs.includes(savedSub)) subSelect.value = savedSub;
    };
    catSelect.onchange = () => {
      gmSet(STORAGE_KEYS.LAST_CATEGORY, catSelect.value);
      syncSubs();
    };
    subSelect.onchange = () => gmSet(STORAGE_KEYS.LAST_SUBCATEGORY, subSelect.value);
    syncSubs();
  }

  function insertAtCursor(textarea, snippet) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n\n' : '';
    textarea.value = before + prefix + snippet + suffix + after;
    const caret = (before + prefix + snippet).length;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
  }

  function renderGallery() {
    imgCountLbl.textContent = `Kho ảnh (${state.pageImages.length}${state.selectedCoverUrl ? ' • Đã chọn bìa' : ''})`;
    galleryGrid.replaceChildren();
    if (!state.pageImages.length) {
      galleryGrid.appendChild(el('div', { style: 'font-size:12px;color:#64748b;padding:8px 0;' }, 'Chưa phát hiện ảnh phù hợp. Dùng "🎯 Chọn vùng" hoặc dán Ctrl+V ảnh.'));
      return;
    }

    state.pageImages.forEach(item => {
      const card = el('div', { className: 'img-card' + (state.selectedCoverUrl === item.url ? ' is-cover' : '') });
      const thumb = el('img', { alt: item.alt || 'Preview' });
      thumb.src = item.previewUrl || item.url;
      const btns = el('div', { className: 'img-card-btns' });
      const coverBtn = el('button', {
        type: 'button',
        className: 'mini-btn' + (state.selectedCoverUrl === item.url ? ' active' : ''),
        title: 'Đặt làm ảnh bìa ghi chú'
      }, state.selectedCoverUrl === item.url ? '★ Bìa' : '☆ Bìa');
      coverBtn.addEventListener('click', () => {
        state.selectedCoverUrl = state.selectedCoverUrl === item.url ? '' : item.url;
        renderGallery();
      });

      const insertBtn = el('button', { type: 'button', className: 'mini-btn', title: 'Chèn ảnh vào nội dung Markdown' }, '+ Chèn');
      insertBtn.addEventListener('click', () => {
        insertAtCursor(contentArea, `![${(item.alt || 'Hình ảnh').replace(/[\[\]]/g, '')}](${item.url})`);
      });

      btns.append(coverBtn, insertBtn);
      card.append(thumb, btns);
      galleryGrid.appendChild(card);
    });
  }

  function applyUnlockUi(unlocked) {
    state.isUnlocked = unlocked;
    fabDot.classList.toggle('unlocked', unlocked);
    lockCard.classList.toggle('hidden', unlocked);
    composer.classList.toggle('hidden', !unlocked);
    publishBtn.classList.toggle('hidden', !unlocked);
    lockToggleBtn.classList.toggle('hidden', !unlocked);
    if (!unlocked) {
      state.authPass = '';
      clearStatus(statusBox);
    }
  }

  async function lockSession(notify = true) {
    gmDel(STORAGE_KEYS.AUTH_TOKEN);
    applyUnlockUi(false);
    lockPassInput.value = '';
    if (notify) showStatus(lockMsg, 'Đã khóa phiên làm việc an toàn.', 'info');
  }

  async function performUnlock(pass, saveToken) {
    if (state.isVerifying) return false;
    state.isVerifying = true;
    unlockBtn.disabled = true;
    unlockBtn.textContent = 'Đang xác thực...';
    clearStatus(lockMsg);

    try {
      const check = await verifyAuthPassword(pass);
      if (!check.ok) {
        gmDel(STORAGE_KEYS.AUTH_TOKEN);
        applyUnlockUi(false);
        showStatus(lockMsg, check.error || 'Xác thực thất bại', 'err');
        return false;
      }
      state.authPass = pass;
      gmSet(STORAGE_KEYS.REMEMBER_AUTH, Boolean(saveToken));
      if (saveToken) gmSet(STORAGE_KEYS.AUTH_TOKEN, pass);
      else gmDel(STORAGE_KEYS.AUTH_TOKEN);

      applyUnlockUi(true);
      try {
        state.categories = await fetchLiveCategories();
      } catch (_) {}
      renderCategoryDropdowns();
      return true;
    } catch (err) {
      showStatus(lockMsg, err.message || 'Không kết nối được máy chủ', 'err');
      return false;
    } finally {
      state.isVerifying = false;
      unlockBtn.disabled = false;
      unlockBtn.textContent = '🔓 Xác thực & Mở khóa';
    }
  }

  // --- GRABBING FLOW ---
  function captureCurrentContext(mode = 'auto') {
    if (!titleInput.value.trim()) {
      const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
      const h1 = document.querySelector('h1')?.textContent;
      titleInput.value = cleanText(ogTitle || h1 || document.title || location.hostname).trim().slice(0, 180);
    }
    if (!tagsInput.value.trim()) {
      tagsInput.value = `web-clip, ${location.hostname.replace(/^www\./, '')}`;
    }

    const scanned = scanPageImages(document, location.href);
    const mergedMap = new Map();
    [...state.pageImages, ...scanned].forEach(img => {
      if (img && img.url && !mergedMap.has(img.url)) mergedMap.set(img.url, img);
    });
    state.pageImages = Array.from(mergedMap.values());

    if (mode === 'selection') {
      if (state.lastSelectionMd) {
        contentArea.value = state.lastSelectionMd;
        state.lastSelectionMd = '';
      }
    } else if (mode === 'article' || (mode === 'auto' && !contentArea.value.trim())) {
      const sel = window.getSelection();
      const activeSelText = sel && !sel.isCollapsed ? sel.toString().trim() : '';
      if (mode === 'auto' && activeSelText.length >= 8) {
        const wrap = document.createElement('div');
        wrap.appendChild(sel.getRangeAt(0).cloneContents());
        const { markdown, images } = domToMarkdown(wrap, location.href);
        images.forEach(img => { if (!mergedMap.has(img.url)) mergedMap.set(img.url, { url: img.url, alt: img.alt }); });
        state.pageImages = Array.from(mergedMap.values());
        contentArea.value = markdown || activeSelText;
      } else {
        const art = extractArticleElement(document);
        const clone = art.cloneNode(true);
        if (clone.querySelectorAll) {
          clone.querySelectorAll('nav, aside, footer, .nav, .sidebar, .advertisement, .ads').forEach(n => n.remove());
        }
        const { markdown, images } = domToMarkdown(clone, location.href);
        images.forEach(img => {
          if (!mergedMap.has(img.url)) {
            mergedMap.set(img.url, { url: img.url, alt: img.alt });
          }
        });
        state.pageImages = Array.from(mergedMap.values());
        if (mode === 'article' || !contentArea.value.trim()) {
          contentArea.value = markdown;
        }
      }
    }

    if (!state.selectedCoverUrl && state.pageImages.length > 0) {
      state.selectedCoverUrl = state.pageImages[0].url;
    }
    renderGallery();
  }

  async function openDrawer(mode = 'auto') {
    selPill.classList.remove('show');
    state.isOpen = true;
    drawer.classList.add('open');

    if (!state.isUnlocked && storedPass && !state.authPass && gmGet(STORAGE_KEYS.REMEMBER_AUTH, true)) {
      const currentStored = gmGet(STORAGE_KEYS.AUTH_TOKEN, '');
      if (currentStored) {
        await performUnlock(currentStored, true);
      }
    }
    if (!state.isUnlocked) {
      setTimeout(() => lockPassInput.focus(), 40);
      return;
    }
    captureCurrentContext(mode);
  }

  function closeDrawer() {
    state.isOpen = false;
    drawer.classList.remove('open');
  }

  // --- VISUAL ELEMENT PICKER ---
  function startPicker() {
    if (!state.isUnlocked) {
      openDrawer('auto');
      return;
    }
    state.isPickerActive = true;
    drawer.classList.remove('open');
    pickerHud.classList.add('show');
    showStatus(statusBox, '', 'info');
    clearStatus(statusBox);
  }

  function stopPicker(reopen = true) {
    state.isPickerActive = false;
    pickerHud.classList.remove('show');
    pickerOutline.classList.remove('show');
    if (reopen) {
      drawer.classList.add('open');
      state.isOpen = true;
      renderGallery();
    }
  }

  document.addEventListener('mousemove', (e) => {
    if (!state.isPickerActive) return;
    if (e.target === hostEl) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target === hostEl || target === document.documentElement || target === document.body) {
      pickerOutline.classList.remove('show');
      return;
    }
    const r = target.getBoundingClientRect();
    pickerOutline.style.left = `${Math.max(0, r.left)}px`;
    pickerOutline.style.top = `${Math.max(0, r.top)}px`;
    pickerOutline.style.width = `${Math.max(0, r.width)}px`;
    pickerOutline.style.height = `${Math.max(0, r.height)}px`;
    pickerOutline.classList.add('show');
  }, true);

  document.addEventListener('click', (e) => {
    if (!state.isPickerActive) return;
    if (e.target === hostEl) return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.target;
    if (target.tagName === 'IMG') {
      const url = resolveImgUrl(target, location.href);
      if (url) {
        const alt = cleanText(target.getAttribute('alt') || 'Ảnh đã chọn').trim();
        if (!state.pageImages.some(i => i.url === url)) {
          state.pageImages.unshift({ url, alt });
        }
        state.selectedCoverUrl = state.selectedCoverUrl || url;
        insertAtCursor(contentArea, `![${alt.replace(/[\[\]]/g, '')}](${url})`);
        pickerHudText.textContent = '✓ Đã thêm ảnh! Chọn tiếp hoặc nhấn ESC để quay lại';
      }
      return;
    }

    // Check CSS background-image on empty visual containers
    const bg = getComputedStyle(target).backgroundImage;
    if (bg && bg.startsWith('url(') && !(target.textContent || '').trim()) {
      const rawBg = bg.slice(4, -1).replace(/^["']|["']$/g, '');
      const safeBg = sanitizeHttpUrl(rawBg, location.href);
      if (safeBg) {
        if (!state.pageImages.some(i => i.url === safeBg)) {
          state.pageImages.unshift({ url: safeBg, alt: 'Ảnh nền đã chọn' });
        }
        state.selectedCoverUrl = state.selectedCoverUrl || safeBg;
        insertAtCursor(contentArea, `![Ảnh đã chọn](${safeBg})`);
        pickerHudText.textContent = '✓ Đã thêm ảnh nền! Chọn tiếp hoặc nhấn ESC';
        return;
      }
    }

    const { markdown, images } = domToMarkdown(target, location.href);
    images.forEach(img => {
      if (!state.pageImages.some(i => i.url === img.url)) state.pageImages.push(img);
    });
    if (markdown) {
      insertAtCursor(contentArea, markdown);
      pickerHudText.textContent = '✓ Đã thêm khối nội dung! Chọn tiếp hoặc nhấn ESC';
    }
  }, true);

  // --- QUICK SELECTION BUBBLE ---
  document.addEventListener('mouseup', (e) => {
    if (state.isPickerActive || e.target === hostEl) return;
    if (gmGet(STORAGE_KEYS.HIDE_SELECTION_PILL, false) || isOnNotePage) return;
    const active = document.activeElement;
    if (active && (/^(INPUT|TEXTAREA)$/.test(active.tagName) || active.isContentEditable)) return;

    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        selPill.classList.remove('show');
        return;
      }
      const txt = sel.toString().trim();
      if (txt.length < 8) {
        selPill.classList.remove('show');
        return;
      }
      const range = sel.getRangeAt(0);
      const wrap = document.createElement('div');
      wrap.appendChild(range.cloneContents());
      const { markdown, images } = domToMarkdown(wrap, location.href);
      state.lastSelectionText = txt;
      state.lastSelectionMd = markdown || txt;
      images.forEach(img => {
        if (!state.pageImages.some(i => i.url === img.url)) state.pageImages.unshift(img);
      });

      const rect = range.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 210, Math.max(12, rect.left + rect.width / 2 - 90));
      const top = rect.bottom + 8 < window.innerHeight - 48 ? rect.bottom + 8 : Math.max(12, rect.top - 42);
      selPill.style.left = `${left}px`;
      selPill.style.top = `${top}px`;
      selPill.classList.add('show');
    }, 10);
  });

  // --- CLIPBOARD IMAGE PASTE & LOCAL FILE ADD ---
  async function attachLocalBlob(blob, altLabel = 'Ảnh dán') {
    const ext = guessExtFromMime(blob.type);
    const fileName = `clip-${Date.now()}.${ext}`;
    const localObjUrl = URL.createObjectURL(blob);
    const tempKey = `local-clip://${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    state.pageImages.unshift({
      url: tempKey,
      previewUrl: localObjUrl,
      alt: altLabel,
      localBlob: blob,
      fileName
    });
    if (!state.selectedCoverUrl) state.selectedCoverUrl = tempKey;
    insertAtCursor(contentArea, `![${altLabel}](${tempKey})`);
    renderGallery();
  }

  drawer.addEventListener('paste', async (e) => {
    if (!state.isUnlocked || !e.clipboardData) return;
    const items = Array.from(e.clipboardData.items || []);
    const imgItem = items.find(i => i.kind === 'file' && i.type && i.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    await attachLocalBlob(blob, 'Ảnh chụp màn hình');
    showStatus(statusBox, 'Đã dán ảnh vào danh sách chờ tải lên Cloud!', 'info');
  });

  uploadFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file && file.type.startsWith('image/')) {
      await attachLocalBlob(file, file.name.replace(/\.[^.]+$/, ''));
    }
    uploadFileInput.value = '';
  });

  // --- PUBLISH FLOW WITH STRICT AUTH GUARD ---
  async function publishNote() {
    if (state.isPublishing) return;
    if (!state.isUnlocked || !state.authPass) {
      applyUnlockUi(false);
      showStatus(lockMsg, 'Bạn cần xác thực mật khẩu trước khi đăng!', 'err');
      return;
    }

    const title = titleInput.value.trim();
    let finalMd = contentArea.value.trim();
    if (!title || !finalMd) {
      showStatus(statusBox, 'Vui lòng nhập đầy đủ Tiêu đề và Nội dung ghi chú!', 'err');
      return;
    }

    state.isPublishing = true;
    publishBtn.disabled = true;
    publishBtn.textContent = '⏳ Đang xử lý & lưu...';

    try {
      const shouldUploadExternal = uploadImgChk.checked;
      gmSet(STORAGE_KEYS.UPLOAD_IMAGES, shouldUploadExternal);

      // Collect all URLs needing upload: cover + images embedded in Markdown
      const urlsInMd = [];
      const mdImgRegex = /!\[[^\]]*\]\(([^)\s]+)\)/g;
      let match;
      while ((match = mdImgRegex.exec(finalMd)) !== null) {
        if (!urlsInMd.includes(match[1])) urlsInMd.push(match[1]);
      }
      if (state.selectedCoverUrl && !urlsInMd.includes(state.selectedCoverUrl)) {
        urlsInMd.unshift(state.selectedCoverUrl);
      }

      const uploadedMap = new Map(); // rawUrl -> { url, fileName, fileType, fileSize }
      let uploadedCount = 0;

      for (const rawUrl of urlsInMd) {
        const entry = state.pageImages.find(i => i.url === rawUrl);
        const mustUpload = Boolean((entry && entry.localBlob) || rawUrl.startsWith('local-clip://') || rawUrl.startsWith('data:image/') || shouldUploadExternal);
        if (!mustUpload) continue;
        // Skip already-hosted URLs on our own servers
        if (/^https:\/\/(?:i\.ibb\.co|luuhihi\.ngxuanhai123\.workers\.dev)\//i.test(rawUrl)) continue;

        showStatus(statusBox, `Đang tải ảnh lên Cloud (${uploadedCount + 1}/${urlsInMd.length})...`, 'info');
        try {
          const blob = (entry && entry.localBlob) ? entry.localBlob : await fetchBinaryBlob(rawUrl);
          const uploaded = await uploadBlobToNoteServer(blob, state.authPass, entry && entry.fileName ? entry.fileName : '');
          uploadedMap.set(rawUrl, uploaded);
          uploadedCount++;
        } catch (imgErr) {
          if (imgErr && imgErr.status === 401) throw imgErr;
          console.warn('[Laterano Clipper] Upload image fallback to source URL:', rawUrl, imgErr);
          if (rawUrl.startsWith('local-clip://')) {
            throw new Error(`Không thể tải ảnh dán lên máy chủ: ${imgErr.message}`);
          }
        }
      }

      // Rewrite image references in Markdown and cover
      uploadedMap.forEach((uploaded, oldUrl) => {
        finalMd = finalMd.split(`](${oldUrl})`).join(`](${uploaded.url})`);
      });

      if (citeChk.checked && location.href && !finalMd.includes(location.href)) {
        const safePage = sanitizeHttpUrl(location.href);
        if (safePage) {
          finalMd += `\n\n---\n> Nguồn: [${cleanText(document.title || safePage).replace(/[\[\]]/g, '')}](${safePage})`;
        }
      }

      let coverMeta = null;
      if (state.selectedCoverUrl) {
        if (uploadedMap.has(state.selectedCoverUrl)) {
          coverMeta = uploadedMap.get(state.selectedCoverUrl);
        } else if (!state.selectedCoverUrl.startsWith('local-clip://')) {
          coverMeta = {
            url: state.selectedCoverUrl,
            fileName: 'clipped-image.jpg',
            fileType: 'image/jpeg',
            fileSize: null
          };
        }
      }

      const noteData = buildNotePayload({
        title,
        category: catSelect.value,
        subCategory: subSelect.value,
        content: finalMd,
        cover: coverMeta,
        isPublic: publicChk.checked,
        tags: tagsInput.value
      });

      await postNoteToServer(noteData, state.authPass);
      showStatus(statusBox, `✅ Đã lưu vào Laterano Notes (${uploadedCount} ảnh đã đồng bộ Cloud)!`, 'ok');
    } catch (err) {
      if (err && err.status === 401) {
        await lockSession(false);
        showStatus(lockMsg, 'Phiên xác thực không hợp lệ hoặc mật khẩu đã thay đổi. Vui lòng nhập lại.', 'err');
      } else {
        showStatus(statusBox, err.message || 'Lỗi khi lưu ghi chú', 'err');
      }
    } finally {
      state.isPublishing = false;
      publishBtn.disabled = false;
      publishBtn.textContent = '🚀 Đăng lên Laterano Notes';
    }
  }

  // --- EVENT WIRING ---
  fabBtn.addEventListener('click', () => openDrawer('auto'));
  selPill.addEventListener('click', () => openDrawer('selection'));
  closeBtn.addEventListener('click', closeDrawer);
  lockToggleBtn.addEventListener('click', () => lockSession(true));
  toggleFabBtn.addEventListener('click', () => {
    const nextHidden = !fabBtn.classList.contains('hidden');
    fabBtn.classList.toggle('hidden', nextHidden);
    gmSet(STORAGE_KEYS.HIDE_FAB, nextHidden);
    showStatus(state.isUnlocked ? statusBox : lockMsg, nextHidden ? 'Đã ẩn nút nổi (vẫn mở nhanh bằng Alt+S).' : 'Đã bật lại nút nổi góc màn hình.', 'info');
  });

  unlockBtn.addEventListener('click', () => performUnlock(lockPassInput.value, rememberChk.checked));
  lockPassInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      performUnlock(lockPassInput.value, rememberChk.checked);
    }
  });

  grabSelBtn.addEventListener('click', () => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
      const wrap = document.createElement('div');
      wrap.appendChild(sel.getRangeAt(0).cloneContents());
      const { markdown, images } = domToMarkdown(wrap, location.href);
      state.lastSelectionMd = markdown || sel.toString().trim();
      images.forEach(img => {
        if (!state.pageImages.some(i => i.url === img.url)) state.pageImages.unshift(img);
      });
    }
    if (!state.lastSelectionMd) {
      showStatus(statusBox, 'Hãy bôi đen đoạn văn bản trên trang trước khi bấm "✂️ Bôi đen".', 'info');
      return;
    }
    contentArea.value = state.lastSelectionMd;
    renderGallery();
    clearStatus(statusBox);
  });

  grabArticleBtn.addEventListener('click', () => {
    contentArea.value = '';
    captureCurrentContext('article');
    showStatus(statusBox, 'Đã trích xuất nội dung bài viết chính!', 'ok');
  });

  grabPickBtn.addEventListener('click', startPicker);
  pickerDoneBtn.addEventListener('click', () => stopPicker(true));
  pickFileBtn.addEventListener('click', () => uploadFileInput.click());
  uploadImgChk.addEventListener('change', () => gmSet(STORAGE_KEYS.UPLOAD_IMAGES, uploadImgChk.checked));
  clearCoverBtn.addEventListener('click', () => {
    state.selectedCoverUrl = '';
    renderGallery();
  });
  publishBtn.addEventListener('click', publishNote);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.isPickerActive) { stopPicker(true); return; }
      if (state.isOpen) { closeDrawer(); return; }
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.isOpen) closeDrawer();
      else openDrawer('auto');
    }
  });

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('📌 Mở Laterano Notes Clipper (Alt+S)', () => openDrawer('auto'));
    GM_registerMenuCommand('🎯 Chọn vùng / ảnh trên trang', startPicker);
    GM_registerMenuCommand('👁️ Hiện lại nút nổi góc màn hình', () => {
      gmSet(STORAGE_KEYS.HIDE_FAB, false);
      fabBtn.classList.remove('hidden');
      openDrawer('auto');
    });
    GM_registerMenuCommand('🔒 Khóa & Xóa phiên Laterano Notes', () => lockSession(true));
  }
})();
