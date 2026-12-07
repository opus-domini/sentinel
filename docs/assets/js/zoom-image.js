/* Faber Docsify native image zoom lightbox (zero external CDN dependency) */
(function () {
  const CLOSE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 6L6 18M6 6l12 12"/></svg>';

  let modal = null;

  function ensureModal(closeLabel) {
    if (modal) return modal;
    const root = document.createElement('div');
    root.className = 'image-lightbox';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', closeLabel);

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

    function close() {
      if (!isOpen) return;
      isOpen = false;
      root.hidden = true;
      img.removeAttribute('src');
      caption.textContent = '';
      caption.hidden = true;
      document.body.style.overflow = prevOverflow;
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
      if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        close();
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
    const closeLabel = i18n.close || 'Close';
    let delegated = false;

    function bindDelegatedClick() {
      if (delegated) return;
      delegated = true;
      document.addEventListener('click', (e) => {
        const img = e.target && e.target.closest && e.target.closest('.markdown-section img');
        if (!img || !isEligible(img)) return;
        ensureModal(closeLabel).open(img);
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
      });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(zoomImagePlugin);
})();
