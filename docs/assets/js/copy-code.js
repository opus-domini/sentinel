/* Faber Docsify native copy-code plugin (zero external CDN dependency) */
(function () {
  const COPY_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>' +
    '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const CHECK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="20 6 9 17 4 12"/></svg>';
  const ERROR_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

  function fallbackCopy(text) {
    return new Promise((resolve, reject) => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('copy command failed'));
      } catch (err) {
        document.body.removeChild(ta);
        reject(err);
      }
    });
  }

  function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return fallbackCopy(text);
  }

  function copyCodePlugin(hook) {
    const cfg = (window.$docsify && window.$docsify.copyCode) || {};
    const labels = {
      copy: cfg.buttonText || 'Copy',
      copied: cfg.successText || 'Copied',
      error: cfg.errorText || 'Error'
    };

    hook.doneEach(function () {
      const blocks = document.querySelectorAll('.markdown-section pre[data-lang]');
      blocks.forEach((pre) => {
        const lang = (pre.getAttribute('data-lang') || '').trim();
        if (lang === 'mermaid') return;
        if (pre.querySelector('.code-block-header')) return;
        const code = pre.querySelector('code');
        if (!code) return;

        const header = document.createElement('div');
        header.className = 'code-block-header';

        const langBadge = document.createElement('span');
        langBadge.className = 'code-block-lang';
        langBadge.textContent = lang;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'code-copy-btn';
        btn.title = labels.copy;
        btn.setAttribute('aria-label', labels.copy);
        btn.innerHTML = COPY_ICON;

        let resetTimer = null;
        btn.addEventListener('click', () => {
          const text = code.textContent || '';
          if (resetTimer !== null) {
            window.clearTimeout(resetTimer);
            resetTimer = null;
          }
          writeClipboard(text)
            .then(() => {
              btn.classList.remove('is-error');
              btn.classList.add('is-copied');
              btn.setAttribute('aria-label', labels.copied);
              btn.innerHTML = CHECK_ICON + '<span class="code-copy-label">' + labels.copied + '</span>';
              resetTimer = window.setTimeout(() => {
                btn.classList.remove('is-copied');
                btn.setAttribute('aria-label', labels.copy);
                btn.innerHTML = COPY_ICON;
                resetTimer = null;
              }, 1600);
            })
            .catch(() => {
              btn.classList.remove('is-copied');
              btn.classList.add('is-error');
              btn.setAttribute('aria-label', labels.error);
              btn.innerHTML = ERROR_ICON + '<span class="code-copy-label">' + labels.error + '</span>';
              resetTimer = window.setTimeout(() => {
                btn.classList.remove('is-error');
                btn.setAttribute('aria-label', labels.copy);
                btn.innerHTML = COPY_ICON;
                resetTimer = null;
              }, 1800);
            });
        });

        header.append(langBadge, btn);
        pre.classList.add('has-code-header');
        pre.insertBefore(header, code);
      });
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(copyCodePlugin);
})();
