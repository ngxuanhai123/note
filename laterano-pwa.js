/**
 * LATERANO ECOSYSTEM - UNIFIED WEB APP INSTALLER & PWA BUILDER (laterano-pwa.js)
 * Tương thích Chrome/Edge (navigator.install & beforeinstallprompt) + iOS/macOS Safari + Desktop
 */
(function () {
  'use strict';

  if (window.__LATERANO_PWA_INIT__) return;
  window.__LATERANO_PWA_INIT__ = true;

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  const supportsWebInstall =
    typeof Navigator !== 'undefined' && typeof Navigator.prototype?.install === 'function';

  let deferredInstallPrompt = null;

  // Register Service Worker if supported and not yet triggered by host page
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.getRegistration('./').then((reg) => {
        if (!reg) {
          navigator.serviceWorker.register('./sw.js').catch(() => {});
        }
      }).catch(() => {});
    });
  }

  function injectDialogStyles() {
    if (document.getElementById('laterano-pwa-style')) return;
    const style = document.createElement('style');
    style.id = 'laterano-pwa-style';
    style.textContent = `
      dialog.laterano-pwa-dialog:modal {
        overscroll-behavior: contain;
        max-width: min(460px, calc(100vw - 24px));
        width: 100%;
        padding: 0;
        border-radius: 22px;
        border: 2.5px solid var(--color-ink, var(--border-strong, #1e293b));
        background: var(--color-surface, var(--dialog-bg, #ffffff));
        color: var(--color-ink, var(--text, #0f172a));
        box-shadow: 0 24px 60px rgba(2, 6, 23, 0.36);
        font-family: inherit;
      }
      dialog.laterano-pwa-dialog::backdrop {
        background: rgba(2, 6, 23, 0.62);
        backdrop-filter: blur(4px);
        overflow: hidden;
        overscroll-behavior: contain;
      }
      .lpwa-wrap {
        padding: 20px 22px 22px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .lpwa-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .lpwa-app {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .lpwa-icon {
        width: 52px;
        height: 52px;
        border-radius: 14px;
        border: 2px solid var(--color-ink, var(--border-strong, #1e293b));
        object-fit: cover;
        flex-shrink: 0;
        background: #0f172a;
      }
      .lpwa-title {
        margin: 0;
        font-size: 1.08rem;
        font-weight: 800;
        line-height: 1.25;
      }
      .lpwa-sub {
        margin: 3px 0 0;
        font-size: 0.78rem;
        opacity: 0.75;
        font-weight: 600;
      }
      .lpwa-close {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        border: 1.5px solid var(--color-ink, var(--border, #94a3b8));
        background: transparent;
        color: inherit;
        font-size: 20px;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
      }
      .lpwa-status {
        margin: 0;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: 0.82rem;
        font-weight: 600;
        background: rgba(14, 165, 233, 0.12);
        border: 1px solid rgba(14, 165, 233, 0.35);
        line-height: 1.45;
      }
      .lpwa-steps {
        margin: 0;
        padding: 12px 14px 12px 30px;
        border-radius: 14px;
        background: rgba(148, 163, 184, 0.12);
        border: 1px solid rgba(148, 163, 184, 0.25);
        font-size: 0.83rem;
        line-height: 1.55;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .lpwa-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        justify-content: flex-end;
      }
      .lpwa-btn {
        border-radius: 12px;
        padding: 9px 14px;
        font-size: 0.84rem;
        font-weight: 800;
        cursor: pointer;
        border: 2px solid var(--color-ink, var(--border-strong, #1e293b));
        background: transparent;
        color: inherit;
      }
      .lpwa-btn.primary {
        background: #0284c7;
        color: #ffffff;
        border-color: #0f172a;
      }
      .lpwa-btn[aria-disabled="true"] {
        opacity: 0.6;
        cursor: wait;
      }
      @media (max-width: 640px) {
        #pwa-install-btn .pwa-btn-label { display: none; }
        #pwa-install-btn { padding: 8px 10px !important; }
      }
    `;
    document.head.appendChild(style);
  }

  function detectPlatformSteps() {
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);

    if (isIos) {
      return [
        'Mở bằng trình duyệt Safari trên iPhone / iPad.',
        'Chạm nút Chia sẻ (Share — biểu tượng mũi tên hướng lên ở thanh dưới/trên).',
        'Cuộn xuống chọn "Thêm vào MH chính" (Add to Home Screen) rồi bấm Thêm.'
      ];
    }
    if (isAndroid) {
      return [
        'Bấm nút "Cài App ngay" bên dưới nếu trình duyệt đã sẵn sàng.',
        'Hoặc mở menu ⋮ góc trên phải Chrome / Edge → chọn "Cài đặt ứng dụng" / "Thêm vào màn hình chính".',
        'Xác nhận Thêm để tạo biểu tượng mở app độc lập ngoài màn hình.'
      ];
    }
    return [
      'Bấm nút "Cài App ngay" bên dưới (hoặc nhấn biểu tượng Cài đặt bên phải thanh địa chỉ Chrome / Edge).',
      'Nếu không thấy, mở menu ⋮ góc trên phải → "Truyền, lưu và chia sẻ" (Cast, save, and share) → "Cài đặt trang dưới dạng ứng dụng" / "Tạo lối tắt" (tích "Mở dưới dạng cửa sổ").',
      'Bấm Cài đặt để ghim thành App Web chạy riêng như phần mềm.'
    ];
  }

  function getOrCreateDialog() {
    let dialog = document.getElementById('lateranoPwaDialog');
    if (dialog) return dialog;

    injectDialogStyles();

    const appTitle = (document.title || 'Laterano App').replace(/^[^\p{L}\p{N}]+/u, '').split(' - ')[0].split('|')[0].trim() || 'Laterano App';
    const iconLink = document.querySelector('link[rel="apple-touch-icon"], link[rel="icon"][type="image/png"]');
    const iconHref = iconLink ? iconLink.getAttribute('href') : './icons/icon-192.png';

    dialog = document.createElement('dialog');
    dialog.id = 'lateranoPwaDialog';
    dialog.className = 'laterano-pwa-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'lateranoPwaDialogTitle');

    const wrap = document.createElement('div');
    wrap.className = 'lpwa-wrap';

    const hdr = document.createElement('div');
    hdr.className = 'lpwa-hdr';

    const appInfo = document.createElement('div');
    appInfo.className = 'lpwa-app';
    const img = document.createElement('img');
    img.className = 'lpwa-icon';
    img.src = iconHref;
    img.alt = appTitle;

    const meta = document.createElement('div');
    const h1 = document.createElement('h1');
    h1.id = 'lateranoPwaDialogTitle';
    h1.className = 'lpwa-title';
    h1.textContent = `Tạo App Web — ${appTitle}`;
    const sub = document.createElement('p');
    sub.className = 'lpwa-sub';
    sub.textContent = location.origin + location.pathname;
    meta.append(h1, sub);
    appInfo.append(img, meta);

    const formClose = document.createElement('form');
    formClose.method = 'dialog';
    const closeIconBtn = document.createElement('button');
    closeIconBtn.className = 'lpwa-close';
    closeIconBtn.type = 'submit';
    closeIconBtn.value = 'close';
    closeIconBtn.setAttribute('aria-label', 'Đóng hộp thoại tạo App Web');
    closeIconBtn.textContent = '×';
    formClose.appendChild(closeIconBtn);

    hdr.append(appInfo, formClose);

    const status = document.createElement('p');
    status.id = 'lateranoPwaStatus';
    status.className = 'lpwa-status';
    status.setAttribute('role', 'status');

    const ol = document.createElement('ol');
    ol.className = 'lpwa-steps';
    detectPlatformSteps().forEach((stepText) => {
      const li = document.createElement('li');
      li.textContent = stepText;
      ol.appendChild(li);
    });

    const actions = document.createElement('div');
    actions.className = 'lpwa-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'lpwa-btn';
    copyBtn.textContent = 'Sao chép link App';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        status.textContent = 'Đã sao chép đường dẫn mở nhanh App Web!';
      } catch (_) {
        status.textContent = `Đường dẫn: ${location.href}`;
      }
    });

    const nativeBtn = document.createElement('button');
    nativeBtn.id = 'lateranoDialogNativeInstall';
    nativeBtn.type = 'button';
    nativeBtn.className = 'lpwa-btn primary';
    nativeBtn.hidden = true;
    nativeBtn.textContent = 'Cài App ngay (1 Click)';

    const formDone = document.createElement('form');
    formDone.method = 'dialog';
    const okCloseBtn = document.createElement('button');
    okCloseBtn.type = 'submit';
    okCloseBtn.value = 'done';
    okCloseBtn.className = 'lpwa-btn';
    okCloseBtn.autofocus = true;
    okCloseBtn.textContent = 'Đóng';
    formDone.appendChild(okCloseBtn);

    actions.append(copyBtn, nativeBtn, formDone);
    wrap.append(hdr, status, ol, actions);
    dialog.appendChild(wrap);
    document.body.appendChild(dialog);

    // Fallback for browsers missing closedby="any" (e.g., Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      });
    }

    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });

    return dialog;
  }

  async function triggerNativeInstall(btn, statusEl) {
    if (btn && btn.getAttribute('aria-disabled') === 'true') return true;
    if (btn) btn.setAttribute('aria-disabled', 'true');

    try {
      if (supportsWebInstall) {
        await navigator.install();
        if (statusEl) statusEl.textContent = 'Đã cài đặt hoặc mở ứng dụng thành công!';
        return true;
      }
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (statusEl) {
          statusEl.textContent = choice && choice.outcome === 'accepted'
            ? 'Đã tạo App Web trên thiết bị thành công!'
            : 'Bạn đã hủy cài đặt. Có thể bấm lại bất kỳ lúc nào.';
        }
        syncInstallButtonState();
        return true;
      }
      return false;
    } catch (error) {
      if (statusEl) {
        statusEl.textContent = error && error.name === 'AbortError'
          ? 'Đã hủy cài đặt.'
          : 'Không thể mở hộp thoại cài đặt trực tiếp. Hãy làm theo 3 bước bên dưới.';
      }
      return false;
    } finally {
      if (btn) btn.removeAttribute('aria-disabled');
    }
  }

  function syncInstallButtonState() {
    const headerBtn = document.getElementById('pwa-install-btn');
    const dialog = document.getElementById('lateranoPwaDialog');
    const dialogNativeBtn = document.getElementById('lateranoDialogNativeInstall');
    const statusEl = document.getElementById('lateranoPwaStatus');
    const runningStandalone = isStandalone();
    const canNativePrompt = Boolean(supportsWebInstall || deferredInstallPrompt);

    if (headerBtn) {
      if (runningStandalone) {
        headerBtn.style.display = 'none';
      } else {
        headerBtn.style.display = 'inline-flex';
        headerBtn.dataset.nativeReady = canNativePrompt ? 'true' : 'false';
        headerBtn.title = canNativePrompt
          ? 'Cài trang này thành App Web độc lập (1 Click)'
          : 'Tạo App Web / Ghim thành ứng dụng trên thiết bị';
      }
    }

    if (dialogNativeBtn) {
      dialogNativeBtn.hidden = runningStandalone || !canNativePrompt;
    }

    if (statusEl) {
      if (runningStandalone) {
        statusEl.textContent = 'Bạn đang sử dụng trang này ở chế độ App Web độc lập (Standalone).';
      } else if (canNativePrompt) {
        statusEl.textContent = 'Trình duyệt hỗ trợ tạo App Web ngay với 1 chạm — hãy bấm "Cài App ngay".';
      } else {
        statusEl.textContent = 'Trang web đã sẵn sàng PWA (Manifest + Icon + Service Worker). Làm theo hướng dẫn bên dưới để tạo App Web trên trình duyệt này:';
      }
    }
  }

  function bindControls() {
    injectDialogStyles();
    const headerBtn = document.getElementById('pwa-install-btn');
    if (headerBtn && !headerBtn.dataset.lateranoPwaBound) {
      headerBtn.dataset.lateranoPwaBound = '1';
      headerBtn.addEventListener('click', async () => {
        if (supportsWebInstall || deferredInstallPrompt) {
          const dialog = getOrCreateDialog();
          const statusEl = document.getElementById('lateranoPwaStatus');
          const handled = await triggerNativeInstall(headerBtn, statusEl);
          if (handled) return;
          if (!dialog.open) dialog.showModal();
        } else {
          const dialog = getOrCreateDialog();
          syncInstallButtonState();
          if (!dialog.open) dialog.showModal();
        }
      });
    }

    const dialog = getOrCreateDialog();
    const dialogNativeBtn = document.getElementById('lateranoDialogNativeInstall');
    if (dialogNativeBtn && !dialogNativeBtn.dataset.boundClick) {
      dialogNativeBtn.dataset.boundClick = '1';
      dialogNativeBtn.addEventListener('click', async () => {
        const statusEl = document.getElementById('lateranoPwaStatus');
        await triggerNativeInstall(dialogNativeBtn, statusEl);
      });
    }

    syncInstallButtonState();
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    syncInstallButtonState();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    syncInstallButtonState();
  });

  window.openLateranoWebAppModal = function () {
    const dialog = getOrCreateDialog();
    syncInstallButtonState();
    if (!dialog.open) dialog.showModal();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindControls);
  } else {
    bindControls();
  }
})();
