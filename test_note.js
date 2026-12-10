/**
 * TEST SUITE: HiHi Note (note)
 * Kiểm thử toàn diện chức năng & bảo mật
 */

const fs = require('fs');
const path = require('path');

const results = [];
function recordResult(name, passed, details) {
  results.push({ name, passed, details });
  const mark = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${mark} | ${name}`);
  if (details) console.log(`   └─ ${details}`);
}

async function runTests() {
  console.log('====================================================');
  console.log('🧪 BẮT ĐẦU KIỂM THỬ DỰ ÁN: note (HiHi Note)');
  console.log('====================================================\n');

  const dir = __dirname;
  const indexPath = path.join(dir, 'index.html');
  const swPath = path.join(dir, 'sw.js');

  // TEST 1: Cấu trúc file
  try {
    const hasIndex = fs.existsSync(indexPath);
    const hasSw = fs.existsSync(swPath);
    recordResult('1. Cấu trúc file cơ bản', hasIndex && hasSw, `index.html: ${hasIndex}, sw.js: ${hasSw}`);
  } catch (e) {
    recordResult('1. Cấu trúc file cơ bản', false, e.message);
  }

  const html = fs.readFileSync(indexPath, 'utf8');

  // TEST 2: Kiểm tra lỗi escape literal \n trong HTML
  try {
    const hasLiteralSlashN = html.includes('</a>\\n');
    const passed = !hasLiteralSlashN;
    recordResult('2. Kiểm tra lỗi escape literal \\n trong HTML', passed, passed ? 'HTML sạch sẽ, không có lỗi chuỗi escape' : 'Phát hiện literal "\\n" trong mã HTML');
  } catch (e) {
    recordResult('2. Kiểm tra lỗi escape literal \\n trong HTML', false, e.message);
  }

  // TEST 3: Bảo mật liên kết ngoài target="_blank"
  try {
    const lines = html.split('\n');
    const violations = [];
    lines.forEach((l, idx) => {
      if (l.includes('target="_blank"') && !l.includes('noopener')) {
        violations.push(`Dòng ${idx+1}: ${l.trim()}`);
      }
    });
    const passed = violations.length === 0;
    recordResult('3. Bảo mật thẻ liên kết ngoài (target="_blank" rel="noopener noreferrer")', passed, passed ? 'Tất cả liên kết ngoài an toàn' : `Phát hiện ${violations.length} liên kết thiếu rel="noopener"`);
  } catch (e) {
    recordResult('3. Bảo mật thẻ liên kết ngoài', false, e.message);
  }

  // TEST 4: Kiểm tra kết nối Cloudflare Storage (/data)
  try {
    const t0 = Date.now();
    const res = await fetch('https://luuhihi.ngxuanhai123.workers.dev/data');
    const lat = Date.now() - t0;
    const data = await res.json();
    const passed = res.status === 200 && Array.isArray(data.notes);
    recordResult('4. Kết nối Cloudflare Storage (/data)', passed, `Status: ${res.status}, Latency: ${lat}ms, Notes count: ${data.notes?.length || 0}`);
  } catch (e) {
    recordResult('4. Kết nối Cloudflare Storage (/data)', false, e.message);
  }

  // TEST 5: Kiểm tra parser & bảo mật liên kết Google Drive / OneDrive / Dropbox / Office
  try {
    const vm = require('vm');
    const fnStart = html.indexOf('function escapeHtmlNote(');
    const fnEnd = html.indexOf('window.sanitizeSafeUrl = sanitizeSafeUrl;');
    const snippet = html.slice(fnStart, fnEnd) + '\nwindow.parseCloudDriveLink = parseCloudDriveLink;\nwindow.sanitizePreviewIframeUrl = sanitizePreviewIframeUrl;\nwindow.sanitizeSafeUrl = sanitizeSafeUrl;';
    const ctx = {
      URL,
      window: { location: { origin: 'https://ngxuanhai123.github.io' } },
      decodeURIComponent
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(snippet, ctx);

    const pGdriveFile = ctx.parseCloudDriveLink('https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWx/view?usp=sharing');
    const pGdriveFolder = ctx.parseCloudDriveLink('https://drive.google.com/drive/folders/1AbC_dEfGhIjKlMnOpQrStUvWx?usp=sharing');
    const pGdocs = ctx.parseCloudDriveLink('https://docs.google.com/document/d/1AbC_dEfGhIjKlMnOpQrStUvWx/edit');
    const pOneDriveEmbed = ctx.parseCloudDriveLink('https://onedrive.live.com/embed?cid=ABC123&resid=ABC123!456&authkey=!XYZ');
    const pOneDriveRedir = ctx.parseCloudDriveLink('https://onedrive.live.com/redir?resid=ABC123!456&authkey=!XYZ');
    const pOneDriveShort = ctx.parseCloudDriveLink('https://1drv.ms/b/s!AkTestLink123');
    const pDropboxPdf = ctx.parseCloudDriveLink('https://www.dropbox.com/s/test123/TaiLieu.pdf?dl=0');
    const pServerPdf = ctx.parseCloudDriveLink('https://luuhihi.ngxuanhai123.workers.dev/file/f_1234567890abcdef', { fileType: 'application/pdf', fileName: 'GiaoTrinh.pdf' });

    // Security spoofing & XSS checks
    const pSpoofGdrive = ctx.parseCloudDriveLink('https://drive.google.com.evil.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWx/view');
    const pJavascript = ctx.parseCloudDriveLink('javascript:alert(1)');
    const iframeSpoof = ctx.sanitizePreviewIframeUrl('https://drive.google.com.evil.com/file/d/123/preview');
    const iframeHttp = ctx.sanitizePreviewIframeUrl('http://drive.google.com/file/d/123/preview');
    const iframeSameOriginBlocked = ctx.sanitizePreviewIframeUrl('https://ngxuanhai123.github.io/note/index.html');
    const iframeUntrustedPdfBlocked = ctx.sanitizePreviewIframeUrl('https://evil.example.com/payload.pdf');
    const iframeServerPdf = ctx.sanitizePreviewIframeUrl('https://luuhihi.ngxuanhai123.workers.dev/file/f_1234567890abcdef');
    const iframeGdrive = ctx.sanitizePreviewIframeUrl(pGdriveFile.previewUrl);

    const passed =
      pGdriveFile.valid && pGdriveFile.provider === 'gdrive' && pGdriveFile.canEmbed && pGdriveFile.previewUrl === 'https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWx/preview' &&
      pGdriveFolder.valid && pGdriveFolder.canEmbed && pGdriveFolder.previewUrl === 'https://drive.google.com/embeddedfolderview?id=1AbC_dEfGhIjKlMnOpQrStUvWx#list' &&
      pGdocs.valid && pGdocs.previewUrl === 'https://docs.google.com/document/d/1AbC_dEfGhIjKlMnOpQrStUvWx/preview' &&
      pOneDriveEmbed.valid && pOneDriveEmbed.provider === 'onedrive' && pOneDriveEmbed.canEmbed && pOneDriveEmbed.previewUrl.startsWith('https://onedrive.live.com/embed?') &&
      pOneDriveRedir.valid && pOneDriveRedir.canEmbed && pOneDriveRedir.previewUrl.startsWith('https://onedrive.live.com/embed?') &&
      pOneDriveShort.valid && !pOneDriveShort.canEmbed && pOneDriveShort.embedNote.includes('1drv.ms') &&
      pDropboxPdf.valid && pDropboxPdf.mediaKind === 'pdf' && pDropboxPdf.canonicalUrl.includes('raw=1') &&
      pServerPdf.valid && !pServerPdf.isCloud && pServerPdf.canEmbed && pServerPdf.mediaKind === 'pdf' &&
      pSpoofGdrive.provider !== 'gdrive' && !pSpoofGdrive.canEmbed &&
      !pJavascript.valid &&
      iframeSpoof === '' &&
      iframeHttp === '' &&
      iframeSameOriginBlocked === '' &&
      iframeUntrustedPdfBlocked === '' &&
      iframeServerPdf === 'https://luuhihi.ngxuanhai123.workers.dev/file/f_1234567890abcdef' &&
      iframeGdrive === 'https://drive.google.com/file/d/1AbC_dEfGhIjKlMnOpQrStUvWx/preview';

    recordResult('5. Cloud Drive Link Parser & Iframe Origin Security', passed, passed ? 'Google Drive, Docs, OneDrive, Dropbox, Server PDF & chống giả mạo domain đều chuẩn' : 'Một hoặc nhiều case parser/security bị lỗi');
  } catch (e) {
    recordResult('5. Cloud Drive Link Parser & Iframe Origin Security', false, e.message);
  }

  // TEST 6: Kiểm tra UI đính kèm Link Drive & Preview trong Reader/Editor
  try {
    const hasLinkTab = html.includes('id="cloudLinkInput"') && html.includes('applyDriveLink');
    const hasSandboxedViewer = html.includes('sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-downloads"');
    const hasPreviewToggle = html.includes('showReaderPreview = !showReaderPreview');
    const passed = hasLinkTab && hasSandboxedViewer && hasPreviewToggle;
    recordResult('6. Giao diện lưu Link Drive & khung xem trước an toàn', passed, `linkInput: ${hasLinkTab}, sandboxIframe: ${hasSandboxedViewer}, toggle: ${hasPreviewToggle}`);
  } catch (e) {
    recordResult('6. Giao diện lưu Link Drive & khung xem trước an toàn', false, e.message);
  }

  // TEST 7: Kiểm tra Laterano Notes Clipper Userscript (cú pháp, bảo mật Shadow DOM + xác thực, Markdown & Payload)
  try {
    const clipperPath = path.join(dir, 'laterano-note-clipper.user.js');
    const clipperCode = fs.readFileSync(clipperPath, 'utf8');
    const hasMeta = clipperCode.includes('// ==UserScript==') &&
      clipperCode.includes('@connect      luuhihi.ngxuanhai123.workers.dev') &&
      clipperCode.includes("attachShadow({ mode: 'closed' })");
    const hasInstallBtn = html.includes('laterano-note-clipper.user.js');

    const clipper = require(clipperPath);
    const blockedJs = clipper.sanitizeHttpUrl('javascript:alert(1)');
    const blockedSvg = clipper.sanitizeHttpUrl('data:image/svg+xml;base64,PHN2Zz4=');
    const bestSrc = clipper.pickBestSrcFromSrcset('https://cdn.example.com/sm.jpg 400w, https://cdn.example.com/lg.jpg 1600w', 'https://example.com/post');

    // Minimal DOM node graph to verify domToMarkdown & XSS tag stripping
    const mockNode = {
      nodeType: 1, tagName: 'ARTICLE', getAttribute: () => null, childNodes: [
        { nodeType: 1, tagName: 'H2', getAttribute: () => null, childNodes: [{ nodeType: 3, nodeValue: 'Tiêu đề bài viết' }] },
        { nodeType: 1, tagName: 'SCRIPT', getAttribute: () => null, childNodes: [{ nodeType: 3, nodeValue: 'alert(1)' }] },
        { nodeType: 1, tagName: 'P', getAttribute: () => null, childNodes: [
          { nodeType: 3, nodeValue: 'Đoạn văn với ' },
          { nodeType: 1, tagName: 'A', getAttribute: (k) => k === 'href' ? '/doc/1' : null, childNodes: [{ nodeType: 3, nodeValue: 'liên kết' }] }
        ]},
        { nodeType: 1, tagName: 'IMG', getAttribute: (k) => ({ src: '/img/hero.webp', alt: 'Ảnh minh họa' }[k] || null), childNodes: [] }
      ]
    };
    const mdRes = clipper.domToMarkdown(mockNode, 'https://example.com/news');
    const emptyAuth = await clipper.verifyAuthPassword('');
    const wrongAuth = await clipper.verifyAuthPassword('__invalid_clipper_pw__');
    let blockedUnauthSave = false;
    try {
      await clipper.postNoteToServer({ id: 'test', title: 'T', content: 'C' }, '');
    } catch (e) {
      blockedUnauthSave = e.status === 401;
    }
    const payload = clipper.buildNotePayload({
      title: 'Bài test',
      category: 'Note hay',
      content: mdRes.markdown,
      cover: { url: 'https://i.ibb.co/test/cover.jpg', fileName: 'cover.jpg', fileType: 'image/jpeg', fileSize: 1024 },
      isPublic: false,
      tags: 'web-clip, example'
    });

    const passed =
      hasMeta &&
      hasInstallBtn &&
      blockedJs === '' &&
      blockedSvg === '' &&
      bestSrc === 'https://cdn.example.com/lg.jpg' &&
      mdRes.markdown.includes('## Tiêu đề bài viết') &&
      !mdRes.markdown.includes('alert(1)') &&
      mdRes.markdown.includes('[liên kết](https://example.com/doc/1)') &&
      mdRes.markdown.includes('![Ảnh minh họa](https://example.com/img/hero.webp)') &&
      mdRes.images.length === 1 &&
      !emptyAuth.ok &&
      !wrongAuth.ok &&
      blockedUnauthSave &&
      payload.isPublic === false &&
      payload.image === 'https://i.ibb.co/test/cover.jpg' &&
      payload.deletedAt === null;

    recordResult('7. Userscript Clipper (Shadow DOM, xác thực, HTML->Markdown & chặn XSS)', passed, `meta=${hasMeta}, installBtn=${hasInstallBtn}, wrongAuthRejected=${!wrongAuth.ok}, unauthSaveBlocked=${blockedUnauthSave}`);
  } catch (e) {
    recordResult('7. Userscript Clipper (Shadow DOM, xác thực, HTML->Markdown & chặn XSS)', false, e.message);
  }

  // Test 8: Tạo, chọn & chuẩn hóa Khu vực mới và Chủ đề con (note/index.html & luuhihi/worker.js)
  try {
    const fs = require('fs');
    const path = require('path');
    const vm = require('vm');

    const noteHtmlPath = path.join(__dirname, 'index.html');
    const workerPath = path.resolve(__dirname, '..', '..', 'cloudflare', 'luuhihi', 'worker.js');
    const noteHtml = fs.readFileSync(noteHtmlPath, 'utf8');
    const workerJs = fs.readFileSync(workerPath, 'utf8');

    // 8a. Kiểm tra cú pháp toàn bộ inline <script> non-module
    const scriptRegex = /<script(?![^>]*\bsrc=)(?![^>]*type\s*=\s*["']module["'])[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    let appScript = '';
    let syntaxCount = 0;
    while ((match = scriptRegex.exec(noteHtml)) !== null) {
      const code = match[1];
      if (code.trim()) {
        new vm.Script(code, { filename: `note-inline-${syntaxCount}.js` });
        syntaxCount++;
        if (code.includes('function appData()')) appScript = code;
      }
    }
    if (!appScript) throw new Error('Không tìm thấy function appData() trong index.html');

    // 8b. Chạy giả lập appData() trong VM
    const store = new Map();
    const sandbox = {
      console,
      JSON,
      Math,
      Date,
      Array,
      Object,
      Set,
      Map,
      RegExp,
      Error,
      Promise,
      encodeURIComponent,
      decodeURIComponent,
      setTimeout,
      clearTimeout,
      confirm: () => true,
      alert: () => {},
      crypto: { randomUUID: () => 'cat-uuid-' + Math.random().toString(36).slice(2, 8) },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      marked: { use() {}, parse: (s) => s, Renderer: function () {} },
      DOMPurify: { sanitize: (s) => s },
      lucide: { createIcons() {} },
      navigator: { clipboard: {} },
      document: {
        documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
        getElementById: () => null,
        addEventListener() {},
      },
      window: { addEventListener() {}, location: { reload() {} }, matchMedia: () => ({ matches: false }) },
      fetch: async () => ({ ok: true, json: async () => ({}) }),
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(appScript, sandbox);

    const app = sandbox.appData();
    const toasts = [];
    const tickQueue = [];
    app.showToast = (msg, type) => toasts.push({ msg, type });
    app.refreshIcons = () => {};
    app.$nextTick = (fn) => tickQueue.push(fn);

    // Kiểm tra normalizeCategory xử lý subs undefined/trùng lặp/màu sai
    const normCat = app.normalizeCategory({
      id: 42,
      name: '  🏥 Nội khoa  ',
      color: 'not-a-color',
      subs: ['Tim mạch', '  tim mạch  ', '', null, 'Hô hấp'],
    });
    const normOk =
      normCat &&
      normCat.id === '42' &&
      normCat.name === '🏥 Nội khoa' &&
      normCat.color === '#0d9488' &&
      JSON.stringify(normCat.subs) === JSON.stringify(['Tim mạch', 'Hô hấp']);

    // Giả lập thêm khu vực inline khi máy chủ lỗi -> vẫn lưu cục bộ, $nextTick chọn đúng & báo toast error
    app.categories = [{ id: 'c1', name: 'Mặc định', color: '#0d9488', subs: undefined }];
    app.resetNewNote();
    const resetSafeOk = app.newNote.category === 'Mặc định' && app.newNote.subCategory === '';

    app.fetchAPI = async () => {
      throw new Error('Unauthorized 401');
    };
    app.inlineNewCatName = '  Da liễu  ';
    app.inlineNewCatColor = '#2563eb';
    const inlineCatAdded = await app.inlineAddCategory();
    while (tickQueue.length) tickQueue.shift().call(app);
    const addedCatObj = app.categories.find(c => c.name === 'Da liễu');
    const inlineCatOk =
      inlineCatAdded === true &&
      addedCatObj &&
      addedCatObj._unsynced === true &&
      app.newNote.category === 'Da liễu' &&
      app.syncStatus === 'error' &&
      toasts.some(t => t.type === 'error' && t.msg.includes('chưa đồng bộ'));

    // Giả lập thêm chủ đề con inline khi máy chủ thành công -> xóa _unsynced & $nextTick chọn đúng
    app.fetchAPI = async (_path, _method, body) => ({ success: true, category: body });
    app.inlineNewSubName = '  Viêm da  ';
    const inlineSubAdded = await app.inlineAddSub();
    while (tickQueue.length) tickQueue.shift().call(app);
    const inlineDupSub = await (() => {
      app.inlineNewSubName = 'viêm da';
      return app.inlineAddSub();
    })();
    const updatedCatObj = app.categories.find(c => c.name === 'Da liễu');
    const inlineSubOk =
      inlineSubAdded === true &&
      inlineDupSub === false &&
      updatedCatObj &&
      updatedCatObj._unsynced === undefined &&
      updatedCatObj.subs.includes('Viêm da') &&
      app.newNote.subCategory === 'Viêm da' &&
      app.syncStatus === 'synced';

    // Kiểm tra modal Quản lý khu vực (addCategory & addSubCategory)
    app.newCatName = '  Ngoại khoa  ';
    const modalCatAdded = await app.addCategory();
    const modalCat = app.categories.find(c => c.name === 'Ngoại khoa');
    const modalSubAdded = modalCat ? await app.addSubCategory(modalCat.id, '  Chấn thương  ') : false;
    const modalOk = modalCatAdded === true && modalSubAdded === true && modalCat.subs.includes('Chấn thương');

    // 8c. Kiểm tra HTML modal & Worker POST /category hardening
    const uiGuardsOk =
      noteHtml.includes('@mousedown.self="showAddModal = false"') &&
      noteHtml.includes('@mousedown.self="showCatModal = false"') &&
      !noteHtml.includes('@click.away="showAddModal = false"') &&
      !noteHtml.includes('@click.away="showCatModal = false"') &&
      noteHtml.includes('sm:col-span-2') &&
      noteHtml.includes('!$event.isComposing') &&
      !noteHtml.includes("getElementById('newsub-'");

    const workerOk =
      workerJs.includes('sanitizedCat') &&
      workerJs.includes('return jsonResponse({ success: true, category: sanitizedCat });');

    const passed = syntaxCount > 0 && normOk && resetSafeOk && inlineCatOk && inlineSubOk && modalOk && uiGuardsOk && workerOk;
    recordResult(
      '8. Khu vực mới & Chủ đề con (normalize, inline/$nextTick, sync lỗi & UI guards)',
      passed,
      `syntax=${syntaxCount}, normOk=${normOk}, resetSafe=${resetSafeOk}, inlineCat=${inlineCatOk}, inlineSub=${inlineSubOk}, modal=${modalOk}, ui=${uiGuardsOk}, worker=${workerOk}`
    );
  } catch (e) {
    recordResult('8. Khu vực mới & Chủ đề con (normalize, inline/$nextTick, sync lỗi & UI guards)', false, e.message);
  }

  // Test 9: Thứ tự lớp z-index modal/toast & sticky header không bị che bởi thanh tiêu đề
  try {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

    const getZ = (regex, label) => {
      const m = html.match(regex);
      if (!m) throw new Error(`Không tìm thấy z-index cho ${label}`);
      return Number(m[1]);
    };

    const zRead = getZ(/x-show="showReadModal"[^>]*\bz-\[(\d+)\]/, 'showReadModal');
    const zAdd = getZ(/x-show="showAddModal"[^>]*\bz-\[(\d+)\]/, 'showAddModal');
    const zCat = getZ(/x-show="showCatModal"[^>]*\bz-\[(\d+)\]/, 'showCatModal');
    const zLoad = getZ(/x-show="isLoading"[^>]*\bz-\[(\d+)\]/, 'isLoading');
    const zToast = getZ(/\bz-\[(\d+)\][^\n>]*\bpointer-events-none[\s\S]{0,120}x-for="toast in toasts"/, 'toasts');

    const zHierarchyOk =
      zRead > 99999 &&
      zAdd > zRead &&
      zCat > zAdd &&
      zLoad > zCat &&
      zToast > zLoad;

    const noLegacyLowZ =
      !html.includes('showReadModal" x-cloak class="fixed inset-0 z-[60]') &&
      !html.includes('z-[80]') &&
      !html.includes('z-[100]') &&
      !html.includes('z-[110]');

    const stickySubHeaderOk =
      html.includes('lg:sticky lg:top-[66px]') &&
      html.includes('@mousedown.self="showReadModal = false"') &&
      !html.includes('@click.away="showReadModal = false"');

    const passed = zHierarchyOk && noLegacyLowZ && stickySubHeaderOk;
    recordResult(
      '9. Modal z-index vượt trên thanh tiêu đề & header không chồng lấp',
      passed,
      `zRead=${zRead}, zAdd=${zAdd}, zCat=${zCat}, zLoad=${zLoad}, zToast=${zToast}, noLegacy=${noLegacyLowZ}, stickyOk=${stickySubHeaderOk}`
    );
  } catch (e) {
    recordResult('9. Modal z-index vượt trên thanh tiêu đề & header không chồng lấp', false, e.message);
  }

  // Test 10: Tính năng Share link (?note=<id>), Copy link & bảo vệ ghi chú riêng tư
  try {
    const vm = require('vm');
    const html = fs.readFileSync(indexPath, 'utf8');
    const swSrc = fs.readFileSync(swPath, 'utf8');

    const scriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    let appScript = '';
    while ((m = scriptRegex.exec(html)) !== null) {
      if (m[1].includes('function appData()')) {
        appScript = m[1];
        break;
      }
    }
    if (!appScript) throw new Error('Không tìm thấy script chứa appData()');

    const store = new Map();
    const clipboardWrites = [];
    const historyOps = [];
    let currentHref = 'https://ngxuanhai123.github.io/note/?note=pub_1';
    const docEl = { classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, style: { setProperty() {} } };

    const locationMock = {
      get href() { return currentHref; },
      get search() { return new URL(currentHref).search; },
      reload() {}
    };

    const sandbox = {
      console,
      URL,
      URLSearchParams,
      Date,
      Math,
      JSON,
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (fn) => fn(),
      confirm: () => true,
      alert: () => {},
      crypto: { randomUUID: () => 'id-' + Math.random().toString(36).slice(2, 8) },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      marked: { use() {}, parse: (s) => s, Renderer: function () {} },
      DOMPurify: { sanitize: (s) => s },
      lucide: { createIcons() {} },
      navigator: {
        clipboard: {
          async writeText(txt) { clipboardWrites.push(txt); }
        }
      },
      document: {
        activeElement: null,
        body: { append() {} },
        documentElement: docEl,
        getElementById: () => null,
        createElement: () => ({ value: '', style: {}, setAttribute() {}, select() {}, remove() {} }),
        execCommand: () => false,
        addEventListener() {},
      },
      window: {
        addEventListener() {},
        location: locationMock,
        matchMedia: () => ({ matches: false }),
        history: {
          pushState(_state, _title, url) { currentHref = url; historyOps.push(['push', url]); },
          replaceState(_state, _title, url) { currentHref = url; historyOps.push(['replace', url]); }
        }
      },
      fetch: async () => ({ ok: true, json: async () => ({}) }),
    };
    sandbox.window.window = sandbox.window;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(appScript, sandbox);

    const app = sandbox.appData();
    const toasts = [];
    app.showToast = (msg, type = 'success') => toasts.push({ msg, type });
    app.refreshIcons = () => {};
    app.notes = [
      { id: 'pub_1', title: 'Ghi chú công khai', isPublic: true, deletedAt: null },
      { id: 'priv_1', title: 'Ghi chú riêng tư', isPublic: false, deletedAt: null },
      { id: 'trash_1', title: 'Trong thùng rác', isPublic: true, deletedAt: '2026-01-01T00:00:00Z' }
    ];

    // 10a. Parse & mở ghi chú công khai từ ?note=pub_1
    app.pendingShareNoteId = app.getSharedNoteIdFromUrl();
    const openedPublic = app.tryOpenSharedNote({ fromServer: true });
    const modalOpenedOk = openedPublic === true && app.showReadModal === true && app.selectedNote?.id === 'pub_1' && app.pendingShareNoteId === null;

    // 10b. Đóng modal -> xóa ?note khỏi URL qua replaceState
    app.showReadModal = false;
    app.clearSharedNoteFromUrl();
    const urlClearedOnClose = !new URL(currentHref).searchParams.has('note');

    // 10c. Mở ghi chú thường từ thẻ -> đẩy ?note=pub_1 lên URL
    app.openReadModal(app.notes[0]);
    const urlPushedOnCardClick = currentHref === 'https://ngxuanhai123.github.io/note/?note=pub_1';

    // 10d. Copy link thành công cho note công khai, từ chối note riêng tư & thùng rác
    const copyPubOk = await app.copyNoteShareLink(app.notes[0]);
    const copyPrivRejected = await app.copyNoteShareLink(app.notes[1]);
    const copyTrashRejected = await app.copyNoteShareLink(app.notes[2]);
    const copyBehaviorOk =
      copyPubOk === true &&
      copyPrivRejected === false &&
      copyTrashRejected === false &&
      clipboardWrites.length === 1 &&
      clipboardWrites[0] === 'https://ngxuanhai123.github.io/note/?note=pub_1' &&
      app.copiedNoteId === 'pub_1' &&
      toasts.some(t => t.type === 'error' && t.msg.includes('Công khai'));

    // 10e. Truy cập ?note=priv_1 khi chưa mở khóa -> từ chối, không mở modal, dọn URL & báo lỗi
    app.showReadModal = false;
    app.selectedNote = null;
    app.isUnlocked = false;
    currentHref = 'https://ngxuanhai123.github.io/note/?note=priv_1';
    app.pendingShareNoteId = app.getSharedNoteIdFromUrl();
    const openedPriv = app.tryOpenSharedNote({ fromServer: true });
    const privShareBlocked =
      openedPriv === false &&
      app.showReadModal === false &&
      app.selectedNote === null &&
      !new URL(currentHref).searchParams.has('note') &&
      toasts.some(t => t.type === 'error' && t.msg.includes('riêng tư'));

    // 10f. Kiểm tra markup nút Copy link, ARIA status, SW v2.16
    const uiAndSwOk =
      html.includes('id="modal-copy-link-btn"') &&
      html.includes('role="status"') &&
      html.includes('note-card-actions') &&
      html.includes('@media (hover: none)') &&
      swSrc.includes('hihi-note-v2.16-neobrutalism');

    if (app._copyFeedbackTimer) clearTimeout(app._copyFeedbackTimer);

    const passed = modalOpenedOk && urlClearedOnClose && urlPushedOnCardClick && copyBehaviorOk && privShareBlocked && uiAndSwOk;
    recordResult(
      '10. Share link (?note=<id>), Copy link & bảo vệ ghi chú riêng tư',
      passed,
      `open=${modalOpenedOk}, urlClear=${urlClearedOnClose}, urlPush=${urlPushedOnCardClick}, copy=${copyBehaviorOk}, privBlocked=${privShareBlocked}, uiSw=${uiAndSwOk}`
    );
  } catch (e) {
    recordResult('10. Share link (?note=<id>), Copy link & bảo vệ ghi chú riêng tư', false, e.message);
  }

  const passedCount = results.filter(r => r.passed).length;
  console.log('\n====================================================');
  console.log(`📊 KẾT QUẢ KIỂM THỬ: ${passedCount}/${results.length} bài test vượt qua`);
  console.log('====================================================\n');
  if (passedCount < results.length) process.exitCode = 1;
}

runTests();
