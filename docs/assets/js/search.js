/* Faber Docsify native search plugin v2 (two-level index discovery, bounded concurrency, quota-safe cache & ADR ranking) */
(function () {
  const INDEX_VERSION = 3;
  const MAX_RESULTS = 12;
  const CONCURRENCY = 6;
  const LAZY_CHILD_THRESHOLD = 30;
  const NON_MD_ASSET_RE = /\.(?:png|jpe?g|gif|svg|webp|ico|pdf|css|js|mjs|json|html?|xml|zip|tar|gz|mp4|webm|woff2?|ttf)$/i;

  function ensureFetchText() {
    if (typeof window.__faberFetchText === 'function') {
      return window.__faberFetchText;
    }
    const cache = Object.create(null);
    window.__faberFetchText = function (path) {
      const key = String(path || '').replace(/^\/+/, '');
      if (!key) return Promise.resolve('');
      if (!cache[key]) {
        cache[key] = fetch(key)
          .then((res) => (res.ok ? res.text() : ''))
          .catch(() => {
            delete cache[key];
            return '';
          });
      }
      return cache[key];
    };
    return window.__faberFetchText;
  }

  const fetchText = ensureFetchText();

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeToken(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function cleanInlineMarkdown(text) {
    // Protect code spans first so `<placeholder>` and `snake_case` survive tag and emphasis stripping.
    const code = [];
    return String(text || '')
      .replace(/`([^`]*)`/g, (_, c) => '\u0000' + (code.push(c) - 1) + '\u0000')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*|_)(.*?)\1/g, '$2')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/\u0000(\d+)\u0000/g, (_, i) => code[Number(i)])
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanBodyMarkdown(raw) {
    // Strip fenced mermaid blocks completely so diagram DSL never pollutes search snippets.
    let text = String(raw || '').replace(/```[ \t]*mermaid[^\n]*\n[\s\S]*?```/gi, ' ');
    // Strip code fence delimiters while preserving searchable commands/flags inside code blocks.
    text = text.replace(/```[^\n]*\n([\s\S]*?)```/g, ' $1 ');
    // Strip Markdown table divider lines.
    text = text.replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, ' ');
    // Replace remaining table pipes and blockquote markers with spaces.
    text = text.replace(/^\s*>+\s?/gm, ' ');
    text = text.replace(/\|/g, ' ');
    // Strip horizontal rules.
    text = text.replace(/^\s*([-*_]){3,}\s*$/gm, ' ');
    return cleanInlineMarkdown(text);
  }

  function stripCodeForLinkScan(markdown) {
    const lines = String(markdown || '').split('\n');
    const out = [];
    let fenceMarker = '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!fenceMarker) {
          fenceMarker = marker;
          continue;
        }
        if (fenceMarker === marker) {
          fenceMarker = '';
          continue;
        }
      }
      if (!fenceMarker) {
        // Replace inline code spans with spaces to prevent fake links inside code.
        out.push(line.replace(/`+[^`]*`+/g, ' '));
      }
    }
    return out.join('\n');
  }

  function makeSlugger() {
    if (window.Docsify && typeof window.Docsify.slugify === 'function') {
      if (typeof window.Docsify.slugify.clear === 'function') {
        window.Docsify.slugify.clear();
      }
      return (heading) => window.Docsify.slugify(heading);
    }
    const counts = Object.create(null);
    return (heading) => {
      let slug = cleanInlineMarkdown(heading)
        .toLowerCase()
        .replace(/[^a-z0-9\u00c0-\u024f\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
      if (/^\d/.test(slug)) slug = '_' + slug;
      if (counts[slug]) {
        counts[slug] += 1;
        return slug + '-' + counts[slug];
      }
      counts[slug] = 1;
      return slug;
    };
  }

  function routeToFile(route) {
    let clean = String(route || '/').split('#')[0].split('?')[0].trim();
    if (!clean || clean === '/') return 'README.md';
    clean = clean.replace(/^\/+/, '');
    if (clean.endsWith('/')) return clean + 'README.md';
    if (!clean.endsWith('.md')) return clean + '.md';
    return clean;
  }

  function fileToRoute(file) {
    if (file === 'README.md') return '/';
    if (file.endsWith('/README.md')) return '/' + file.slice(0, -'README.md'.length);
    return '/' + file.replace(/\.md$/, '');
  }

  function resolveSubtreeMarkdownFile(rawHref, baseDir) {
    let href = String(rawHref || '').trim();
    if (!href) return '';
    if (href.startsWith('<') && href.endsWith('>')) {
      href = href.slice(1, -1).trim();
    } else {
      const spaceIdx = href.search(/\s/);
      if (spaceIdx > 0) href = href.slice(0, spaceIdx);
    }
    if (!href || href.startsWith('#') || href.includes('://') || /^(?:mailto|tel|javascript):/i.test(href)) {
      return '';
    }
    href = href.split('#')[0].split('?')[0].trim();
    if (!href) return '';

    const combined = href.startsWith('/') ? href.replace(/^\/+/, '') : baseDir + '/' + href;
    const rawWithIndex = combined.endsWith('/') ? combined + 'README.md' : combined;
    const parts = rawWithIndex.split('/');
    const stack = [];
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (!stack.length) return '';
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    if (!stack.length) return '';

    let resolved = stack.join('/');
    if (NON_MD_ASSET_RE.test(resolved)) return '';
    if (!resolved.endsWith('.md')) resolved += '.md';
    if (!resolved.startsWith(baseDir + '/')) return '';
    return resolved;
  }

  function extractDirectoryChildPages(indexPage, markdown, seen) {
    if (!indexPage || !indexPage.file || !indexPage.file.endsWith('/README.md')) {
      return [];
    }
    const baseDir = indexPage.file.slice(0, -'/README.md'.length);
    if (!baseDir) return [];

    const stripped = stripCodeForLinkScan(markdown);
    const re = /\[([^\]]+)\]\(([^)]+)\)/g;
    const children = [];
    let m;

    while ((m = re.exec(stripped)) !== null) {
      if (m.index > 0 && stripped[m.index - 1] === '!') continue;
      const resolved = resolveSubtreeMarkdownFile(m[2], baseDir);
      if (!resolved || resolved === indexPage.file || seen.has(resolved)) continue;
      seen.add(resolved);
      children.push({
        file: resolved,
        route: fileToRoute(resolved),
        label: '',
        preferHeading: true
      });
    }
    return children;
  }

  function parseSidebarPages(markdown) {
    const pages = [];
    const seen = new Set();
    const add = (route, label) => {
      const file = routeToFile(route);
      if (seen.has(file)) return;
      seen.add(file);
      pages.push({
        file,
        route: fileToRoute(file),
        label: cleanInlineMarkdown(label),
        preferHeading: false
      });
    };

    const stripped = stripCodeForLinkScan(markdown);
    const re = /\[([^\]]+)\]\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(stripped)) !== null) {
      if (m.index > 0 && stripped[m.index - 1] === '!') continue;
      const label = m[1];
      const href = m[2].trim();
      if (!href || href.startsWith('#') || href.includes('://') || href.startsWith('mailto:')) {
        continue;
      }
      add(href, label);
    }
    if (!seen.has('README.md')) {
      seen.add('README.md');
      pages.unshift({ file: 'README.md', route: '/', label: 'Overview', preferHeading: false });
    }
    return { pages, seen };
  }

  function detectInactiveAdrStatus(route, markdown) {
    if (!/^\/adr\/.+/.test(route || '')) return '';
    const lines = String(markdown || '').split('\n');
    const limit = Math.min(lines.length, 30);
    let inFence = false;

    for (let i = 0; i < limit; i++) {
      const line = lines[i];
      if (/^\s*(?:```|~~~)/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const m = line.match(/^\s*[-*]?\s*(?:\*\*|__)?status(?:\*\*|__)?\s*:?\s*(?:\*\*|__)?\s*([^\n]+)/i);
      if (!m) continue;
      const norm = normalizeToken(cleanInlineMarkdown(m[1])).replace(/^[^a-z]+/, '');
      if (/^(?:superseded|substituid)/.test(norm)) return 'superseded';
      if (/^(?:deprecated|obsolet|depreciad)/.test(norm)) return 'deprecated';
      if (/^(?:rejected|rejeitad)/.test(norm)) return 'rejected';
      return '';
    }
    return '';
  }

  function indexMarkdownPage(page, markdown, maxDepth) {
    const lines = String(markdown || '').split('\n');
    const slugify = makeSlugger();
    const entries = [];
    const inactiveAdrStatus = detectInactiveAdrStatus(page.route, markdown);

    let pageTitle = !page.preferHeading && page.label ? page.label : '';
    let currentTitle = pageTitle || 'Overview';
    let currentSlug = '';
    let buf = [];
    let inFence = false;

    function flush() {
      const body = cleanBodyMarkdown(buf.join('\n'));
      if (body || currentSlug) {
        const entry = {
          page: pageTitle,
          title: currentTitle,
          route: page.route,
          slug: currentSlug,
          body
        };
        if (inactiveAdrStatus) {
          entry.adrStatus = inactiveAdrStatus;
        }
        entries.push(entry);
      }
      buf = [];
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        buf.push(line);
        continue;
      }
      if (!inFence) {
        const hm = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
        if (hm) {
          const level = hm[1].length;
          const rawHeading = hm[2];
          const cleanHeading = cleanInlineMarkdown(rawHeading);
          if (level <= maxDepth) {
            flush();
            if (level === 1 && (page.preferHeading || !pageTitle)) {
              pageTitle = cleanHeading;
              for (let j = 0; j < entries.length; j++) {
                if (!entries[j].page) entries[j].page = pageTitle;
              }
            }
            currentTitle = cleanHeading;
            // Docsify slugifies the HTML-escaped heading text (`&` -> `amp`, `<pkg>` -> `ltpkggt`).
            currentSlug = slugify(escapeHTML(cleanHeading));
            continue;
          }
        }
      }
      buf.push(line);
    }
    flush();

    if (!pageTitle) {
      const fallback = page.label || page.route.split('/').filter(Boolean).pop() || 'Overview';
      for (let j = 0; j < entries.length; j++) {
        if (!entries[j].page) entries[j].page = fallback;
      }
    }

    // Docsify's slugify keeps a global duplicate counter that it clears only after its own
    // compile; reset it so the next page render does not emit ids like `_2-decision-1`.
    if (window.Docsify && window.Docsify.slugify && typeof window.Docsify.slugify.clear === 'function') {
      window.Docsify.slugify.clear();
    }
    return entries;
  }

  function mapWithConcurrency(items, limit, worker) {
    if (!items.length) return Promise.resolve([]);
    const results = new Array(items.length);
    let cursor = 0;

    function next() {
      if (cursor >= items.length) return Promise.resolve();
      const idx = cursor++;
      return Promise.resolve()
        .then(() => worker(items[idx], idx))
        .then((res) => {
          results[idx] = res;
          return next();
        });
    }

    const count = Math.min(limit, items.length);
    const runners = [];
    for (let i = 0; i < count; i++) {
      runners.push(next());
    }
    return Promise.all(runners).then(() => results);
  }

  function buildSnippet(body, terms) {
    if (!body) return '';
    const lower = body.toLowerCase();
    let bestPos = -1;
    for (let i = 0; i < terms.length; i++) {
      const idx = lower.indexOf(terms[i]);
      if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
        bestPos = idx;
      }
    }
    const radius = 64;
    let start = bestPos > radius ? bestPos - radius : 0;
    let end = Math.min(body.length, start + 150);
    if (start > 0) {
      const nextSpace = body.indexOf(' ', start);
      if (nextSpace !== -1 && nextSpace < start + 20) start = nextSpace + 1;
    }
    if (end < body.length) {
      const prevSpace = body.lastIndexOf(' ', end);
      if (prevSpace > start + 60) end = prevSpace;
    }
    let slice = body.slice(start, end).trim();
    if (start > 0) slice = '...' + slice;
    if (end < body.length) slice = slice + '...';
    return slice;
  }

  function highlightTerms(text, terms) {
    const safe = escapeHTML(text);
    if (!terms.length) return safe;
    const sorted = [...terms].sort((a, b) => b.length - a.length);
    const re = new RegExp('(' + sorted.map(escapeRegExp).join('|') + ')', 'gi');
    return safe.replace(re, '<mark class="search-keyword">$1</mark>');
  }

  function searchEntries(entries, query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    if (!terms.length) return [];

    const isAdrQuery = /\badr\b/i.test(q) || /\b\d{4}\b/.test(q);
    const scored = [];

    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const titleLow = item.title.toLowerCase();
      const pageLow = item.page.toLowerCase();
      const bodyLow = item.body.toLowerCase();
      const combined = pageLow + ' ' + titleLow + ' ' + bodyLow;

      let matchedAll = true;
      for (let t = 0; t < terms.length; t++) {
        if (!combined.includes(terms[t])) {
          matchedAll = false;
          break;
        }
      }
      if (!matchedAll) continue;

      let score = 0;
      if (titleLow.includes(q)) score += 60;
      if (pageLow.includes(q)) score += 30;
      if (bodyLow.includes(q)) score += 16;
      for (let t = 0; t < terms.length; t++) {
        if (titleLow.includes(terms[t])) score += 22;
        if (pageLow.includes(terms[t])) score += 10;
        if (bodyLow.includes(terms[t])) score += 4;
      }

      if (!isAdrQuery) {
        if (item.adrStatus) {
          score *= 0.75;
        } else if (!String(item.route || '').startsWith('/adr/')) {
          score += 2;
        }
      }

      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, MAX_RESULTS).map((s) => ({
      item: s.item,
      terms
    }));
  }

  function searchPlugin(hook) {
    const cfg = (window.$docsify && window.$docsify.search) || {};
    const namespace = cfg.namespace || (window.$docsify && window.$docsify.name) || 'docs';
    const maxAge = typeof cfg.maxAge === 'number' ? cfg.maxAge : 86400000;
    const maxDepth = typeof cfg.depth === 'number' ? cfg.depth : 3;
    const placeholder = cfg.placeholder || 'Search documentation';
    const noData = cfg.noData || 'No results found';
    const indexingLabel = cfg.indexing || 'Indexing...';

    const indexKey = 'faber.search.index:' + namespace;
    const expiresKey = 'faber.search.expires:' + namespace;

    let indexEntries = null;
    let basePromise = null;
    let childrenPromise = null;
    let pendingChildren = [];
    let isFullIndex = false;
    let wantFullIndex = false;
    let mounted = false;
    let selectedIdx = -1;
    let currentLinks = [];
    let inputEl = null;
    let clearBtn = null;
    let shortcutEl = null;
    let panelEl = null;

    function readCache() {
      try {
        const exp = Number(window.localStorage.getItem(expiresKey) || '0');
        if (!exp || Date.now() > exp) return null;
        const raw = window.localStorage.getItem(indexKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.v !== INDEX_VERSION || !Array.isArray(parsed.entries)) return null;
        return parsed.entries;
      } catch (_) {
        return null;
      }
    }

    function writeCache(entries) {
      try {
        const payload = JSON.stringify({ v: INDEX_VERSION, entries });
        window.localStorage.setItem(indexKey, payload);
        window.localStorage.setItem(expiresKey, String(Date.now() + maxAge));
      } catch (_) {
        // Stay functional in-memory on QuotaExceededError without leaving partial cache keys.
        try {
          window.localStorage.removeItem(indexKey);
          window.localStorage.removeItem(expiresKey);
        } catch (__) {}
      }
    }

    function loadChildIndex() {
      if (isFullIndex) return Promise.resolve(indexEntries || []);
      if (childrenPromise) return childrenPromise;

      const batch = pendingChildren.slice();
      pendingChildren = [];
      if (!batch.length) {
        isFullIndex = true;
        writeCache(indexEntries || []);
        return Promise.resolve(indexEntries || []);
      }

      childrenPromise = mapWithConcurrency(batch, CONCURRENCY, (page) =>
        fetchText(page.file)
          .then((md) => indexMarkdownPage(page, md, maxDepth))
          .catch(() => [])
      )
        .then((nested) => {
          const childEntries = nested.flat();
          indexEntries = (indexEntries || []).concat(childEntries);
          isFullIndex = true;
          writeCache(indexEntries);
          return indexEntries;
        })
        .catch(() => {
          isFullIndex = true;
          return indexEntries || [];
        });

      return childrenPromise;
    }

    function loadBaseIndex() {
      if (isFullIndex && indexEntries) return Promise.resolve(indexEntries);
      if (basePromise) return basePromise;

      const cached = readCache();
      if (cached) {
        indexEntries = cached;
        isFullIndex = true;
        return Promise.resolve(indexEntries);
      }

      basePromise = fetchText('_sidebar.md')
        .then((sidebarMd) => {
          const { pages, seen } = parseSidebarPages(sidebarMd);
          return mapWithConcurrency(pages, CONCURRENCY, (page) =>
            fetchText(page.file)
              .then((md) => ({ page, md }))
              .catch(() => ({ page, md: '' }))
          ).then((fetched) => {
            const baseEntries = [];
            const discoveredChildren = [];

            for (let i = 0; i < fetched.length; i++) {
              const { page, md } = fetched[i];
              baseEntries.push(...indexMarkdownPage(page, md, maxDepth));
              if (page.file.endsWith('/README.md') && md) {
                discoveredChildren.push(...extractDirectoryChildPages(page, md, seen));
              }
            }

            indexEntries = baseEntries;
            const totalDiscovered = pages.length + discoveredChildren.length;

            if (!discoveredChildren.length) {
              isFullIndex = true;
              writeCache(indexEntries);
              return indexEntries;
            }

            pendingChildren = discoveredChildren;
            if (totalDiscovered <= LAZY_CHILD_THRESHOLD || wantFullIndex) {
              return loadChildIndex();
            }

            return indexEntries;
          });
        })
        .catch(() => {
          indexEntries = indexEntries || [];
          isFullIndex = true;
          return indexEntries;
        });

      return basePromise;
    }

    function loadIndex(requireFull) {
      if (requireFull) wantFullIndex = true;
      if (isFullIndex && indexEntries) return Promise.resolve(indexEntries);
      return loadBaseIndex().then((entries) => {
        if (requireFull && !isFullIndex) {
          return loadChildIndex();
        }
        return entries;
      });
    }

    function updateSelection(nextIdx) {
      if (!currentLinks.length) {
        selectedIdx = -1;
        return;
      }
      const len = currentLinks.length;
      selectedIdx = ((nextIdx % len) + len) % len;
      currentLinks.forEach((card, idx) => {
        const active = idx === selectedIdx;
        card.classList.toggle('is-selected', active);
        card.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) {
          card.scrollIntoView({ block: 'nearest' });
        }
      });
    }

    function clearSearch(keepFocus) {
      if (!inputEl) return;
      inputEl.value = '';
      clearBtn.classList.remove('show');
      if (shortcutEl) shortcutEl.classList.remove('is-hidden');
      panelEl.classList.remove('show');
      panelEl.innerHTML = '';
      currentLinks = [];
      selectedIdx = -1;
      if (keepFocus) inputEl.focus();
    }

    function navigateToResult(href) {
      if (!href) return;
      window.location.hash = href;
      if (window.innerWidth <= 768 && document.body.classList.contains('close')) {
        document.body.classList.remove('close');
      }
    }

    function renderMatchList(entries, trimmed, stillIndexing) {
      const matches = searchEntries(entries, trimmed);
      if (!matches.length) {
        if (stillIndexing) {
          panelEl.innerHTML = '<p class="empty search-indexing">' + escapeHTML(indexingLabel) + '</p>';
        } else {
          panelEl.innerHTML = '<p class="empty">' + escapeHTML(noData) + '</p>';
        }
        panelEl.classList.add('show');
        currentLinks = [];
        selectedIdx = -1;
        return;
      }

      const html = matches
        .map(({ item, terms }) => {
          const href =
            '#' +
            item.route +
            (item.slug ? '?id=' + encodeURIComponent(item.slug) : '');
          const snippet = buildSnippet(item.body, terms);
          const showPageBadge = item.page && item.page.toLowerCase() !== item.title.toLowerCase();
          return (
            '<div class="matching-post" role="option" aria-selected="false">' +
            '<a href="' +
            escapeHTML(href) +
            '">' +
            (showPageBadge
              ? '<span class="matching-post-page">' + highlightTerms(item.page, terms) + '</span>'
              : '') +
            '<h2>' +
            highlightTerms(item.title, terms) +
            '</h2>' +
            (snippet ? '<p>' + highlightTerms(snippet, terms) + '</p>' : '') +
            '</a>' +
            '</div>'
          );
        })
        .join('');

      const footer = stillIndexing
        ? '<p class="search-indexing">' + escapeHTML(indexingLabel) + '</p>'
        : '';

      panelEl.innerHTML = html + footer;
      panelEl.classList.add('show');
      currentLinks = Array.from(panelEl.querySelectorAll('.matching-post'));
      selectedIdx = -1;
    }

    function renderResults(query) {
      const trimmed = query.trim();
      clearBtn.classList.toggle('show', trimmed.length > 0);
      if (shortcutEl) shortcutEl.classList.toggle('is-hidden', trimmed.length > 0);

      if (!trimmed) {
        panelEl.classList.remove('show');
        panelEl.innerHTML = '';
        currentLinks = [];
        selectedIdx = -1;
        return;
      }

      if (isFullIndex && indexEntries) {
        renderMatchList(indexEntries, trimmed, false);
        return;
      }

      // Show partial results or subtle indexing notice; never flash false "No results found" while indexing.
      if (indexEntries && indexEntries.length) {
        renderMatchList(indexEntries, trimmed, true);
      } else {
        panelEl.innerHTML = '<p class="empty search-indexing">' + escapeHTML(indexingLabel) + '</p>';
        panelEl.classList.add('show');
        currentLinks = [];
        selectedIdx = -1;
      }

      loadIndex(true).then((entries) => {
        if (!inputEl || inputEl.value.trim() !== trimmed) return;
        renderMatchList(entries, trimmed, false);
      });
    }

    function mountSearch() {
      if (mounted) return;
      const sidebar = document.querySelector('.sidebar');
      if (!sidebar) return;
      mounted = true;

      const wrap = document.createElement('div');
      wrap.className = 'search';

      const inputWrap = document.createElement('div');
      inputWrap.className = 'input-wrap';

      inputEl = document.createElement('input');
      inputEl.type = 'search';
      inputEl.autocomplete = 'off';
      inputEl.spellcheck = false;
      inputEl.placeholder = placeholder;
      inputEl.setAttribute('aria-label', placeholder);

      const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
      shortcutEl = document.createElement('kbd');
      shortcutEl.className = 'search-shortcut';
      shortcutEl.setAttribute('aria-hidden', 'true');
      shortcutEl.textContent = isMac ? '⌘K' : 'Ctrl K';

      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'clear-button';
      clearBtn.setAttribute('aria-label', 'Clear search');
      clearBtn.innerHTML = '&times;';

      panelEl = document.createElement('div');
      panelEl.className = 'results-panel';
      panelEl.setAttribute('role', 'listbox');

      inputWrap.append(inputEl, shortcutEl, clearBtn);
      wrap.append(inputWrap, panelEl);

      const nav = sidebar.querySelector('.sidebar-nav');
      if (nav) sidebar.insertBefore(wrap, nav);
      else sidebar.appendChild(wrap);

      let debounceTimer = null;
      inputEl.addEventListener('input', () => {
        if (debounceTimer !== null) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(() => {
          debounceTimer = null;
          renderResults(inputEl.value);
        }, 70);
      });

      inputEl.addEventListener('focus', () => {
        loadIndex(true);
      });

      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          if (!currentLinks.length) return;
          e.preventDefault();
          updateSelection(selectedIdx + 1);
        } else if (e.key === 'ArrowUp') {
          if (!currentLinks.length) return;
          e.preventDefault();
          updateSelection(selectedIdx <= 0 ? currentLinks.length - 1 : selectedIdx - 1);
        } else if (e.key === 'Enter') {
          if (!currentLinks.length) return;
          e.preventDefault();
          const targetCard = currentLinks[selectedIdx >= 0 ? selectedIdx : 0];
          const link = targetCard && targetCard.querySelector('a');
          if (link) navigateToResult(link.getAttribute('href'));
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (inputEl.value) clearSearch(true);
          else inputEl.blur();
        }
      });

      clearBtn.addEventListener('click', () => clearSearch(true));

      panelEl.addEventListener('click', (e) => {
        const a = e.target && e.target.closest && e.target.closest('a');
        if (!a) return;
        if (window.innerWidth <= 768 && document.body.classList.contains('close')) {
          document.body.classList.remove('close');
        }
      });

      window.addEventListener('keydown', (e) => {
        const tag = (e.target && e.target.tagName) || '';
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          (e.target && e.target.isContentEditable);

        const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
        const isSlash = !isEditable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/';

        if (!isCmdK && !isSlash) return;
        e.preventDefault();

        // Ensure sidebar is visible on desktop or mobile before focusing search.
        if (window.innerWidth <= 768) {
          if (!document.body.classList.contains('close')) {
            document.body.classList.add('close');
          }
        } else if (document.body.classList.contains('close')) {
          document.body.classList.remove('close');
        }
        inputEl.focus();
        inputEl.select();
        loadIndex(true);
      });

      // Warm base index (and children if <= 30 pages) quietly after initial paint.
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => loadIndex(false), { timeout: 2500 });
      } else {
        window.setTimeout(() => loadIndex(false), 800);
      }
    }

    hook.mounted(mountSearch);
    hook.ready(mountSearch);
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(searchPlugin);
})();
