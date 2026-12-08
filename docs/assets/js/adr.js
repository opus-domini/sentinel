/* Faber Docsify ADR scalability plugin (O(1) sidebar count pill, filterable catalog, breadcrumbs, metadata cards & prev/next pager) */
(function () {
  const PAGE_SIZE = 25;
  const STATUS_ORDER = ['all', 'accepted', 'proposed', 'superseded', 'deprecated', 'rejected', 'other'];

  const ARROW_LEFT_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>';
  const ARROW_RIGHT_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>';
  const SORT_DESC_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 6h13"/><path d="M3 12h9"/><path d="M3 18h5"/><path d="M18 6v12"/><path d="M15 15l3 3 3-3"/></svg>';
  const SORT_ASC_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 6h5"/><path d="M3 12h9"/><path d="M3 18h13"/><path d="M18 18V6"/><path d="M15 9l3-3 3 3"/></svg>';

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

  function buildI18n() {
    const custom = (window.$docsify && window.$docsify.adrI18n) || {};
    const customStatuses = custom.statusNames || {};
    return {
      filterPlaceholder: custom.filterPlaceholder || 'Filter by ID or keyword...',
      filterAriaLabel: custom.filterAriaLabel || 'Filter ADRs',
      clearFilter: custom.clearFilter || 'Clear filter',
      allStatuses: custom.allStatuses || 'All',
      sortNewest: custom.sortNewest || 'Newest first',
      sortOldest: custom.sortOldest || 'Oldest first',
      sortToggleAriaLabel: custom.sortToggleAriaLabel || 'Toggle chronological sort order',
      countOf: custom.countOf || '{shown} of {total}',
      showingOf: custom.showingOf || 'Showing {shown} of {total} ADRs',
      loadMore: custom.loadMore || 'Load {count} more',
      showAll: custom.showAll || 'Show all ({total})',
      emptyFilter: custom.emptyFilter || 'No ADRs match the current filters.',
      resetFilters: custom.resetFilters || 'Reset filters',
      breadcrumbRoot: custom.breadcrumbRoot || 'Decisions (ADRs)',
      positionOf: custom.positionOf || '{index} of {total}',
      previousAdr: custom.previousAdr || 'Previous ADR',
      nextAdr: custom.nextAdr || 'Next ADR',
      allDecisions: custom.allDecisions || 'All Decisions',
      relatedLabel: custom.relatedLabel || 'Related',
      statusLabel: custom.statusLabel || 'Status',
      dateLabel: custom.dateLabel || 'Date',
      sidebarCountAria: custom.sidebarCountAria || '{label} ({count} decisions)',
      statusNames: {
        accepted: customStatuses.accepted || 'Accepted',
        proposed: customStatuses.proposed || 'Proposed',
        superseded: customStatuses.superseded || 'Superseded',
        deprecated: customStatuses.deprecated || 'Deprecated',
        rejected: customStatuses.rejected || 'Rejected'
      }
    };
  }

  function fmt(template, vars) {
    return String(template || '').replace(/\{(\w+)\}/g, (_, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : ''
    );
  }

  function normalizeToken(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function cleanInlineMarkdown(text) {
    return String(text || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*|_)(.*?)\1/g, '$2')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function classifyStatus(rawText, i18n) {
    const cleaned = String(rawText || '').trim();
    const firstWordMatch = cleaned.match(/^([A-Za-z\u00c0-\u024f-]+)/);
    const rawWord = firstWordMatch ? firstWordMatch[1] : cleaned;
    const norm = normalizeToken(rawWord);

    if (/^(?:accepted|aceit[ao]|aprovad[ao])$/.test(norm)) {
      return { key: 'accepted', label: i18n.statusNames.accepted, rawWord, inactive: false, warn: false };
    }
    if (/^(?:proposed|propost[ao]|draft|rascunho)$/.test(norm)) {
      return { key: 'proposed', label: i18n.statusNames.proposed, rawWord, inactive: false, warn: false };
    }
    if (/^(?:superseded|substituid[ao])$/.test(norm)) {
      return { key: 'superseded', label: i18n.statusNames.superseded, rawWord, inactive: true, warn: true };
    }
    if (/^(?:deprecated|obsolet[ao]|depreciad[ao])$/.test(norm)) {
      return { key: 'deprecated', label: i18n.statusNames.deprecated, rawWord, inactive: true, warn: true };
    }
    if (/^(?:rejected|rejeitad[ao])$/.test(norm)) {
      return { key: 'rejected', label: i18n.statusNames.rejected, rawWord, inactive: true, warn: false };
    }
    return {
      key: 'other',
      label: rawWord || cleaned || i18n.statusLabel,
      rawWord,
      inactive: false,
      warn: false
    };
  }

  function createStatusPill(statusInfo, displayText) {
    const pill = document.createElement('span');
    pill.className = 'adr-pill adr-pill--' + statusInfo.key;

    const dot = document.createElement('span');
    dot.className = 'adr-pill-dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'adr-pill-text';
    text.textContent = displayText || statusInfo.label;

    pill.append(dot, text);
    return pill;
  }

  function resolveAdrHrefToRoute(rawHref) {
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

    const combined = href.startsWith('/') ? href.replace(/^\/+/, '') : 'adr/' + href;
    const parts = combined.split('/');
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
    if (stack.length < 2 || stack[0] !== 'adr') return '';

    const last = stack[stack.length - 1].replace(/\.md$/i, '');
    if (!last || /^README$/i.test(last)) return '';
    stack[stack.length - 1] = last;
    return '/' + stack.join('/');
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

    const cells = [];
    let current = '';
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
        current += '|';
        i++;
      } else if (ch === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  }

  function isSeparatorCells(cells) {
    if (!cells.length) return false;
    for (let i = 0; i < cells.length; i++) {
      if (!/^:?-{2,}:?$/.test(cells[i])) return false;
    }
    return true;
  }

  function extractFirstLink(cell) {
    const re = /\[([^\]]+)\]\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(cell)) !== null) {
      if (m.index > 0 && cell[m.index - 1] === '!') continue;
      return { text: m[1], href: m[2] };
    }
    return null;
  }

  function extractAdrId(text, route, fallbackOrder) {
    const textMatch = String(text || '').match(/\b(\d{3,5})\b/);
    if (textMatch) return textMatch[1];
    const routeMatch = String(route || '').match(/\/adr\/(\d{2,5})-/);
    if (routeMatch) return routeMatch[1];
    return String(fallbackOrder + 1).padStart(4, '0');
  }

  function stripCodeFences(markdown) {
    const lines = String(markdown || '').split('\n');
    const out = [];
    let fence = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(/^\s*(`{3,}|~{3,})/);
      if (m) {
        const ch = m[1][0];
        if (!fence) {
          fence = ch;
          continue;
        }
        if (fence === ch) {
          fence = '';
          continue;
        }
      }
      if (!fence) out.push(line);
    }
    return out;
  }

  function parseCatalogMarkdown(markdown) {
    const lines = stripCodeFences(markdown);
    const entries = [];
    const seenRoutes = new Set();

    // Strategy 1: Parse GFM tables (supports link in Column 2 OR Column 1).
    let inTable = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.includes('|')) {
        inTable = false;
        continue;
      }
      const cells = splitTableRow(line);
      if (cells.length < 2) continue;
      if (isSeparatorCells(cells)) {
        inTable = true;
        continue;
      }
      if (!inTable) {
        // Peek ahead: if the next line is a separator row, this is the table header.
        const nextLine = (lines[i + 1] || '').trim();
        if (nextLine.includes('|') && isSeparatorCells(splitTableRow(nextLine))) {
          continue;
        }
      }

      const col1Link = extractFirstLink(cells[1]);
      const col0Link = extractFirstLink(cells[0]);
      const chosenLink =
        (col1Link && resolveAdrHrefToRoute(col1Link.href) ? { link: col1Link, col: 1 } : null) ||
        (col0Link && resolveAdrHrefToRoute(col0Link.href) ? { link: col0Link, col: 0 } : null);
      if (!chosenLink) continue;

      const route = resolveAdrHrefToRoute(chosenLink.link.href);
      if (!route || seenRoutes.has(route)) continue;
      seenRoutes.add(route);

      const order = entries.length;
      const id = extractAdrId(cleanInlineMarkdown(cells[0]), route, order);
      const num = parseInt(id, 10);
      let title =
        chosenLink.col === 1
          ? cleanInlineMarkdown(chosenLink.link.text)
          : cleanInlineMarkdown(cells[1]) || cleanInlineMarkdown(chosenLink.link.text);
      title = title.replace(/^ADR\s+\d+\s*[:\-]\s*/i, '').trim() || title;

      entries.push({
        id,
        num: Number.isFinite(num) ? num : order + 1,
        order,
        route,
        title,
        status: cells[2] ? cleanInlineMarkdown(cells[2]) : '',
        date: cells[3] ? cleanInlineMarkdown(cells[3]) : ''
      });
    }

    // Strategy 2: Graceful fallback for legacy bullet-list ADR indexes.
    if (!entries.length) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!/^\s*[-*]\s+/.test(line)) continue;
        const link = extractFirstLink(line);
        if (!link) continue;
        const route = resolveAdrHrefToRoute(link.href);
        if (!route || seenRoutes.has(route)) continue;
        seenRoutes.add(route);

        const order = entries.length;
        const cleanText = cleanInlineMarkdown(link.text);
        const id = extractAdrId(cleanText, route, order);
        const num = parseInt(id, 10);
        const title = cleanText.replace(/^ADR\s+\d+\s*[:\-]\s*/i, '').trim() || cleanText;

        entries.push({
          id,
          num: Number.isFinite(num) ? num : order + 1,
          order,
          route,
          title,
          status: '',
          date: ''
        });
      }
    }

    // Canonical ascending chronological order for prev/next navigation.
    entries.sort((a, b) => a.num - b.num || a.order - b.order);
    return entries;
  }

  function normalizeRoutePath(rawPath) {
    let p = String(rawPath || '/').split('#')[0].split('?')[0].trim();
    if (!p.startsWith('/')) p = '/' + p;
    p = p.replace(/\.md$/i, '');
    return p;
  }

  function getAdrRouteInfo(vm) {
    const raw =
      (vm && vm.route && vm.route.path) ||
      (window.location.hash ? window.location.hash.slice(1) : '/');
    const clean = normalizeRoutePath(raw);
    if (clean === '/adr' || clean === '/adr/' || /^\/adr\/README$/i.test(clean)) {
      return { kind: 'index', route: '/adr/' };
    }
    const detailMatch = clean.match(/^\/adr\/([^/]+)$/);
    if (detailMatch) {
      return { kind: 'detail', route: clean, slug: detailMatch[1] };
    }
    return { kind: 'other', route: clean };
  }

  function getSidebarAdrLink() {
    return (
      document.querySelector('.sidebar-nav a[href="#/adr/"]') ||
      document.querySelector('.sidebar-nav a[href="#/adr"]')
    );
  }

  function getNamespace() {
    const cfg = window.$docsify || {};
    return (cfg.search && cfg.search.namespace) || cfg.name || 'docs';
  }

  function readSessionState(storageKey) {
    const defaults = { q: '', status: 'all', sort: 'newest' };
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        q: typeof parsed.q === 'string' ? parsed.q : '',
        status: typeof parsed.status === 'string' ? parsed.status : 'all',
        sort: parsed.sort === 'oldest' ? 'oldest' : 'newest'
      };
    } catch (_) {
      return defaults;
    }
  }

  function writeSessionState(storageKey, state) {
    try {
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({ q: state.q, status: state.status, sort: state.sort })
      );
    } catch (_) {}
  }

  function applyQueryOverrides(state, vm, i18n) {
    const query = (vm && vm.route && vm.route.query) || {};
    if (typeof query.q === 'string') {
      state.q = query.q;
    }
    if (typeof query.status === 'string' && query.status.trim()) {
      const raw = normalizeToken(query.status);
      if (raw === 'all' || raw === 'todos') {
        state.status = 'all';
      } else {
        state.status = classifyStatus(query.status, i18n).key;
      }
    }
    if (typeof query.sort === 'string' && query.sort.trim()) {
      const rawSort = normalizeToken(query.sort);
      if (rawSort === 'oldest' || rawSort === 'asc') state.sort = 'oldest';
      else if (rawSort === 'newest' || rawSort === 'desc') state.sort = 'newest';
    }
  }

  function isBalancedOuterParens(text) {
    if (!text || text[0] !== '(' || text[text.length - 1] !== ')') return false;
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
      if (depth === 0 && i < text.length - 1) return false;
    }
    return depth === 0;
  }

  function stripOuterParensFromFragment(frag) {
    const fullText = (frag.textContent || '').trim();
    if (!isBalancedOuterParens(fullText)) return;

    // Trim opening "(" from the first non-empty text node.
    const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT, null);
    let firstText = null;
    let lastText = null;
    let node = walker.nextNode();
    while (node) {
      if (node.nodeValue && node.nodeValue.trim().length > 0) {
        if (!firstText) firstText = node;
        lastText = node;
      }
      node = walker.nextNode();
    }
    if (!firstText || !lastText) return;

    firstText.nodeValue = firstText.nodeValue.replace(/^\s*\(\s*/, '');
    if (firstText.nodeValue.length > 0) {
      firstText.nodeValue =
        firstText.nodeValue[0].toUpperCase() + firstText.nodeValue.slice(1);
    }
    lastText.nodeValue = lastText.nodeValue.replace(/\s*\)\s*$/, '');
  }

  function extractStatusWordAndNote(container, i18n) {
    const frag = document.createDocumentFragment();
    while (container.firstChild) {
      frag.appendChild(container.firstChild);
    }

    // Locate first non-whitespace text node to extract the primary status word.
    const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT, null);
    let firstText = null;
    let node = walker.nextNode();
    while (node) {
      if (node.nodeValue && node.nodeValue.trim().length > 0) {
        firstText = node;
        break;
      }
      node = walker.nextNode();
    }

    let statusWord = '';
    if (firstText) {
      const m = firstText.nodeValue.match(/^\s*([A-Za-z\u00c0-\u024f-]+)([\s\S]*)$/);
      if (m) {
        statusWord = m[1];
        firstText.nodeValue = m[2].replace(/^\s+/, '');
      } else {
        statusWord = firstText.nodeValue.trim();
        firstText.nodeValue = '';
      }
    }

    const statusInfo = classifyStatus(statusWord, i18n);
    const hasNote = (frag.textContent || '').trim().length > 0 || Boolean(frag.querySelector('a, code'));
    if (hasNote) {
      stripOuterParensFromFragment(frag);
    }
    return { statusInfo, displayWord: statusWord || statusInfo.label, noteFrag: hasNote ? frag : null };
  }

  function enhanceCatalogTable(section, table, vm, i18n, storageKey) {
    if (table.dataset.adrEnhanced === '1') return;
    table.dataset.adrEnhanced = '1';
    table.classList.add('adr-catalog-table');

    const tbody = table.querySelector('tbody');
    if (!tbody) return;

    const headerCells = Array.from(table.querySelectorAll('thead th')).map((th) =>
      (th.textContent || '').trim()
    );
    const defaultLabels = ['ID', 'Decision', 'Status', 'Date', 'Relationships'];

    const colClasses = ['adr-col-id', 'adr-col-decision', 'adr-col-status', 'adr-col-date', 'adr-col-rel'];
    const rawRows = Array.from(tbody.querySelectorAll('tr'));
    const rows = [];
    const presentStatusKeys = new Set();

    rawRows.forEach((tr, idx) => {
      const cells = Array.from(tr.children).filter((el) => el.tagName === 'TD');
      if (cells.length < 2) return;

      cells.forEach((td, cIdx) => {
        if (colClasses[cIdx]) td.classList.add(colClasses[cIdx]);
        td.setAttribute('data-label', headerCells[cIdx] || defaultLabels[cIdx] || '');
      });

      const idCell = cells[0];
      const decisionCell = cells[1];
      const statusCell = cells[2] || null;
      const dateCell = cells[3] || null;
      const relCell = cells[4] || null;

      // Support links in Column 2 (canonical) OR Column 1 (legacy tables).
      const idLink = idCell.querySelector('a[href]');
      let decisionLink = decisionCell.querySelector('a[href]');
      let targetHref = (decisionLink && decisionLink.getAttribute('href')) || '';

      if (!decisionLink && idLink) {
        targetHref = idLink.getAttribute('href') || '';
        const newLink = document.createElement('a');
        newLink.setAttribute('href', targetHref);
        newLink.className = 'adr-decision-link';
        while (decisionCell.firstChild) {
          newLink.appendChild(decisionCell.firstChild);
        }
        decisionCell.appendChild(newLink);
        decisionLink = newLink;
      } else if (decisionLink) {
        decisionLink.classList.add('adr-decision-link');
      }

      const rawIdText = (idCell.textContent || '').trim();
      const idNumMatch = rawIdText.match(/\b(\d{3,5})\b/) || targetHref.match(/\/adr\/(\d{2,5})-/);
      const displayId = idNumMatch ? idNumMatch[1] : rawIdText;
      const num = idNumMatch ? parseInt(idNumMatch[1], 10) : idx + 1;
      idCell.textContent = displayId;

      let statusKey = 'other';
      let inactive = false;
      if (statusCell) {
        const cloneHolder = document.createElement('span');
        while (statusCell.firstChild) cloneHolder.appendChild(statusCell.firstChild);
        const extracted = extractStatusWordAndNote(cloneHolder, i18n);
        statusKey = extracted.statusInfo.key;
        inactive = extracted.statusInfo.inactive;
        presentStatusKeys.add(statusKey);

        statusCell.appendChild(createStatusPill(extracted.statusInfo, extracted.displayWord));
        if (extracted.noteFrag) {
          const noteSpan = document.createElement('span');
          noteSpan.className = 'adr-status-note';
          noteSpan.appendChild(extracted.noteFrag);
          statusCell.appendChild(noteSpan);
        }
      }

      if (dateCell) {
        dateCell.textContent = (dateCell.textContent || '').trim();
      }

      if (relCell) {
        const relText = (relCell.textContent || '').trim();
        if (!relText || relText === '-' || relText === 'N/A') {
          relCell.classList.add('adr-col-empty');
        }
      }

      if (inactive) {
        tr.classList.add('is-inactive');
      }

      rows.push({
        tr,
        num,
        order: idx,
        statusKey,
        searchText: normalizeToken(tr.textContent)
      });
    });

    if (!rows.length) return;

    const state = readSessionState(storageKey);
    applyQueryOverrides(state, vm, i18n);
    if (state.status !== 'all' && !presentStatusKeys.has(state.status)) {
      state.status = 'all';
    }

    let visibleLimit = PAGE_SIZE;

    // Build interactive toolbar.
    const toolbar = document.createElement('div');
    toolbar.className = 'adr-toolbar';
    toolbar.setAttribute('role', 'region');
    toolbar.setAttribute('aria-label', i18n.filterAriaLabel);

    const topRow = document.createElement('div');
    topRow.className = 'adr-toolbar-row adr-toolbar-top';

    const filterWrap = document.createElement('div');
    filterWrap.className = 'adr-filter-wrap';

    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'adr-filter-input';
    filterInput.autocomplete = 'off';
    filterInput.spellcheck = false;
    filterInput.placeholder = i18n.filterPlaceholder;
    filterInput.setAttribute('aria-label', i18n.filterAriaLabel);
    filterInput.value = state.q;

    const countBadge = document.createElement('span');
    countBadge.className = 'adr-filter-count';
    countBadge.setAttribute('aria-live', 'polite');

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'adr-filter-clear';
    clearBtn.setAttribute('aria-label', i18n.clearFilter);
    clearBtn.innerHTML = '&times;';

    filterWrap.append(filterInput, countBadge, clearBtn);

    const sortBtn = document.createElement('button');
    sortBtn.type = 'button';
    sortBtn.className = 'adr-sort-btn';
    sortBtn.title = i18n.sortToggleAriaLabel;

    topRow.append(filterWrap, sortBtn);
    toolbar.appendChild(topRow);

    // Status filter pills (only present statuses + All).
    const pillsRow = document.createElement('div');
    pillsRow.className = 'adr-toolbar-row adr-status-pills';
    pillsRow.setAttribute('role', 'group');
    pillsRow.setAttribute('aria-label', i18n.statusLabel);

    const pillButtons = [];
    const pillKeys = STATUS_ORDER.filter((k) => k === 'all' || presentStatusKeys.has(k));

    if (pillKeys.length > 1) {
      pillKeys.forEach((key) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'adr-status-pill adr-status-pill--' + key;
        btn.dataset.statusKey = key;

        if (key !== 'all') {
          const dot = document.createElement('span');
          dot.className = 'adr-pill-dot';
          dot.setAttribute('aria-hidden', 'true');
          btn.appendChild(dot);
        }

        const labelSpan = document.createElement('span');
        labelSpan.className = 'adr-status-pill-label';
        labelSpan.textContent =
          key === 'all' ? i18n.allStatuses : i18n.statusNames[key] || key;

        const numSpan = document.createElement('span');
        numSpan.className = 'adr-status-pill-count';

        btn.append(labelSpan, numSpan);
        btn.addEventListener('click', () => {
          state.status = key;
          visibleLimit = PAGE_SIZE;
          writeSessionState(storageKey, state);
          render();
        });

        pillsRow.appendChild(btn);
        pillButtons.push({ key, btn, numSpan });
      });
      toolbar.appendChild(pillsRow);
    }

    // Empty state card.
    const emptyState = document.createElement('div');
    emptyState.className = 'adr-empty-state';
    emptyState.hidden = true;

    const emptyText = document.createElement('p');
    emptyText.textContent = i18n.emptyFilter;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'adr-action-btn';
    resetBtn.textContent = i18n.resetFilters;
    resetBtn.addEventListener('click', () => {
      state.q = '';
      state.status = 'all';
      filterInput.value = '';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
      filterInput.focus();
    });

    emptyState.append(emptyText, resetBtn);

    // Progressive windowing bar (zero chrome for N <= 25).
    const windowBar = document.createElement('div');
    windowBar.className = 'adr-window-bar';
    windowBar.hidden = true;

    const windowInfo = document.createElement('span');
    windowInfo.className = 'adr-window-info';

    const windowActions = document.createElement('div');
    windowActions.className = 'adr-window-actions';

    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.type = 'button';
    loadMoreBtn.className = 'adr-action-btn adr-action-btn--primary';
    loadMoreBtn.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      render();
    });

    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'adr-action-btn';
    showAllBtn.addEventListener('click', () => {
      visibleLimit = Infinity;
      render();
    });

    windowActions.append(loadMoreBtn, showAllBtn);
    windowBar.append(windowInfo, windowActions);

    table.parentNode.insertBefore(toolbar, table);
    table.parentNode.insertBefore(emptyState, table.nextSibling);
    table.parentNode.insertBefore(windowBar, emptyState.nextSibling);

    function updateSortButton() {
      const isNewest = state.sort === 'newest';
      sortBtn.dataset.sort = state.sort;
      sortBtn.innerHTML =
        (isNewest ? SORT_DESC_SVG : SORT_ASC_SVG) +
        '<span>' +
        (isNewest ? i18n.sortNewest : i18n.sortOldest) +
        '</span>';
    }

    function render() {
      const qNorm = normalizeToken(state.q);
      const terms = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

      const hasQuery = state.q.trim().length > 0;
      filterWrap.classList.toggle('has-value', hasQuery);
      clearBtn.hidden = !hasQuery;

      const textMatched = [];
      const countsByStatus = Object.create(null);

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let ok = true;
        for (let t = 0; t < terms.length; t++) {
          if (!row.searchText.includes(terms[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        textMatched.push(row);
        countsByStatus[row.statusKey] = (countsByStatus[row.statusKey] || 0) + 1;
      }

      pillButtons.forEach(({ key, btn, numSpan }) => {
        const active = state.status === key;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        numSpan.textContent = String(key === 'all' ? textMatched.length : countsByStatus[key] || 0);
      });

      const matching =
        state.status === 'all'
          ? textMatched.slice()
          : textMatched.filter((r) => r.statusKey === state.status);

      matching.sort((a, b) =>
        state.sort === 'oldest'
          ? a.num - b.num || a.order - b.order
          : b.num - a.num || b.order - a.order
      );

      const visible =
        rows.length <= PAGE_SIZE ? matching : matching.slice(0, visibleLimit);

      const frag = document.createDocumentFragment();
      for (let i = 0; i < visible.length; i++) {
        frag.appendChild(visible[i].tr);
      }
      tbody.textContent = '';
      tbody.appendChild(frag);

      countBadge.textContent = fmt(i18n.countOf, {
        shown: matching.length,
        total: rows.length
      });

      updateSortButton();

      const isEmpty = matching.length === 0;
      table.hidden = isEmpty;
      emptyState.hidden = !isEmpty;

      const showWindowBar = rows.length > PAGE_SIZE && matching.length > visible.length;
      windowBar.hidden = !showWindowBar;
      if (showWindowBar) {
        const remaining = matching.length - visible.length;
        const nextBatch = Math.min(PAGE_SIZE, remaining);
        windowInfo.textContent = fmt(i18n.showingOf, {
          shown: visible.length,
          total: matching.length
        });
        loadMoreBtn.textContent = fmt(i18n.loadMore, { count: nextBatch });
        showAllBtn.textContent = fmt(i18n.showAll, { total: matching.length });
      }
    }

    filterInput.addEventListener('input', () => {
      state.q = filterInput.value;
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
    });

    filterInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (filterInput.value) {
          state.q = '';
          filterInput.value = '';
          visibleLimit = PAGE_SIZE;
          writeSessionState(storageKey, state);
          render();
        } else {
          filterInput.blur();
        }
      }
    });

    clearBtn.addEventListener('click', () => {
      state.q = '';
      filterInput.value = '';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
      filterInput.focus();
    });

    sortBtn.addEventListener('click', () => {
      state.sort = state.sort === 'newest' ? 'oldest' : 'newest';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
    });

    render();
  }

  function enhanceLegacyCatalogList(section, ul, vm, i18n, storageKey) {
    if (ul.dataset.adrEnhanced === '1') return;
    const rawItems = Array.from(ul.children).filter(
      (el) => el.tagName === 'LI' && el.querySelector('a[href*="/adr/"]')
    );
    if (!rawItems.length) return;
    ul.dataset.adrEnhanced = '1';
    ul.classList.add('adr-legacy-list');

    const rows = rawItems.map((li, idx) => {
      const link = li.querySelector('a[href]');
      const href = (link && link.getAttribute('href')) || '';
      const idMatch = (li.textContent || '').match(/\b(\d{3,5})\b/) || href.match(/\/adr\/(\d{2,5})-/);
      const num = idMatch ? parseInt(idMatch[1], 10) : idx + 1;
      return { li, num, order: idx, searchText: normalizeToken(li.textContent) };
    });

    const state = readSessionState(storageKey);
    applyQueryOverrides(state, vm, i18n);
    let visibleLimit = PAGE_SIZE;

    const toolbar = document.createElement('div');
    toolbar.className = 'adr-toolbar';
    toolbar.setAttribute('role', 'region');
    toolbar.setAttribute('aria-label', i18n.filterAriaLabel);
    const topRow = document.createElement('div');
    topRow.className = 'adr-toolbar-row adr-toolbar-top';

    const filterWrap = document.createElement('div');
    filterWrap.className = 'adr-filter-wrap';
    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'adr-filter-input';
    filterInput.autocomplete = 'off';
    filterInput.spellcheck = false;
    filterInput.placeholder = i18n.filterPlaceholder;
    filterInput.setAttribute('aria-label', i18n.filterAriaLabel);
    filterInput.value = state.q;

    const countBadge = document.createElement('span');
    countBadge.className = 'adr-filter-count';
    countBadge.setAttribute('aria-live', 'polite');

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'adr-filter-clear';
    clearBtn.setAttribute('aria-label', i18n.clearFilter);
    clearBtn.innerHTML = '&times;';

    filterWrap.append(filterInput, countBadge, clearBtn);

    const sortBtn = document.createElement('button');
    sortBtn.type = 'button';
    sortBtn.className = 'adr-sort-btn';
    sortBtn.title = i18n.sortToggleAriaLabel;

    topRow.append(filterWrap, sortBtn);
    toolbar.appendChild(topRow);

    // Empty state card.
    const emptyState = document.createElement('div');
    emptyState.className = 'adr-empty-state';
    emptyState.hidden = true;

    const emptyText = document.createElement('p');
    emptyText.textContent = i18n.emptyFilter;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'adr-action-btn';
    resetBtn.textContent = i18n.resetFilters;
    resetBtn.addEventListener('click', () => {
      state.q = '';
      state.status = 'all';
      filterInput.value = '';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
      filterInput.focus();
    });

    emptyState.append(emptyText, resetBtn);

    // Progressive windowing bar (zero chrome for N <= 25).
    const windowBar = document.createElement('div');
    windowBar.className = 'adr-window-bar';
    windowBar.hidden = true;

    const windowInfo = document.createElement('span');
    windowInfo.className = 'adr-window-info';

    const windowActions = document.createElement('div');
    windowActions.className = 'adr-window-actions';

    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.type = 'button';
    loadMoreBtn.className = 'adr-action-btn adr-action-btn--primary';
    loadMoreBtn.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      render();
    });

    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'adr-action-btn';
    showAllBtn.addEventListener('click', () => {
      visibleLimit = Infinity;
      render();
    });

    windowActions.append(loadMoreBtn, showAllBtn);
    windowBar.append(windowInfo, windowActions);

    ul.parentNode.insertBefore(toolbar, ul);
    ul.parentNode.insertBefore(emptyState, ul.nextSibling);
    ul.parentNode.insertBefore(windowBar, emptyState.nextSibling);

    function render() {
      const qNorm = normalizeToken(state.q);
      const terms = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
      const hasQuery = state.q.trim().length > 0;
      filterWrap.classList.toggle('has-value', hasQuery);
      clearBtn.hidden = !hasQuery;

      const matching = rows.filter((r) => terms.every((t) => r.searchText.includes(t)));
      matching.sort((a, b) =>
        state.sort === 'oldest'
          ? a.num - b.num || a.order - b.order
          : b.num - a.num || b.order - a.order
      );
      const visible = rows.length <= PAGE_SIZE ? matching : matching.slice(0, visibleLimit);
      const frag = document.createDocumentFragment();
      visible.forEach((r) => frag.appendChild(r.li));
      ul.textContent = '';
      ul.appendChild(frag);

      countBadge.textContent = fmt(i18n.countOf, { shown: matching.length, total: rows.length });
      const isNewest = state.sort === 'newest';
      sortBtn.dataset.sort = state.sort;
      sortBtn.innerHTML =
        (isNewest ? SORT_DESC_SVG : SORT_ASC_SVG) +
        '<span>' +
        (isNewest ? i18n.sortNewest : i18n.sortOldest) +
        '</span>';

      const isEmpty = matching.length === 0;
      ul.hidden = isEmpty;
      emptyState.hidden = !isEmpty;

      const showWindowBar = rows.length > PAGE_SIZE && matching.length > visible.length;
      windowBar.hidden = !showWindowBar;
      if (showWindowBar) {
        const remaining = matching.length - visible.length;
        const nextBatch = Math.min(PAGE_SIZE, remaining);
        windowInfo.textContent = fmt(i18n.showingOf, {
          shown: visible.length,
          total: matching.length
        });
        loadMoreBtn.textContent = fmt(i18n.loadMore, { count: nextBatch });
        showAllBtn.textContent = fmt(i18n.showAll, { total: matching.length });
      }
    }

    filterInput.addEventListener('input', () => {
      state.q = filterInput.value;
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
    });
    filterInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (filterInput.value) {
          state.q = '';
          filterInput.value = '';
          visibleLimit = PAGE_SIZE;
          writeSessionState(storageKey, state);
          render();
        } else {
          filterInput.blur();
        }
      }
    });
    clearBtn.addEventListener('click', () => {
      state.q = '';
      filterInput.value = '';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
      filterInput.focus();
    });
    sortBtn.addEventListener('click', () => {
      state.sort = state.sort === 'newest' ? 'oldest' : 'newest';
      visibleLimit = PAGE_SIZE;
      writeSessionState(storageKey, state);
      render();
    });

    render();
  }

  // Browsers may wrap an ISO date after a hyphen ('2026-12-' | '07'); wrap each date in the Status note in a
  // <time> element that theme.css keeps on one line.
  function keepIsoDatesWhole(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      if (node.parentElement && node.parentElement.closest('code')) return;
      const parts = node.nodeValue.split(/(\d{4}-\d{2}-\d{2})/);
      if (parts.length === 1) return;
      const frag = document.createDocumentFragment();
      parts.forEach((part, i) => {
        if (i % 2 === 1) {
          const time = document.createElement('time');
          time.dateTime = part;
          time.textContent = part;
          frag.appendChild(time);
        } else if (part) {
          frag.appendChild(document.createTextNode(part));
        }
      });
      node.replaceWith(frag);
    });
  }

  function parseMetaListItem(li) {
    const clone = li.cloneNode(true);
    let label = '';
    const firstEl = clone.firstElementChild;
    if (firstEl && (firstEl.tagName === 'STRONG' || firstEl.tagName === 'B')) {
      label = (firstEl.textContent || '').replace(/:\s*$/, '').trim();
      firstEl.remove();
      // Remove any stray leading colon right after <strong>Status</strong>:
      if (clone.firstChild && clone.firstChild.nodeType === Node.TEXT_NODE) {
        clone.firstChild.nodeValue = clone.firstChild.nodeValue.replace(/^\s*:\s*/, '');
      }
    } else {
      const m = (clone.textContent || '').match(/^\s*([^:]{2,24}):/);
      if (m && clone.firstChild && clone.firstChild.nodeType === Node.TEXT_NODE) {
        label = m[1].trim();
        clone.firstChild.nodeValue = clone.firstChild.nodeValue.replace(/^\s*[^:]{2,24}:\s*/, '');
      }
    }
    return { label, key: normalizeToken(label), container: clone };
  }

  function upgradeMetadataCard(h1, i18n) {
    const next = h1.nextElementSibling;
    if (!next || next.tagName !== 'UL') return;
    const items = Array.from(next.children).filter((el) => el.tagName === 'LI');
    if (items.length < 2 || items.length > 5) return;

    const parsed = items.map(parseMetaListItem);
    const statusEntry = parsed.find((p) => p.key === 'status');
    const dateEntry = parsed.find((p) => p.key === 'date' || p.key === 'data');
    if (!statusEntry || !dateEntry) return;

    const extras = parsed.filter((p) => p !== statusEntry && p !== dateEntry);
    const extracted = extractStatusWordAndNote(statusEntry.container, i18n);
    const dateText = (dateEntry.container.textContent || '').trim();

    const card = document.createElement('div');
    card.className = 'adr-meta-card' + (extracted.statusInfo.warn ? ' is-warn' : '');

    const primary = document.createElement('div');
    primary.className = 'adr-meta-primary';

    const statusItem = document.createElement('div');
    statusItem.className = 'adr-meta-item';
    const statusLabel = document.createElement('span');
    statusLabel.className = 'adr-meta-label';
    statusLabel.textContent = statusEntry.label || i18n.statusLabel;
    statusItem.append(statusLabel, createStatusPill(extracted.statusInfo, extracted.displayWord));

    const dateItem = document.createElement('div');
    dateItem.className = 'adr-meta-item adr-meta-date-item';
    const dateLabel = document.createElement('span');
    dateLabel.className = 'adr-meta-label';
    dateLabel.textContent = dateEntry.label || i18n.dateLabel;
    const timeEl = document.createElement('time');
    timeEl.className = 'adr-meta-date';
    timeEl.setAttribute('datetime', dateText);
    timeEl.textContent = dateText;
    dateItem.append(dateLabel, timeEl);

    primary.append(statusItem, dateItem);
    card.appendChild(primary);

    if (extracted.noteFrag) {
      const note = document.createElement('div');
      note.className = 'adr-meta-note';
      note.appendChild(extracted.noteFrag);
      keepIsoDatesWhole(note);
      card.appendChild(note);
    }

    if (extras.length) {
      const extrasWrap = document.createElement('div');
      extrasWrap.className = 'adr-meta-extras';
      extras.forEach((extra) => {
        const row = document.createElement('div');
        row.className = 'adr-meta-extra-row';
        if (extra.label) {
          const lbl = document.createElement('span');
          lbl.className = 'adr-meta-label';
          lbl.textContent = extra.label;
          row.appendChild(lbl);
        }
        const val = document.createElement('span');
        val.className = 'adr-meta-extra-value';
        while (extra.container.firstChild) val.appendChild(extra.container.firstChild);
        row.appendChild(val);
        extrasWrap.appendChild(row);
      });
      card.appendChild(extrasWrap);
    }

    next.parentNode.replaceChild(card, next);
  }

  function isAdrIndexHref(rawHref) {
    const clean = String(rawHref || '')
      .replace(/^#/, '')
      .split('?')[0]
      .split('#')[0]
      .trim();
    return clean === '/adr' || clean === '/adr/' || /^\/adr\/README(?:\.md)?$/i.test(clean);
  }

  function absorbRawFooter(section) {
    const relatedLinks = [];
    const paragraphs = Array.from(section.querySelectorAll('p'));
    if (!paragraphs.length) return relatedLinks;

    const lastP = paragraphs[paragraphs.length - 1];
    // Only inspect a footer paragraph that is at (or right near) the end of the article.
    if (lastP.nextElementSibling && lastP.nextElementSibling.tagName !== 'FOOTER') {
      return relatedLinks;
    }

    const anchors = Array.from(lastP.querySelectorAll('a[href]'));
    const hasIndexLink = anchors.some((a) => isAdrIndexHref(a.getAttribute('href')));
    if (!hasIndexLink) return relatedLinks;

    anchors.forEach((a) => {
      if (isAdrIndexHref(a.getAttribute('href'))) return;
      const clone = document.createElement('a');
      clone.className = 'adr-related-chip';
      clone.setAttribute('href', a.getAttribute('href'));
      clone.textContent = (a.textContent || '').trim();
      relatedLinks.push(clone);
    });

    const prev = lastP.previousElementSibling;
    if (prev && prev.tagName === 'HR') {
      prev.remove();
    }
    lastP.remove();
    return relatedLinks;
  }

  function enhanceArticlePage(section, routeInfo, loadCatalog, i18n) {
    if (section.querySelector('.adr-breadcrumb')) return;
    const h1 = section.querySelector('h1');
    if (!h1) return;

    // 1. Top breadcrumb strip.
    const sidebarLink = getSidebarAdrLink();
    const rootLabel =
      (sidebarLink &&
        (sidebarLink.dataset.fullTitle || sidebarLink.getAttribute('title') || sidebarLink.textContent || '').trim()) ||
      i18n.breadcrumbRoot;

    const h1Text = (h1.textContent || '').trim();
    const adrCodeMatch = h1Text.match(/^(ADR\s+\d+)/i);
    const slugNumMatch = routeInfo.slug.match(/^(\d{2,5})-/);
    const currentCode = adrCodeMatch
      ? adrCodeMatch[1].replace(/\s+/g, ' ').toUpperCase()
      : slugNumMatch
        ? 'ADR ' + slugNumMatch[1]
        : routeInfo.slug;

    const breadcrumb = document.createElement('nav');
    breadcrumb.className = 'adr-breadcrumb';
    breadcrumb.setAttribute('aria-label', 'Breadcrumb');

    const backLink = document.createElement('a');
    backLink.className = 'adr-breadcrumb-back';
    backLink.setAttribute('href', '#/adr/');
    backLink.innerHTML = ARROW_LEFT_SVG;
    const backSpan = document.createElement('span');
    backSpan.textContent = rootLabel;
    backLink.appendChild(backSpan);

    const sep = document.createElement('span');
    sep.className = 'adr-breadcrumb-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '/';

    const currentEl = document.createElement('span');
    currentEl.className = 'adr-breadcrumb-current';
    currentEl.textContent = currentCode;

    const posEl = document.createElement('span');
    posEl.className = 'adr-breadcrumb-pos';
    posEl.hidden = true;

    breadcrumb.append(backLink, sep, currentEl, posEl);
    h1.parentNode.insertBefore(breadcrumb, h1);

    // 2. Structured Metadata Card replacing raw Status/Date bullets.
    upgradeMetadataCard(h1, i18n);

    // 3. Bottom Prev/Next ADR Pager + Related Strip (absorbing duplicate plain footer).
    const relatedLinks = absorbRawFooter(section);
    const footer = document.createElement('footer');
    footer.className = 'adr-footer';

    if (relatedLinks.length) {
      const relatedStrip = document.createElement('div');
      relatedStrip.className = 'adr-related-strip';

      const relLabel = document.createElement('span');
      relLabel.className = 'adr-related-label';
      relLabel.textContent = i18n.relatedLabel;

      const relList = document.createElement('div');
      relList.className = 'adr-related-links';
      relatedLinks.forEach((chip) => relList.appendChild(chip));

      relatedStrip.append(relLabel, relList);
      footer.appendChild(relatedStrip);
    }

    const pager = document.createElement('nav');
    pager.className = 'adr-pager';
    pager.setAttribute('aria-label', i18n.allDecisions);
    footer.appendChild(pager);

    const footerIndex = document.createElement('div');
    footerIndex.className = 'adr-footer-index';
    const allLink = document.createElement('a');
    allLink.setAttribute('href', '#/adr/');
    allLink.textContent = i18n.allDecisions;
    footerIndex.appendChild(allLink);
    footer.appendChild(footerIndex);

    section.appendChild(footer);

    loadCatalog().then((entries) => {
      if (!breadcrumb.isConnected || !footer.isConnected || !entries.length) return;

      let idx = entries.findIndex((e) => e.route === routeInfo.route);
      if (idx === -1 && slugNumMatch) {
        const wantNum = parseInt(slugNumMatch[1], 10);
        idx = entries.findIndex((e) => e.num === wantNum);
      }
      if (idx === -1) return;

      const currentEntry = entries[idx];
      if (currentEntry && currentEntry.id) {
        currentEl.textContent = 'ADR ' + currentEntry.id;
      }
      posEl.textContent = fmt(i18n.positionOf, { index: idx + 1, total: entries.length });
      posEl.hidden = false;

      const prev = idx > 0 ? entries[idx - 1] : null;
      const next = idx < entries.length - 1 ? entries[idx + 1] : null;

      pager.textContent = '';
      if (!prev && !next) {
        pager.hidden = true;
        return;
      }

      if (prev) {
        const prevCard = document.createElement('a');
        prevCard.className = 'adr-pager-card adr-pager-prev';
        prevCard.setAttribute('href', '#' + prev.route);
        prevCard.setAttribute('aria-label', i18n.previousAdr + ': ADR ' + prev.id + ' ' + prev.title);

        const eyebrow = document.createElement('span');
        eyebrow.className = 'adr-pager-eyebrow';
        eyebrow.innerHTML = ARROW_LEFT_SVG;
        const idSpan = document.createElement('span');
        idSpan.textContent = 'ADR ' + prev.id;
        eyebrow.appendChild(idSpan);

        const titleSpan = document.createElement('span');
        titleSpan.className = 'adr-pager-title';
        titleSpan.textContent = prev.title;

        prevCard.append(eyebrow, titleSpan);
        pager.appendChild(prevCard);
      } else {
        const spacer = document.createElement('div');
        spacer.className = 'adr-pager-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        pager.appendChild(spacer);
      }

      if (next) {
        const nextCard = document.createElement('a');
        nextCard.className = 'adr-pager-card adr-pager-next';
        nextCard.setAttribute('href', '#' + next.route);
        nextCard.setAttribute('aria-label', i18n.nextAdr + ': ADR ' + next.id + ' ' + next.title);

        const eyebrow = document.createElement('span');
        eyebrow.className = 'adr-pager-eyebrow';
        const idSpan = document.createElement('span');
        idSpan.textContent = 'ADR ' + next.id;
        eyebrow.appendChild(idSpan);
        eyebrow.insertAdjacentHTML('beforeend', ARROW_RIGHT_SVG);

        const titleSpan = document.createElement('span');
        titleSpan.className = 'adr-pager-title';
        titleSpan.textContent = next.title;

        nextCard.append(eyebrow, titleSpan);
        pager.appendChild(nextCard);
      } else {
        const spacer = document.createElement('div');
        spacer.className = 'adr-pager-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        pager.appendChild(spacer);
      }
    });
  }

  function adrPlugin(hook, vm) {
    const i18n = buildI18n();
    const storageKey = 'faber.adr.state:' + getNamespace();
    let catalogPromise = null;

    function loadCatalog() {
      if (!catalogPromise) {
        catalogPromise = fetchText('adr/README.md')
          .then((md) => (md ? parseCatalogMarkdown(md) : []))
          .catch(() => []);
      }
      return catalogPromise;
    }

    function syncSidebarCount() {
      const link = getSidebarAdrLink();
      if (!link) return;
      loadCatalog().then((entries) => {
        if (!entries.length || !link.isConnected) return;
        const baseLabel = (
          link.dataset.fullTitle ||
          link.getAttribute('title') ||
          link.textContent ||
          ''
        ).trim();
        link.dataset.adrCount = String(entries.length);
        if (baseLabel) {
          link.setAttribute(
            'aria-label',
            fmt(i18n.sidebarCountAria, { label: baseLabel, count: entries.length })
          );
        }
      });
    }

    function enhanceCurrentView() {
      syncSidebarCount();
      const section = document.querySelector('.markdown-section');
      if (!section) return;

      const routeInfo = getAdrRouteInfo(vm);
      if (routeInfo.kind === 'index') {
        const table = section.querySelector('table');
        if (table) {
          enhanceCatalogTable(section, table, vm, i18n, storageKey);
        } else {
          const list = section.querySelector('ul');
          if (list) enhanceLegacyCatalogList(section, list, vm, i18n, storageKey);
        }
      } else if (routeInfo.kind === 'detail') {
        enhanceArticlePage(section, routeInfo, loadCatalog, i18n);
      }
    }

    hook.doneEach(enhanceCurrentView);
    hook.ready(function () {
      syncSidebarCount();
      enhanceCurrentView();
    });
  }

  window.$docsify = window.$docsify || {};
  window.$docsify.plugins = (window.$docsify.plugins || []).concat(adrPlugin);
})();
