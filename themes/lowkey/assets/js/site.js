/* ---- 移动端菜单 ---- */
function toggleMobileMenu() {
  var menu = document.getElementById('mobile-menu');
  var overlay = document.getElementById('mobile-overlay');
  if (!menu) return;
  var isOpen = menu.classList.contains('open');
  menu.classList.toggle('open');
  overlay.classList.toggle('open');
  var lock = isOpen ? '' : 'hidden';
  document.body.style.overflow = lock;
  document.documentElement.style.overflow = lock;
}

function mobileSearch() {
  toggleMobileMenu();
  setTimeout(openSearch, 250);
}

/* ---- 三级页面宽度推拉切换（1档紧凑 / 2档标准 / 3档宽屏最大） ---- */
var WIDTH_TIERS = {
  1: { css: '980px', label: '宽度 1/3（紧凑）· 点击向外展开' },
  2: { css: '1180px', label: '宽度 2/3（标准）· 点击继续展开' },
  3: { css: 'min(1420px, calc(100vw - 32px))', label: '宽度 3/3（最大）· 点击收缩复位' }
};

function getWidthTier() {
  var saved = parseInt(localStorage.getItem('blogWidthTier'), 10);
  return (saved === 1 || saved === 2 || saved === 3) ? saved : 2;
}

function applyWidthTier(tier) {
  var cfg = WIDTH_TIERS[tier] || WIDTH_TIERS[2];
  var root = document.documentElement;
  root.setAttribute('data-width-tier', String(tier));
  root.style.setProperty('--site-width', cfg.css);

  var btn = document.getElementById('width-toggle');
  var numEl = document.getElementById('width-tier-num');
  var expandIcon = document.getElementById('width-icon-expand');
  var collapseIcon = document.getElementById('width-icon-collapse');

  if (btn) btn.title = cfg.label;
  if (numEl) numEl.textContent = String(tier);
  if (expandIcon && collapseIcon) {
    if (tier === 3) {
      expandIcon.classList.add('hidden');
      collapseIcon.classList.remove('hidden');
    } else {
      expandIcon.classList.remove('hidden');
      collapseIcon.classList.add('hidden');
    }
  }
}

function toggleWidth() {
  var current = getWidthTier();
  var next = current === 1 ? 2 : (current === 2 ? 3 : 1);
  try { localStorage.setItem('blogWidthTier', String(next)); } catch(e) {}
  applyWidthTier(next);
}

/* ---- 搜索 ---- */
var searchIndex = null;
function loadSearchIndex() {
  if (searchIndex) return Promise.resolve(searchIndex);
  return fetch('/index.json').then(function(r) { return r.json(); }).then(function(data) {
    searchIndex = data;
    return data;
  });
}

/* ---- 复制 Markdown ---- */
function copyMarkdown() {
  var raw = document.getElementById('post-raw-md');
  if (!raw) return;
  var text = raw.textContent;
  var titleEl = document.querySelector('.title-large');
  var footer = '\n\n---\n\n';
  footer += '> 原文标题：' + (titleEl ? titleEl.textContent.trim() : document.title) + '\n';
  footer += '> 原文链接：' + location.href + '\n';
  footer += '> 版权声明：本文采用 CC BY-NC-SA 4.0 许可协议，转载请注明出处。\n';
  navigator.clipboard.writeText(text + footer).then(function() {
    var btn = document.getElementById('copy-md-btn');
    if (!btn) return;
    var orig = btn.innerHTML;
    btn.innerHTML = '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>';
    setTimeout(function() { btn.innerHTML = orig; }, 1500);
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlightText(text, query) {
  var safe = escapeHtml(text);
  if (!query) return safe;
  var escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return safe.replace(new RegExp('(' + escaped + ')', 'ig'), '<mark class="search-hit">$1</mark>');
  } catch (_) {
    return safe;
  }
}

var searchActiveIdx = -1;
function renderSearchResults(items, query) {
  var results = document.getElementById('search-results');
  if (!results) return;
  searchActiveIdx = items.length > 0 ? 0 : -1;
  if (items.length === 0) {
    results.innerHTML = '<div class="px-4 py-8 text-center text-zinc-400 text-sm">没有找到相关文章</div>';
    return;
  }
  var header = !query
    ? '<div class="px-4 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-zinc-400">最近文章</div>'
    : '';
  results.innerHTML = header + items.map(function(item, idx) {
    var cats = (item.categories || []).slice(0, 2).map(function(c) {
      return '<span class="search-meta-pill">' + highlightText(c, query) + '</span>';
    }).join('');
    var tags = (item.tags || []).slice(0, 3).map(function(t) {
      return '<span class="search-meta-tag">#' + highlightText(t, query) + '</span>';
    }).join('');
    var summaryHtml = item.summary
      ? '<div class="text-xs text-zinc-500 mt-1 line-clamp-2 leading-relaxed">' + highlightText(item.summary, query) + '</div>'
      : '';
    var readMin = item.readingTime ? ' · ' + item.readingTime + ' 分钟' : '';
    return '<a href="' + escapeHtml(item.url) + '" class="search-result-item' + (idx === 0 ? ' is-active' : '') + '">' +
      '<div class="flex items-center justify-between gap-2">' +
        '<div class="font-medium text-zinc-900 text-sm leading-snug">' + highlightText(item.title, query) + '</div>' +
        '<div class="flex items-center gap-1 shrink-0">' + cats + '</div>' +
      '</div>' +
      summaryHtml +
      '<div class="flex items-center flex-wrap gap-2 text-[11px] font-mono text-zinc-400 mt-1.5">' +
        '<span>' + escapeHtml(item.date) + escapeHtml(readMin) + '</span>' +
        tags +
      '</div>' +
    '</a>';
  }).join('');
}

function setSearchActive(idx) {
  var items = document.querySelectorAll('#search-results .search-result-item');
  if (!items.length) return;
  if (idx < 0) idx = items.length - 1;
  if (idx >= items.length) idx = 0;
  searchActiveIdx = idx;
  items.forEach(function(el, i) {
    el.classList.toggle('is-active', i === idx);
  });
  items[idx].scrollIntoView({ block: 'nearest' });
}

function openSearch() {
  var overlay = document.getElementById('search-overlay');
  if (!overlay) return;
  overlay.classList.remove('hidden');
  requestAnimationFrame(function() { overlay.classList.add('is-open'); });
  var input = document.getElementById('search-input');
  if (input) { input.value = ''; input.focus(); }
  loadSearchIndex().then(function(index) {
    renderSearchResults(index.slice(0, 6), '');
  }).catch(function() {});
}

function closeSearch() {
  var overlay = document.getElementById('search-overlay');
  if (overlay) {
    overlay.classList.remove('is-open');
    overlay.classList.add('hidden');
  }
  searchActiveIdx = -1;
}

document.addEventListener('keydown', function(e) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    var overlay = document.getElementById('search-overlay');
    if (!overlay) return;
    overlay.classList.contains('hidden') ? openSearch() : closeSearch();
    return;
  }
  var overlay = document.getElementById('search-overlay');
  if (overlay && !overlay.classList.contains('hidden')) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSearchActive(searchActiveIdx + 1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSearchActive(searchActiveIdx - 1);
      return;
    }
    if (e.key === 'Enter') {
      var active = document.querySelector('#search-results .search-result-item.is-active');
      if (active && active.getAttribute('href')) {
        e.preventDefault();
        window.location.href = active.getAttribute('href');
        return;
      }
    }
  }
  if (e.key === 'Escape') {
    closeSearch();
    document.querySelectorAll('.img-lightbox').forEach(function(el) { el.remove(); });
  }
});

/* ---- 外观三态切换（默认浅色 → 深色 → 跟随系统） ---- */
var THEME_ORDER = ['light', 'dark', 'system'];
var THEME_META = {
  light:  { label: '浅色',     nextHint: '外观：浅色 · 点击切换深色' },
  dark:   { label: '深色',     nextHint: '外观：深色 · 点击切换跟随系统' },
  system: { label: '跟随系统', nextHint: '外观：跟随系统 · 点击切换浅色' }
};

function getThemePref() {
  try {
    var p = localStorage.getItem('blog-theme-pref');
    if (p === 'light' || p === 'dark' || p === 'system') return p;
  } catch (_) {}
  return 'light';
}

function resolveThemeMode(pref) {
  if (pref === 'system') {
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  return pref === 'dark' ? 'dark' : 'light';
}

function syncGiscusTheme(mode) {
  var gTheme = mode === 'dark' ? 'dark_dimmed' : 'light';
  var box = document.getElementById('giscus-comment-box');
  if (box) box.setAttribute('data-theme', gTheme);
  var frame = document.querySelector('iframe.giscus-frame');
  if (frame && frame.contentWindow) {
    try {
      frame.contentWindow.postMessage({ giscus: { setConfig: { theme: gTheme } } }, 'https://giscus.app');
    } catch (_) {}
  }
}

function applyThemePref(pref) {
  if (pref !== 'light' && pref !== 'dark' && pref !== 'system') pref = 'light';
  var mode = resolveThemeMode(pref);
  var root = document.documentElement;
  root.setAttribute('data-theme-pref', pref);
  root.setAttribute('data-theme-mode', mode);
  root.classList.toggle('dark', mode === 'dark');
  try { localStorage.setItem('blog-theme-pref', pref); } catch (_) {}

  var meta = THEME_META[pref];
  document.querySelectorAll('[data-theme-toggle]').forEach(function(btn) {
    btn.title = meta.nextHint;
    btn.setAttribute('aria-label', meta.nextHint);
    btn.querySelectorAll('[data-theme-icon]').forEach(function(svg) {
      svg.classList.toggle('hidden', svg.getAttribute('data-theme-icon') !== pref);
    });
  });
  document.querySelectorAll('[data-theme-chip-label]').forEach(function(el) {
    el.textContent = '外观：' + meta.label;
  });
  syncGiscusTheme(mode);
}

function cycleTheme() {
  var cur = getThemePref();
  var next = THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
  applyThemePref(next);
}

if (window.matchMedia) {
  var darkMq = window.matchMedia('(prefers-color-scheme: dark)');
  var onSysThemeChange = function() {
    if (getThemePref() === 'system') applyThemePref('system');
  };
  if (darkMq.addEventListener) darkMq.addEventListener('change', onSysThemeChange);
  else if (darkMq.addListener) darkMq.addListener(onSysThemeChange);
}

/* ---- 初始化 ---- */
document.addEventListener('DOMContentLoaded', function() {
  applyThemePref(getThemePref());
  applyWidthTier(getWidthTier());

  /* LQIP 模糊占位 + 骨架屏水合（命中本地缓存 0ms 瞬显不闪烁，慢图丝滑由虚入实） */
  function hydrateLqipImages() {
    document.querySelectorAll('img[data-lqip="true"]').forEach(function(img) {
      var shell = img.closest('.lqip-shell');
      if (!shell) return;
      if (img.complete && img.naturalWidth > 0) {
        shell.classList.add('is-instant', 'is-loaded');
      } else {
        img.addEventListener('load', function() {
          shell.classList.add('is-loaded');
        }, { once: true });
        img.addEventListener('error', function() {
          shell.classList.add('is-loaded');
        }, { once: true });
      }
    });
  }
  hydrateLqipImages();
  window.addEventListener('pageshow', function() {
    hydrateLqipImages();
    var navBar = document.getElementById('nav-loading-bar');
    if (navBar) navBar.classList.remove('active');
  });

  /* 跨文档 View Transitions 共享元素联动（首页卡片 ↔ 详情页首图、标题、元信息与右侧目录协同过渡） */
  (function setupViewTransitions() {
    var isPostDetail = !!document.querySelector('.article-prose');
    var detailTitle = document.querySelector('.article-header .title-large');
    var detailMeta = document.querySelector('.article-header .article-meta-row');
    var detailFirstImg = document.querySelector('.article-prose .lqip-shell');
    var detailToc = document.querySelector('.toc-sidebar');
    if (isPostDetail) {
      if (detailTitle) detailTitle.style.viewTransitionName = 'post-title';
      if (detailMeta) detailMeta.style.viewTransitionName = 'post-meta';
      if (detailFirstImg) detailFirstImg.style.viewTransitionName = 'post-cover';
      if (detailToc) detailToc.style.viewTransitionName = 'post-toc';
      try { sessionStorage.setItem('vt_last_post', location.pathname); } catch(e) {}
    }

    function bindCardTransition(card) {
      document.querySelectorAll('[data-vt-bound]').forEach(function(el) {
        el.style.viewTransitionName = '';
        el.removeAttribute('data-vt-bound');
      });
      if (!card) return;
      var thumb = card.querySelector('.post-thumb');
      var title = card.querySelector('.post-title');
      var meta = card.querySelector('.post-meta');
      if (thumb) { thumb.style.viewTransitionName = 'post-cover'; thumb.setAttribute('data-vt-bound', '1'); }
      if (title) { title.style.viewTransitionName = 'post-title'; title.setAttribute('data-vt-bound', '1'); }
      if (meta) { meta.style.viewTransitionName = 'post-meta'; meta.setAttribute('data-vt-bound', '1'); }
    }

    document.querySelectorAll('.post-item a.post-thumb, .post-item a.post-title').forEach(function(link) {
      link.addEventListener('click', function(e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        var card = link.closest('.post-item');
        bindCardTransition(card);
        try { sessionStorage.setItem('vt_last_post', link.getAttribute('href') || ''); } catch(err) {}
        /* 弱网停留超 120ms 时显示顶部细线导航加载反馈 */
        var navBar = document.getElementById('nav-loading-bar');
        if (navBar) {
          setTimeout(function() { navBar.classList.add('active'); }, 120);
        }
      });
    });

    /* 返回首页时自动定位原卡片，实现反向平滑归位过渡 */
    window.addEventListener('pagereveal', function() {
      if (isPostDetail) return;
      var lastPath = '';
      try { lastPath = sessionStorage.getItem('vt_last_post') || ''; } catch(e) {}
      if (!lastPath) return;
      var cards = document.querySelectorAll('.post-item[data-post-url]');
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].getAttribute('data-post-url') === lastPath) {
          bindCardTransition(cards[i]);
          break;
        }
      }
    });
  })();

  /* 正文块严格跟随原生滚动 1:1 移动，避免 translateY 滚动渐现造成的果冻上下弹跳感 */

  /* Giscus 评论区：滚至距底 400px 内才动态挂载第三方脚本 + 骨架屏无缝过渡 */
  var giscusBox = document.getElementById('giscus-comment-box');
  if (giscusBox) {
    var giscusMounted = false;
    function hideGiscusSkeleton() {
      giscusBox.classList.add('giscus-ready');
    }
    function mountGiscus() {
      if (giscusMounted) return;
      giscusMounted = true;
      var s = document.createElement('script');
      s.src = 'https://giscus.app/client.js';
      s.async = true;
      s.crossOrigin = 'anonymous';
      ['repo','repo-id','category','category-id','mapping','strict','reactions-enabled','emit-metadata','input-position','theme','lang'].forEach(function(k) {
        var v = k === 'theme'
          ? (document.documentElement.getAttribute('data-theme-mode') === 'dark' ? 'dark_dimmed' : 'light')
          : giscusBox.getAttribute('data-' + k);
        if (v !== null) s.setAttribute('data-' + k, v);
      });
      giscusBox.appendChild(s);

      window.addEventListener('message', function(ev) {
        if (ev.origin === 'https://giscus.app') hideGiscusSkeleton();
      });
      var gObserver = new MutationObserver(function() {
        var frame = giscusBox.querySelector('iframe.giscus-frame');
        if (frame) {
          frame.addEventListener('load', hideGiscusSkeleton, { once: true });
          gObserver.disconnect();
        }
      });
      gObserver.observe(giscusBox, { childList: true, subtree: true });
      setTimeout(hideGiscusSkeleton, 5000);
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function(entries) {
        if (entries.some(function(e) { return e.isIntersecting; })) {
          io.disconnect();
          mountGiscus();
        }
      }, { rootMargin: '400px 0px' });
      io.observe(giscusBox);
    } else {
      mountGiscus();
    }
  }

  /* 移动端 TOC 注入 */
  var tocSource = document.getElementById('mobile-toc-source');
  var tocTarget = document.getElementById('mobile-toc-content');
  var tocWrap = document.getElementById('mobile-toc');
  if (tocSource && tocTarget && tocWrap) {
    tocTarget.innerHTML = tocSource.innerHTML;
    tocWrap.classList.remove('hidden');
    tocTarget.querySelectorAll('a').forEach(function(a) {
      a.addEventListener('click', function() { toggleMobileMenu(); });
    });
  }

  /* 图片点击放大灯箱 */
  document.querySelectorAll('.article-prose img, figure img').forEach(function(img) {
    if (img.dataset.lightboxBound) return;
    img.dataset.lightboxBound = '1';
    img.addEventListener('click', function() {
      var overlay = document.createElement('div');
      overlay.className = 'img-lightbox';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', img.alt || '图片预览');
      var frame = document.createElement('div');
      frame.className = 'img-lightbox-frame';
      var zoomed = document.createElement('img');
      zoomed.src = img.currentSrc || img.src;
      zoomed.alt = img.alt || '';
      frame.appendChild(zoomed);
      var captionText = (img.getAttribute('title') || img.getAttribute('alt') || '').trim();
      if (captionText) {
        var cap = document.createElement('div');
        cap.className = 'img-lightbox-caption';
        cap.textContent = captionText;
        frame.appendChild(cap);
      }
      var hint = document.createElement('div');
      hint.className = 'img-lightbox-hint';
      hint.textContent = 'ESC 或点击任意处关闭';
      overlay.appendChild(frame);
      overlay.appendChild(hint);
      overlay.addEventListener('click', function() { overlay.remove(); });
      document.body.appendChild(overlay);
      requestAnimationFrame(function() { overlay.classList.add('is-open'); });
    });
  });

  /* Tomorrow Light 风格代码块顶栏（自动识别语言 + 复制按钮） */
  document.querySelectorAll('pre').forEach(function(pre) {
    if (pre.parentNode && pre.parentNode.classList && pre.parentNode.classList.contains('code-block')) return;
    var codeEl = pre.querySelector('code');
    var lang = 'CODE';
    if (codeEl && codeEl.dataset && codeEl.dataset.lang) {
      lang = codeEl.dataset.lang.toUpperCase();
    } else if (codeEl && codeEl.className) {
      var m = codeEl.className.match(/language-([a-z0-9_+-]+)/i);
      if (m) lang = m[1].toUpperCase();
    }

    var wrapper = document.createElement('div');
    wrapper.className = 'code-block';

    var bar = document.createElement('div');
    bar.className = 'code-header-bar';

    var langSpan = document.createElement('span');
    langSpan.className = 'code-lang-label';
    langSpan.textContent = lang;
    bar.appendChild(langSpan);

    var btn = document.createElement('button');
    btn.className = 'code-copy-btn';
    btn.type = 'button';
    btn.title = '复制代码';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg><span>复制</span>';
    bar.appendChild(btn);

    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(bar);
    wrapper.appendChild(pre);

    btn.addEventListener('click', function() {
      var text = (codeEl || pre).textContent;
      navigator.clipboard.writeText(text).then(function() {
        btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg><span>已复制</span>';
        setTimeout(function() {
          btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg><span>复制</span>';
        }, 1500);
      });
    });
  });

  /* TOC 层级序号、单 rAF 合批滚动联动（零布局抖动 + 仅切换章节时更新 DOM） */
  var tocNav = document.getElementById('toc-nav');
  var tocScrollBox = document.getElementById('toc-scroll-body') || (tocNav && tocNav.closest('.toc-sidebar'));
  var progressPct = document.getElementById('toc-progress-pct');
  var progressBar = document.getElementById('reading-progress-bar');
  var ringFill = document.getElementById('btt-ring-fill');
  var readingDockEl = document.getElementById('reading-dock');
  var RING_CIRC = 72.26;
  var cachedDocH = 0;
  var lastPct = -1;
  var lastDockVisible = null;
  var lastActiveLink = null;
  var lastActiveTopLi = null;
  var topItems = [];
  var headings = [];

  function refreshDocMetrics() {
    cachedDocH = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }
  refreshDocMetrics();

  if (tocNav) {
    /* 自动为 TOC 注入清晰层级序号（1 / 1.1）与圆点结构 */
    topItems = tocNav.querySelectorAll('#TableOfContents > ul > li');
    topItems.forEach(function(li, idx) {
      var h2Num = idx + 1;
      var topLink = li.querySelector(':scope > a');
      if (topLink && !topLink.dataset.numbered) {
        topLink.dataset.numbered = '1';
        topLink.classList.add('toc-link-h2');
        var labelWrap = document.createElement('span');
        labelWrap.className = 'toc-label';
        while (topLink.firstChild) {
          labelWrap.appendChild(topLink.firstChild);
        }
        var badge = document.createElement('span');
        badge.className = 'toc-num';
        badge.textContent = h2Num + '.';
        topLink.appendChild(badge);
        topLink.appendChild(labelWrap);
      }
      var subLinks = li.querySelectorAll(':scope > ul > li > a');
      subLinks.forEach(function(subLink, subIdx) {
        if (subLink.dataset.numbered) return;
        subLink.dataset.numbered = '1';
        subLink.classList.add('toc-link-h3');
        var subLabel = document.createElement('span');
        subLabel.className = 'toc-label';
        while (subLink.firstChild) {
          subLabel.appendChild(subLink.firstChild);
        }
        var subBadge = document.createElement('span');
        subBadge.className = 'toc-sub-num';
        subBadge.textContent = h2Num + '.' + (subIdx + 1);
        subLink.appendChild(subBadge);
        subLink.appendChild(subLabel);
      });
    });
    tocNav.querySelectorAll('#TableOfContents a').forEach(function(a) {
      if (!a.querySelector('.toc-label')) {
        var wrap = document.createElement('span');
        wrap.className = 'toc-label';
        while (a.firstChild) wrap.appendChild(a.firstChild);
        a.appendChild(wrap);
      }
    });

    var tocLinks = tocNav.querySelectorAll('#TableOfContents a');
    tocLinks.forEach(function(link) {
      var href = link.getAttribute('href') || '';
      if (!href.startsWith('#')) return;
      var id = decodeURIComponent(href.slice(1));
      var el = document.getElementById(id);
      if (el) headings.push({ el: el, link: link, topLi: link.closest('#TableOfContents > ul > li') });
    });
  }

  var scrollRafId = 0;
  function runScrollFrame() {
    scrollRafId = 0;
    var sy = window.scrollY;

    /* 1. 阅读进度（GPU scaleX，零布局回流） */
    if (progressPct || progressBar || ringFill) {
      if (cachedDocH <= 0) refreshDocMetrics();
      var ratio = cachedDocH > 0 ? Math.min(1, Math.max(0, sy / cachedDocH)) : 0;
      var pct = Math.round(ratio * 100);
      if (progressPct && pct !== lastPct) {
        lastPct = pct;
        progressPct.textContent = pct + '%';
      }
      if (progressBar) progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      if (ringFill) ringFill.style.strokeDashoffset = (RING_CIRC * (1 - ratio)).toFixed(2);
    }

    /* 2. 底部悬浮阅读栏显隐（仅状态变化时改 DOM） */
    if (readingDockEl) {
      var shouldShow = sy > 260;
      if (shouldShow !== lastDockVisible) {
        lastDockVisible = shouldShow;
        readingDockEl.classList.toggle('opacity-0', !shouldShow);
        readingDockEl.classList.toggle('pointer-events-none', !shouldShow);
        readingDockEl.classList.toggle('opacity-100', shouldShow);
      }
    }

    /* 3. TOC 激活章节同步（仅跨章节时修改类与滚动目录，零多余 reflow） */
    if (headings.length) {
      var threshold = window.innerHeight * 0.24;
      var current = headings[0];
      for (var i = headings.length - 1; i >= 0; i--) {
        if (headings[i].el.getBoundingClientRect().top <= threshold) {
          current = headings[i];
          break;
        }
      }
      if (current && current.link !== lastActiveLink) {
        if (lastActiveLink) lastActiveLink.classList.remove('toc-active');
        if (lastActiveTopLi && lastActiveTopLi !== current.topLi) {
          lastActiveTopLi.classList.remove('toc-group-active');
        }
        current.link.classList.add('toc-active');
        if (current.topLi) current.topLi.classList.add('toc-group-active');
        lastActiveLink = current.link;
        lastActiveTopLi = current.topLi;

        if (tocScrollBox && tocScrollBox.scrollHeight > tocScrollBox.clientHeight) {
          var linkTop = current.link.offsetTop - tocScrollBox.offsetTop;
          var curTop = tocScrollBox.scrollTop;
          var boxH = tocScrollBox.clientHeight;
          if (linkTop < curTop + 24 || linkTop > curTop + boxH - 48) {
            tocScrollBox.scrollTo({ top: Math.max(0, linkTop - boxH * 0.4), behavior: 'smooth' });
          }
        }
      }
    }
  }

  function onScrollThrottled() {
    if (!scrollRafId) scrollRafId = requestAnimationFrame(runScrollFrame);
  }
  window.addEventListener('scroll', onScrollThrottled, { passive: true });
  window.addEventListener('resize', function() { refreshDocMetrics(); onScrollThrottled(); }, { passive: true });
  window.addEventListener('load', function() { refreshDocMetrics(); onScrollThrottled(); }, { passive: true });
  runScrollFrame();

  /* 访问统计（< 10 或冷启动为 0 时隐藏） */
  var STATS_TTL = 5 * 60 * 1000;
  var MIN_VISIBLE_PV = 10;

  function getCache(key) {
    try {
      var raw = sessionStorage.getItem('stats:' + key);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (Date.now() - c.ts > STATS_TTL) { sessionStorage.removeItem('stats:' + key); return null; }
      return c.pv;
    } catch(e) { return null; }
  }
  function setCache(key, pv) {
    try { sessionStorage.setItem('stats:' + key, JSON.stringify({ ts: Date.now(), pv: pv })); } catch(e) {}
  }
  function renderPV(el, pv) {
    var n = Number(pv);
    if (!Number.isFinite(n) || n < MIN_VISIBLE_PV) {
      el.textContent = '';
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    el.textContent = '· ' + n.toLocaleString('zh-CN') + ' 次阅读';
  }

  var listEls = document.querySelectorAll('.page-stats[data-path]');
  if (listEls.length) {
    var uncached = [];
    listEls.forEach(function(el) {
      var path = el.getAttribute('data-path');
      var cached = getCache(path);
      if (cached !== null) renderPV(el, cached);
      else uncached.push({ el: el, path: path });
    });
    if (uncached.length) {
      var paths = Array.from(new Set(uncached.map(function(u) { return u.path; }))).join(',');
      fetch('/api/stats?paths=' + encodeURIComponent(paths))
        .then(function(r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function(d) {
          uncached.forEach(function(u) {
            var pv = d[u.path] ? d[u.path].pageviews : 0;
            setCache(u.path, pv);
            renderPV(u.el, pv);
          });
        }).catch(function() {
          uncached.forEach(function(u) { renderPV(u.el, 0); });
        });
    }
  }

  var pageStatsEl = document.getElementById('page-stats');
  if (pageStatsEl) {
    var pagePath = location.pathname;
    var cached = getCache(pagePath);
    if (cached !== null) renderPV(pageStatsEl, cached);
    else {
      fetch('/api/stats?path=' + encodeURIComponent(pagePath))
        .then(function(r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function(d) {
          var pv = d && d.pageviews ? Number(d.pageviews) : 0;
          setCache(pagePath, pv);
          renderPV(pageStatsEl, pv);
        }).catch(function() { renderPV(pageStatsEl, 0); });
    }
  }

  var siteStatsEl = document.getElementById('site-stats');
  if (siteStatsEl) {
    function showSiteStats(pv) {
      var n = Number(pv);
      if (!Number.isFinite(n) || n < MIN_VISIBLE_PV) return;
      siteStatsEl.querySelector('.site-pv').textContent = n.toLocaleString('zh-CN');
      siteStatsEl.classList.remove('hidden');
      siteStatsEl.classList.add('inline-flex');
    }
    var siteCached = getCache('__site__');
    if (siteCached !== null) showSiteStats(siteCached);
    else {
      fetch('/api/site-stats')
        .then(function(r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function(d) {
          if (d && d.total_pageviews !== undefined) {
            setCache('__site__', d.total_pageviews);
            showSiteStats(d.total_pageviews);
          }
        }).catch(function() {});
    }
  }

  /* 底部双键胶囊显隐与目录左沿精准对齐（随窗口缩放与 1/2/3 档宽度实时校准） */
  var readingDock = document.getElementById('reading-dock');
  var tocAside = document.querySelector('.toc-sidebar');
  function syncReadingDockAlign() {
    if (!readingDock) return;
    if (tocAside && window.innerWidth >= 1060) {
      var rect = tocAside.getBoundingClientRect();
      if (rect.width > 0) {
        readingDock.style.left = Math.round(rect.left) + 'px';
        readingDock.style.right = 'auto';
        return;
      }
    }
    readingDock.style.left = '';
    readingDock.style.right = '';
  }
  syncReadingDockAlign();
  window.addEventListener('resize', syncReadingDockAlign, { passive: true });
  var sheetEl = document.querySelector('.page-sheet');
  if (sheetEl) {
    sheetEl.addEventListener('transitionend', function() { syncReadingDockAlign(); refreshDocMetrics(); });
    if ('ResizeObserver' in window) {
      new ResizeObserver(function() { syncReadingDockAlign(); refreshDocMetrics(); }).observe(sheetEl);
    }
  }

  /* 全站搜索 */
  var input = document.getElementById('search-input');
  if (!input) return;
  input.addEventListener('input', function() {
    var rawQuery = this.value.trim();
    var query = rawQuery.toLowerCase();
    loadSearchIndex().then(function(index) {
      if (!query) {
        renderSearchResults(index.slice(0, 6), '');
        return;
      }
      var matches = index.filter(function(item) {
        var haystack = [
          item.title || '',
          item.summary || '',
          (item.categories || []).join(' '),
          (item.tags || []).join(' ')
        ].join(' ').toLowerCase();
        return haystack.includes(query);
      });
      renderSearchResults(matches, rawQuery);
    });
  });
});
