/* Faber Docsify native copy-code plugin (zero external CDN dependency), inline-code punctuation glue, mobile table cell labels, and callout labels */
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

  // Inline code pills are inline-blocks (theme.css), and a line may wrap right before or after one, which
  // strands an opening '(' at a line end or starts a line with ',' or ')'. Wrap each pill and its adjacent
  // punctuation in a nowrap .code-glue span. Keep the selector in sync with the pill rule in theme.css.
  const PILL_SELECTOR = [
    '.markdown-section :is(p, li, blockquote) > code',
    '.markdown-section :is(p, li) > :is(strong, em, a) > code',
    '.markdown-section .adr-meta-note > code',
    '.markdown-section table:not(.adr-catalog-table) :is(td, th) > code',
    '.markdown-section table:not(.adr-catalog-table) :is(td, th) > :is(strong, em, a) > code',
    '.markdown-section table.adr-catalog-table td.adr-col-decision a > code',
    '.markdown-section :is(h1, h2, h3, h4) code'
  ].join(', ');
  const LEADING_PUNCT = /[([{"'\u2018\u201c]+$/;
  const TRAILING_PUNCT = /^[.,;:!?)\]}"'\u2019\u201d]+/;

  function glueCodePunctuation() {
    document.querySelectorAll(PILL_SELECTOR).forEach((code) => {
      // A link or emphasis that holds only the code moves with it.
      const parent = code.parentElement;
      const pill = parent.matches('strong, em, a') && parent.childNodes.length === 1 ? parent : code;
      if (pill.parentElement.classList.contains('code-glue')) return;

      const prev = pill.previousSibling;
      const next = pill.nextSibling;
      const lead = prev && prev.nodeType === Node.TEXT_NODE ? LEADING_PUNCT.exec(prev.data) : null;
      const trail = next && next.nodeType === Node.TEXT_NODE ? TRAILING_PUNCT.exec(next.data) : null;
      if (!lead && !trail) return;

      const glue = document.createElement('span');
      glue.className = 'code-glue';
      glue.style.setProperty('--glue-chars', (lead ? lead[0].length : 0) + (trail ? trail[0].length : 0));
      pill.before(glue);
      if (lead) glue.append(prev.splitText(prev.data.length - lead[0].length));
      glue.append(pill);
      if (trail) {
        next.splitText(trail[0].length);
        glue.append(next);
      }
    });
  }

  // Mobile stacks table rows (theme.css); label each non-key cell of a 3+ column table with its column header.
  function labelTableCells() {
    document.querySelectorAll('.markdown-section table:not(.adr-catalog-table)').forEach((table) => {
      const heads = Array.from(table.querySelectorAll('thead th'), (th) => th.textContent.trim());
      if (heads.length < 3) return;
      table.querySelectorAll('tbody tr').forEach((tr) => {
        Array.from(tr.cells).forEach((td, i) => {
          if (i > 0 && heads[i]) td.setAttribute('data-label', heads[i]);
        });
      });
    });
  }

  // Docsify removes the mark of a callout written as on GitHub, such as [!NOTE], and keeps
  // its kind as a class. The label says the kind in words, in the language of the site.
  function labelCallouts() {
    const kinds = (window.$docsify && window.$docsify.calloutI18n) || {};
    document.querySelectorAll('.markdown-section div.callout').forEach((callout) => {
      const kind = Object.keys(kinds).find((name) => callout.classList.contains(name));
      if (!kind || callout.querySelector(':scope > .callout-label')) return;
      const label = document.createElement('p');
      label.className = 'callout-label';
      label.textContent = kinds[kind];
      callout.prepend(label);
    });
  }

  function copyCodePlugin(hook) {
    const cfg = (window.$docsify && window.$docsify.copyCode) || {};
    const labels = {
      copy: cfg.buttonText || 'Copy',
      copied: cfg.successText || 'Copied',
      error: cfg.errorText || 'Error'
    };

    // A live region present before the first copy, so screen readers announce the result.
    const status = document.createElement('div');
    status.className = 'visually-hidden';
    status.setAttribute('role', 'status');

    hook.doneEach(function () {
      if (!status.isConnected) document.body.appendChild(status);
      labelCallouts();
      // Next frame: after every plugin's doneEach, so adr.js has built its status note and catalog table.
      window.requestAnimationFrame(() => {
        labelTableCells();
        glueCodePunctuation();
      });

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
        // Docsify names markup the block whose writer named no language, so it is no label.
        langBadge.textContent = lang === 'markup' ? '' : lang;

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
              status.textContent = labels.copied;
              resetTimer = window.setTimeout(() => {
                btn.classList.remove('is-copied');
                btn.setAttribute('aria-label', labels.copy);
                btn.innerHTML = COPY_ICON;
                status.textContent = '';
                resetTimer = null;
              }, 1600);
            })
            .catch(() => {
              btn.classList.remove('is-copied');
              btn.classList.add('is-error');
              btn.setAttribute('aria-label', labels.error);
              btn.innerHTML = ERROR_ICON + '<span class="code-copy-label">' + labels.error + '</span>';
              status.textContent = labels.error;
              resetTimer = window.setTimeout(() => {
                btn.classList.remove('is-error');
                btn.setAttribute('aria-label', labels.copy);
                btn.innerHTML = COPY_ICON;
                status.textContent = '';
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
