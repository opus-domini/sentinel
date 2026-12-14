/* Faber Docsify native image zoom lightbox (zero external CDN dependency) */
(function () {
  const CLOSE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 6L6 18M6 6l12 12"/></svg>';

  let modal = null;

  function ensureModal(dialogLabel, closeLabel) {
    if (modal) return modal;
    const root = document.createElement('div');
    root.className = 'image-lightbox';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', dialogLabel);

    const btnClose = document.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'mermaid-btn image-lightbox-close';
    btnClose.innerHTML = CLOSE_ICON;
    btnClose.title = closeLabel;
    btnClose.setAttribute('aria-label', closeLabel);

    const figure = document.createElement('figure');
    figure.className = 'image-lightbox-figure';

    const img = document.createElement('img');
    img.className = 'image-lightbox-img';
    img.alt = '';

    const caption = document.createElement('figcaption');
    caption.className = 'image-lightbox-caption';
    caption.hidden = true;

    figure.append(img, caption);
    root.append(btnClose, figure);
    document.body.appendChild(root);

    let prevOverflow = '';
    let isOpen = false;
    let opener = null;

    function close() {
      if (!isOpen) return;
      isOpen = false;
      root.hidden = true;
      img.removeAttribute('src');
      caption.textContent = '';
      caption.hidden = true;
      document.body.style.overflow = prevOverflow;
      if (opener && opener.isConnected) opener.focus();
      opener = null;
    }

    function open(sourceImg) {
      const src = sourceImg.currentSrc || sourceImg.getAttribute('src');
      if (!src) return;
      img.src = src;
      const alt = (sourceImg.getAttribute('alt') || '').trim();
      img.alt = alt;
      if (alt) {
        caption.textContent = alt;
        caption.hidden = false;
      } else {
        caption.textContent = '';
        caption.hidden = true;
      }
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      root.hidden = false;
      isOpen = true;
      opener = document.activeElement;
      btnClose.focus();
    }

    btnClose.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    root.addEventListener('click', (e) => {
      if (e.target === root || e.target === figure || e.target === img) {
        close();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab') {
        // The close button is the dialog's only control: keep focus on it.
        e.preventDefault();
        btnClose.focus();
      }
    });

    modal = { open, close };
    return modal;
  }

  function isEligible(img) {
    if (!img || img.hasAttribute('data-no-zoom')) return false;
    if (img.classList.contains('emoji')) return false;
    if (img.closest('a, svg, .mermaid-frame, .mermaid-lightbox, .image-lightbox')) return false;
    return true;
  }

  function zoomImagePlugin(hook) {
    const i18n = (window.$docsify && window.$docsify.mermaidZoomI18n) || {};
    const dialogLabel = i18n.image || 'Enlarged image';
    const closeLabel = i18n.close || 'Close';
    let delegated = false;

    function bindDelegatedClick() {
      if (delegated) return;
      delegated = true;
      document.addEventListener('click', (e) => {
        const img = e.target && e.target.closest && e.target.closest('.markdown-section img');
        if (!img || !isEligible(img)) return;
        ensureModal(dialogLabel, closeLabel).open(img);
      });
      // Enter or Space on a focused image opens it too; closing returns focus to that image.
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (!e.target.matches || !e.target.matches('.markdown-section img.zoomable-img')) return;
        e.preventDefault();
        ensureModal(dialogLabel, closeLabel).open(e.target);
      });
    }

    hook.mounted(bindDelegatedClick);
    hook.doneEach(function () {
      bindDelegatedClick();
      if (modal) modal.close();
      const imgs = document.querySelectorAll('.markdown-section img');
      imgs.forEach((img) => {
        if (!isEligible(img)) return;
        img.classList.add('zoomable-img');
        img.tabIndex = 0;
      });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(zoomImagePlugin);
})();
