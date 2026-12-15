/* Faber portal loader: the settings, labels, library versions and script order of the site.
   The HTML file that loads this one belongs to the team and sets window.$docsify before it. */
(function () {
  'use strict';

  const DOCSIFY = {
    src: 'https://cdn.jsdelivr.net/npm/docsify@5.1.0/dist/docsify.min.js',
    integrity: 'sha384-hx+mDRaRp2tw2tlDV9AVMMkU5zRLpaEIGGYt3k1ZiWSxGxIzCyP3FceVHUAMb1bI'
  };
  const PRISM = 'https://cdn.jsdelivr.net/npm/prismjs@1.30.0/components/prism-';
  const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=JetBrains+Mono:wght@400..700&display=swap';
  const LANGUAGES = {
    bash: 'sha384-9WmlN8ABpoFSSHvBGGjhvB3E/D8UkNB9HpLJjBQFC2VSQsM1odiQDv4NbEo+7l15',
    diff: 'sha384-5MjMyjeLq48jKCQkz3wbIdVG8+jWbG3Dlh9oy9LkluQL7zDQghWEa+UYZiYi5qRJ',
    docker: 'sha384-44ggPevoK6FC5kDMdbbWoMCAFkSCwaRoXXtKMkslR2lf8Ra3OSzCRrFIyeK+TQBi',
    go: 'sha384-YxCco6ByOY5rJ3jD18514fa8w5so07zigIyV6tZa3CWSE5vYrbDSuFkZ5zOknnZ6',
    java: 'sha384-DioAMZB4yk91W6LuFit5wJDh8c5Ov09f/MBvja94y0PodMqTpTZeBeejqpRUru7D',
    json: 'sha384-RhrmFFMb0ZCHImjFMpR/UE3VEtIVTCtNrtKQqXCzqXZNJala02N3UbVhi+qzw3CY',
    makefile: 'sha384-eASXOET+0aBTbGDc8BYhw+bm6DpuR1iIQG5OgJbeQbvGTNzSQCK6lr38ZDKEz8cq',
    markdown: 'sha384-s888ApkYHxfPsp8n81g77Unl/0XYnYltLvWbwqKHcheRE8/dZPlT4IjW3mRGv/Hd',
    python: 'sha384-WJdEkJKrbsqw0evQ4GB6mlsKe5cGTxBOw4KAEIa52ZLB7DDpliGkwdme/HMa5n1m',
    rust: 'sha384-JyDgFjMbyrE/TGiEUSXW3CLjQOySrsoiUNAlXTFdIsr/XUfaB7E+eYlR+tGQ9bCO',
    'shell-session': 'sha384-raX9ECXyBTKuWD16fdVhIfoW8+QYyLzhUSDstxfaJtZV1Mb5AD793Z3qh0Mj7UPf',
    sql: 'sha384-/MKWdycCDliku23mP5sYXbZNuXrzgmQO/jsVxwPFn99dVOaXRyKsqDjarqpueGAp',
    toml: 'sha384-Uh6n44GRSQeQSMIIfAjlbqojWR7F5KALTHNsspuLDrNCsXpDPRdZbJ5A42AP/cA4',
    typescript: 'sha384-PeOqKNW/piETaCg8rqKFy+Pm6KEk7e36/5YZE5XO/OaFdO+/Aw3O8qZ9qDPKVUgx',
    yaml: 'sha384-AKAiycghK0jDCjD+aavMHzDkLzRR7Yzcwh3+xL/295cvyVMe+cxQfyQC8xxGGcI8'
  };
  const PLUGINS = ['mermaid.js', 'sidebar.js', 'copy-code.js', 'zoom-image.js', 'search.js', 'adr.js'];

  const ENGLISH = {
    skip: 'Skip to content',
    unavailable: 'This site could not load Docsify, which renders its pages. The same pages are Markdown files in the docs/ folder of the repository.',
    sidebarI18n: {
      hide: 'Hide navigation',
      show: 'Show navigation',
      shortcut: 'Press \\ to toggle'
    },
    calloutI18n: {
      note: 'Note',
      tip: 'Tip',
      important: 'Important',
      warning: 'Warning',
      caution: 'Caution'
    },
    search: {
      placeholder: 'Search documentation',
      noData: 'No results found',
      indexing: 'Indexing...',
      clear: 'Clear search',
      overview: 'Overview'
    },
    copyCode: {
      buttonText: 'Copy',
      errorText: 'Error',
      successText: 'Copied'
    },
    mermaidZoomI18n: {
      zoomOut: 'Zoom out',
      zoomIn: 'Zoom in',
      resetZoom: 'Reset zoom',
      expand: 'Open fullscreen zoom view',
      close: 'Close',
      image: 'Enlarged image',
      hint: 'Scroll to zoom · Drag or arrow keys to pan · Double-click to toggle · Esc to close'
    },
    adrI18n: {
      filterPlaceholder: 'Filter by ID or keyword...',
      filterAriaLabel: 'Filter ADRs',
      clearFilter: 'Clear filter',
      allStatuses: 'All',
      sortNewest: 'Newest first',
      sortOldest: 'Oldest first',
      sortToggleAriaLabel: 'Toggle chronological sort order',
      countOf: '{shown} of {total}',
      showingOf: 'Showing {shown} of {total} ADRs',
      loadMore: 'Load {count} more',
      showAll: 'Show all ({total})',
      emptyFilter: 'No ADRs match the current filters.',
      resetFilters: 'Reset filters',
      breadcrumbRoot: 'Decisions (ADRs)',
      positionOf: '{index} of {total}',
      previousAdr: 'Previous ADR',
      nextAdr: 'Next ADR',
      allDecisions: 'All Decisions',
      relatedLabel: 'Related',
      statusLabel: 'Status',
      dateLabel: 'Date',
      sidebarCountAria: '{label} ({count})',
      statusNames: {
        accepted: 'Accepted',
        proposed: 'Proposed',
        superseded: 'Superseded',
        deprecated: 'Deprecated',
        rejected: 'Rejected'
      }
    }
  };

  const PORTUGUESE = {
    skip: 'Pular para o conteúdo',
    unavailable: 'Este site não conseguiu carregar o Docsify, que monta as páginas. As mesmas páginas são arquivos Markdown na pasta docs/ do repositório.',
    sidebarI18n: {
      hide: 'Ocultar navegação',
      show: 'Mostrar navegação',
      shortcut: 'Pressione \\ para alternar'
    },
    calloutI18n: {
      note: 'Nota',
      tip: 'Dica',
      important: 'Importante',
      warning: 'Aviso',
      caution: 'Cuidado'
    },
    search: {
      placeholder: 'Buscar nos docs',
      noData: 'Nenhum resultado encontrado',
      indexing: 'Indexando...',
      clear: 'Limpar busca',
      overview: 'Visão geral'
    },
    copyCode: {
      buttonText: 'Copiar',
      errorText: 'Erro',
      successText: 'Copiado'
    },
    mermaidZoomI18n: {
      zoomOut: 'Diminuir zoom',
      zoomIn: 'Aumentar zoom',
      resetZoom: 'Redefinir zoom',
      expand: 'Abrir em tela cheia com zoom',
      close: 'Fechar',
      image: 'Imagem ampliada',
      hint: 'Rolar para zoom · Arrastar ou setas para mover · Clique duplo para alternar · Esc para fechar'
    },
    adrI18n: {
      filterPlaceholder: 'Filtrar por ID ou palavra-chave...',
      filterAriaLabel: 'Filtrar ADRs',
      clearFilter: 'Limpar filtro',
      allStatuses: 'Todos',
      sortNewest: 'Mais recentes',
      sortOldest: 'Mais antigos',
      sortToggleAriaLabel: 'Alternar ordem cronológica',
      countOf: '{shown} de {total}',
      showingOf: 'Exibindo {shown} de {total} ADRs',
      loadMore: 'Carregar mais {count}',
      showAll: 'Mostrar todos ({total})',
      emptyFilter: 'Nenhum ADR corresponde aos filtros atuais.',
      resetFilters: 'Limpar filtros',
      breadcrumbRoot: 'Decisões (ADRs)',
      positionOf: '{index} de {total}',
      previousAdr: 'ADR anterior',
      nextAdr: 'Próximo ADR',
      allDecisions: 'Todos os ADRs',
      relatedLabel: 'Relacionados',
      statusLabel: 'Status',
      dateLabel: 'Data',
      sidebarCountAria: '{label} ({count})',
      statusNames: {
        accepted: 'Aceita',
        proposed: 'Proposta',
        superseded: 'Substituída',
        deprecated: 'Obsoleta',
        rejected: 'Rejeitada'
      }
    }
  };

  const isGroup = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  // A value the team set wins. A group such as search is merged key by key.
  function over(shipped, team) {
    const merged = { ...shipped, ...team };
    for (const key of Object.keys(shipped)) {
      if (isGroup(shipped[key]) && isGroup(team[key])) merged[key] = over(shipped[key], team[key]);
    }
    return merged;
  }

  const portuguese = document.documentElement.lang.toLowerCase() === 'pt-br';
  const { skip, unavailable, ...labels } = portuguese ? PORTUGUESE : ENGLISH;
  const team = window.$docsify || {};
  const settings = over({
    homepage: 'README.md',
    loadSidebar: true,
    alias: {
      '/.*/_sidebar.md': '/_sidebar.md'
    },
    subMaxLevel: 2,
    auto2top: true,
    relativePath: true,
    notFoundPage: true,
    requestHeaders: { 'Cache-Control': 'no-cache' },
    skipLink: skip,
    ...labels,
    search: { paths: 'auto', depth: 3, ...labels.search }
  }, team);

  // The team's choices about the portal are in window.$docsify.portal. It lists its own
  // scripts there: plugins load before Docsify, languages after it. An entry is a path, or
  // an object with src and integrity. One entry outside a list counts as a list of one and
  // an empty entry is skipped, so a slip does not take the site down.
  const here = document.currentScript.src;
  const listed = entries => [].concat(entries || []).filter(Boolean);
  const own = entry => {
    const item = typeof entry === 'string' ? { src: entry } : entry;
    return { src: new URL(item.src, document.baseURI).href, integrity: item.integrity };
  };
  const site = isGroup(team.portal) ? team.portal : {};
  const queue = [
    ...PLUGINS.map(name => ({ src: new URL(name, here).href })),
    ...listed(site.plugins).map(own),
    DOCSIFY,
    ...Object.entries(LANGUAGES).map(([name, integrity]) => ({ src: PRISM + name + '.min.js', integrity })),
    ...listed(site.languages).map(own)
  ];

  // The theme names two web fonts and falls back to the fonts of the system. The loader
  // asks Google Fonts for them unless the team sets portal.fonts to false. The style sheet
  // that declares them settles before the first script runs, as a style sheet in the head
  // would, so the diagram renderer measures its labels with the font the reader will see.
  // A host that does not answer holds the site for three seconds and no longer.
  function fonts() {
    if (site.fonts === false) return Promise.resolve();
    const files = document.createElement('link');
    files.rel = 'preconnect';
    files.href = 'https://fonts.gstatic.com';
    files.crossOrigin = 'anonymous';
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = FONTS;
    return new Promise(settle => {
      sheet.addEventListener('load', settle);
      sheet.addEventListener('error', settle);
      setTimeout(settle, 3000);
      document.head.append(files, sheet);
    });
  }

  function load(item) {
    return new Promise(settle => {
      const script = document.createElement('script');
      script.src = item.src;
      if (item.integrity) {
        script.integrity = item.integrity;
        script.crossOrigin = 'anonymous';
      }
      script.async = false;
      script.addEventListener('load', settle);
      script.addEventListener('error', settle);
      document.body.appendChild(script);
    });
  }

  // Docsify starts as soon as it loads, ahead of the scripts queued after it. The first
  // plugin holds every page until all of them have loaded or failed, so a code block never
  // renders before its language.
  let loaded;
  settings.plugins = [
    hook => hook.beforeEach((content, next) => { loaded.then(() => next(content)); }),
    ...listed(team.plugins)
  ];
  window.$docsify = settings;
  loaded = fonts().then(() => Promise.all(queue.map(load))).then(grammars);

  // Two changes to the grammars, once every script has loaded.
  function grammars() {
    const languages = window.Prism && window.Prism.languages;
    if (!languages) return;
    // GitHub and most guides fence a command and its output as console, a name Prism does not
    // know. Such a block reads as a shell session, unless the team loaded a console of its own.
    languages.console ??= languages['shell-session'];
    // Prism 1 leaves an option with a hyphen in its name, such as --dry-run, without its color.
    // This is the rule of Prism's branch v2, which fixed it: it goes when the portal moves there.
    const option = languages.bash && languages.bash.parameter;
    if (option) option.pattern = /(^|\s)-{1,2}(?:\w+:[+-]?)?\w+(?:[.-]\w+)*(?=[=\s]|$)/;
  }

  // Docsify renders every page. When it could not load there is nothing to show, so the
  // reader is told why and where the pages are.
  loaded.then(() => {
    if (window.Docsify) return;
    const note = document.createElement('p');
    note.className = 'noscript-message';
    note.textContent = unavailable;
    const app = document.querySelector(settings.el || '#app');
    if (app) app.replaceChildren(note);
    else document.body.append(note);
  });
})();
