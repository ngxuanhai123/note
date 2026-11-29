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

  const passedCount = results.filter(r => r.passed).length;
  console.log('\n====================================================');
  console.log(`📊 KẾT QUẢ KIỂM THỬ: ${passedCount}/${results.length} bài test vượt qua`);
  console.log('====================================================\n');
}

runTests();
