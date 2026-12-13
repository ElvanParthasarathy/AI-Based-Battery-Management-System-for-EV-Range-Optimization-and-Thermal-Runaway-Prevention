import {bindStudioMobile} from './mobile-nav.js'
import {bindChoiceMotion} from './choice-motion.js'
// Adapted from ElvanNavilStudio packages/navil-ui/shell-runtime.js.
// React handles page changes locally. See NOTICE and LICENSE.
export function initializeNavilShell() {
  if (window.__elvanShellInit) return;
  window.__elvanShellInit = true;

  var configuration = document.getElementById('app-shell')?.dataset;
  var MAIN_LEVEL_PATHS = JSON.parse(configuration?.rootPaths || '[]');
  function normPath(p) {
    return (p || '/').toLowerCase().replace(/\/$/, '') || '/';
  }

  function matchesNavLink(link, path) {
    if (normPath(link.pathname) === path) return true;
    return (link.dataset.navPrefixes || '').split(' ').some(function (prefix) {
      return prefix && (path === prefix || path.startsWith(prefix + '/'));
    });
  }

  function getSavedTheme() {
    try { return localStorage.getItem('theme') || 'auto'; } catch (e) { return 'auto'; }
  }

  function syncActiveNavItems(pathname, rootDoc) {
    var doc = rootDoc || document;
    var p = normPath(pathname);
    var isMain = MAIN_LEVEL_PATHS.indexOf(p) !== -1;
    var sidebar = doc.getElementById('app-sidebar');
    if (sidebar) sidebar.classList.toggle('mobile-hidden-nav', !isMain);
    var main = doc.getElementById('app-main-content');
    if (main) {
      main.classList.toggle('no-bottom-nav', !isMain);
      main.classList.toggle('mobile-full-width', !isMain);
    }
    if (!sidebar) return;

    sidebar.querySelectorAll('[data-nav-key]').forEach(function (link) {
      var active = matchesNavLink(link, p);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      link.classList.remove('nav-preview');
      link.classList.toggle('active', active);
      var badge = link.querySelector('.nav-badge');
      if (badge) badge.classList.toggle('is-active-badge', active);
    });
    sidebar.dispatchEvent(new CustomEvent('elvan:nav-change', { detail: p }));
  }

  function applyTheme(next, rootDoc) {
    var doc = rootDoc || document;
    try { localStorage.setItem('theme', next); } catch (e) {}
    var effective = next === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : next;
    doc.documentElement.setAttribute('data-theme', effective);
    doc.documentElement.setAttribute('data-theme-mode', next);
    if (doc === document && window.bmsDesktop && typeof window.bmsDesktop.syncTheme === 'function') {
      window.bmsDesktop.syncTheme(effective);
    }

    if (doc === document && configuration?.embeddedAppId && window.parent !== window) {
      window.parent.postMessage({ type: 'IFRAMETHEMECHANGE', appId: configuration.embeddedAppId, isDark: effective === 'dark' }, '*');
    }

    doc.querySelectorAll('[data-theme-choice]').forEach(function (el) {
      var choice = el.getAttribute('data-theme-choice');
      el.classList.toggle('active', choice === next);
      el.classList.toggle('selected', choice === next);
      if (el.matches('button')) el.setAttribute('aria-pressed', String(choice === next));
    });
  }

  function bindFloatingNav() {
    const track = document.querySelector('#app-sidebar .sidebar-nav')
    if (!track || track.dataset.adaptiveNav) return
    track.dataset.adaptiveNav = '1'
    const mobile = matchMedia('(max-width: 768px)')
    let release
    const mount = () => {
      release?.()
      release = mobile.matches ? bindStudioMobile(normPath) : bindChoiceMotion(track, true)
    }
    mobile.addEventListener('change', mount)
    mount()
  }

  function bindSegmentDrag(track) {
    bindChoiceMotion(track)
  }

  function setSidebarPopupOpen(trigger, open) {
    var popup = document.getElementById(trigger.getAttribute('aria-controls'));
    if (!popup) return;
    if (open) popup.querySelector('.preference-advanced[open]')?.removeAttribute('open');
    popup.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    trigger.classList.toggle('active-trigger', open);
  }

  function closeSidebarPopups() {
    document.querySelectorAll('[data-sidebar-popup] > [aria-expanded="true"]').forEach(function (trigger) {
      setSidebarPopupOpen(trigger, false);
    });
  }

  var sidebarPopupDismissalBound = false;
  function bindPersistentShellEvents() {
    bindFloatingNav();

    document.querySelectorAll('[data-sidebar-popup]').forEach(function (zone) {
      if (zone.dataset.bound) return;
      zone.dataset.bound = '1';
      var trigger = zone.querySelector('[aria-controls]');
      trigger.addEventListener('click', function () {
        var open = trigger.getAttribute('aria-expanded') === 'true';
        closeSidebarPopups();
        if (!open) setSidebarPopupOpen(trigger, true);
      });
      zone.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || trigger.getAttribute('aria-expanded') !== 'true') return;
        e.stopPropagation();
        setSidebarPopupOpen(trigger, false);
        trigger.focus();
      });
      zone.addEventListener('focusout', function (e) {
        if (e.relatedTarget && !zone.contains(e.relatedTarget)) setSidebarPopupOpen(trigger, false);
      });
    });

    if (!sidebarPopupDismissalBound) {
      sidebarPopupDismissalBound = true;
      document.addEventListener('pointerdown', function (e) {
        if (!e.target.closest('[data-sidebar-popup]')) closeSidebarPopups();
      });
    }

    document.querySelectorAll('#app-sidebar [data-theme-choice]').forEach(function (el) {
      if (el.dataset.themeBound) return;
      el.dataset.themeBound = '1';
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var choice = el.getAttribute('data-theme-choice');
        if (choice) applyTheme(choice, document);
      });
    });
  }

  function bindPerPageMobileMenuAndThemes() {
    document.querySelectorAll('.settings-theme-slider-container, [data-preference-segment]').forEach(bindSegmentDrag);
    document.querySelectorAll('main [data-theme-choice], #mobile-menu-dropdown [data-theme-choice], #desktop-topbar-actions [data-theme-choice]').forEach(function (el) {
      if (el.dataset.themeBound) return;
      el.dataset.themeBound = '1';
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var choice = el.getAttribute('data-theme-choice');
        if (choice) applyTheme(choice, document);
      });
    });

    var menuButtons = Array.from(document.querySelectorAll('[data-mobile-menu-trigger]'));
    var backdrop = document.getElementById('mobile-menu-backdrop');
    var dropdown = document.getElementById('mobile-menu-dropdown');
    var menuPanels = Array.from(dropdown?.querySelectorAll('[data-mobile-menu-panel]') || []);

    function showMobileMenuPanel(trigger) {
      menuButtons.forEach(function (button) {
        button.setAttribute('aria-expanded', String(button === trigger));
      });
      var panelId = trigger?.getAttribute('aria-controls');
      if (trigger) dropdown.querySelector('.preference-advanced[open]')?.removeAttribute('open');
      menuPanels.forEach(function (panel) { panel.hidden = panel.id !== panelId; });
      dropdown.classList.toggle('is-language-panel', panelId === 'mobile-language-panel');
    }

    function closeMobileMenu() {
      var trigger = menuButtons.find(function (button) { return button.getAttribute('aria-expanded') === 'true'; });
      menuButtons.forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
      if (!dropdown) {
        if (backdrop) {
          backdrop.classList.remove('is-entering', 'is-open', 'is-closing');
          backdrop.style.display = 'none';
        }
        return;
      }
      if (dropdown._elvanCloseTimer) {
        clearTimeout(dropdown._elvanCloseTimer);
        dropdown._elvanCloseTimer = 0;
      }
      var wasActive = dropdown.classList.contains('is-open') || dropdown.classList.contains('is-entering');
      if (!wasActive) {
        dropdown.classList.remove('is-closing');
        dropdown.style.display = 'none';
        showMobileMenuPanel(null);
        if (backdrop) {
          backdrop.classList.remove('is-entering', 'is-open', 'is-closing');
          backdrop.style.display = 'none';
        }
        return;
      }
      dropdown.classList.remove('is-entering', 'is-open');
      dropdown.classList.add('is-closing');
      trigger?.focus({ preventScroll: true });
      if (backdrop) {
        backdrop.classList.remove('is-entering', 'is-open');
        backdrop.classList.add('is-closing');
      }
      dropdown._elvanCloseTimer = window.setTimeout(function () {
        dropdown._elvanCloseTimer = 0;
        dropdown.classList.remove('is-closing', 'is-entering', 'is-open');
        dropdown.style.display = 'none';
        showMobileMenuPanel(null);
        if (backdrop) {
          backdrop.classList.remove('is-closing', 'is-entering', 'is-open');
          backdrop.style.display = 'none';
        }
      }, 145);
    }

    if (dropdown && backdrop && !dropdown.dataset.menuBound) {
      dropdown.dataset.menuBound = '1';
      menuButtons.forEach(function (button) {
        button.addEventListener('click', function (e) {
          e.stopPropagation();
          if (button.getAttribute('aria-expanded') === 'true') {
            closeMobileMenu();
            return;
          }
          if (dropdown._elvanCloseTimer) {
            clearTimeout(dropdown._elvanCloseTimer);
            dropdown._elvanCloseTimer = 0;
          }
          showMobileMenuPanel(button);
          if (dropdown.classList.contains('is-open')) return;
          dropdown.classList.remove('is-closing', 'is-open');
          dropdown.classList.add('is-entering');
          backdrop.classList.remove('is-closing', 'is-open');
          backdrop.classList.add('is-entering');
          dropdown.style.display = 'block';
          backdrop.style.display = 'block';
          void dropdown.offsetWidth;
          requestAnimationFrame(function () {
            if (!dropdown.classList.contains('is-entering')) return;
            dropdown.classList.remove('is-entering');
            dropdown.classList.add('is-open');
            backdrop.classList.remove('is-entering');
            backdrop.classList.add('is-open');
            dropdown.focus({ preventScroll: true });
          });
        });
      });
      backdrop.addEventListener('click', closeMobileMenu);
      [...menuButtons, dropdown].forEach(function (element) {
        element.addEventListener('keydown', function (e) {
          if (e.key !== 'Escape') return;
          if (!menuButtons.some(function (button) { return button.getAttribute('aria-expanded') === 'true'; })) return;
          e.preventDefault();
          closeMobileMenu();
        });
      });
    }
  }

  var mobileChrome = window.matchMedia('(max-width: 768px)');
  var chromeFrame = 0;
  var lastChromeScrollY = Math.max(0, window.scrollY);
  var lastChromeScrollAt = performance.now();
  var prevDownSpeed = 0;
  var fastDownTravel = 0;
  var chromeScrollStopTimer = 0;
  var suppressScrollHideUntil = 0;

  function canHideScrollChrome(shell) {
    if (!shell || !mobileChrome.matches) return false;
    if (shell.classList.contains('is-tab-swapping')) return false;
    var scrollEl = getScrollEl();
    var scrollY = scrollEl ? scrollEl.scrollTop : window.scrollY;
    var scrollSpace = scrollEl ? (scrollEl.scrollHeight - scrollEl.clientHeight) : (document.documentElement.scrollHeight - window.innerHeight);
    if (scrollY <= 36) return false;
    if (scrollSpace <= 48) return false;
    if (!scrollEl && document.body.style.overflow === 'hidden') return false;
    var drop = document.getElementById('mobile-menu-dropdown');
    if (drop && (drop.classList.contains('is-open') || drop.classList.contains('is-entering') || drop.classList.contains('is-closing'))) return false;
    if (shell.querySelector(':scope > .writing-search-dock:not([hidden])')) return false;
    if (document.querySelector('dialog.writing-controls-sheet[open]')) return false;
    return true;
  }

  function setScrollChromeHidden(hidden) {
    var shell = document.getElementById('app-shell');
    if (!shell) return;
    if (hidden && !canHideScrollChrome(shell)) hidden = false;
    shell.toggleAttribute('data-scroll-chrome-hidden', hidden);
  }

  function getScrollEl() {
    var main = document.getElementById('app-main-content');
    if (main && getComputedStyle(main).overflowY === 'auto') return main;
    return null;
  }

  function getScrollY() {
    var el = getScrollEl();
    return el ? el.scrollTop : window.scrollY;
  }

  var scrollHideTimer = 0;
  function markScrolling() {
    document.documentElement.setAttribute('data-scrolling', '');
    var shell = document.getElementById('app-shell');
    if (shell) shell.setAttribute('data-scrolling', '');
    if (scrollHideTimer) clearTimeout(scrollHideTimer);
    scrollHideTimer = window.setTimeout(function () {
      scrollHideTimer = 0;
      document.documentElement.removeAttribute('data-scrolling');
      var sh = document.getElementById('app-shell');
      if (sh) sh.removeAttribute('data-scrolling');
    }, 900);
  }

  function resetScrollChromeState(suppressMs) {
    if (chromeScrollStopTimer) {
      clearTimeout(chromeScrollStopTimer);
      chromeScrollStopTimer = 0;
    }
    lastChromeScrollY = Math.max(0, getScrollY());
    lastChromeScrollAt = performance.now();
    prevDownSpeed = 0;
    fastDownTravel = 0;
    if (suppressMs) {
      suppressScrollHideUntil = performance.now() + suppressMs;
    }
    setScrollChromeHidden(false);
  }

  function onChromeScroll() {
    markScrolling();
    queueMobileChrome();
    var shell = document.getElementById('app-shell');
    if (!shell) {
      resetScrollChromeState(0);
      return;
    }
    if (!mobileChrome.matches) {
      if (shell.hasAttribute('data-scroll-chrome-hidden')) {
        setScrollChromeHidden(false);
      }
      return;
    }
    var now = performance.now();
    var curY = Math.max(0, getScrollY());
    var delta = curY - lastChromeScrollY;
    var dtMs = Math.max(8, now - lastChromeScrollAt);
    lastChromeScrollY = curY;
    lastChromeScrollAt = now;
    if (now < suppressScrollHideUntil) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      return;
    }

    if (chromeScrollStopTimer) clearTimeout(chromeScrollStopTimer);
    chromeScrollStopTimer = window.setTimeout(function () {
      chromeScrollStopTimer = 0;
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
    }, mobileChrome.matches ? 210 : 320);

    if (!canHideScrollChrome(shell)) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
      return;
    }

    // Scrolling UP -> never hide, restore immediately (matching Udukkai KMP).
    if (delta < -2) {
      prevDownSpeed = 0;
      fastDownTravel = 0;
      setScrollChromeHidden(false);
      return;
    }

    // Scrolling DOWN -> hide on accelerated/smooth downward scroll.
    if (delta > 0) {
      if (dtMs > 140) {
        prevDownSpeed = 0;
        fastDownTravel = 0;
      }
      var downSpeed = (delta / dtMs) * 1000;
      var speedGate = mobileChrome.matches ? 780 : 520;
      var accelGate = mobileChrome.matches ? 580 : 360;
      var isAccelerated = downSpeed >= speedGate ||
        (downSpeed >= accelGate && prevDownSpeed >= 180 && downSpeed > prevDownSpeed * 1.12);
      if (isAccelerated) {
        fastDownTravel += delta;
        if (fastDownTravel >= 22 || (delta >= 24 && downSpeed >= speedGate)) {
          setScrollChromeHidden(true);
        }
      } else if (downSpeed < accelGate) {
        fastDownTravel = 0;
      }
      prevDownSpeed = downSpeed;
    }
  }

  function onChromeScrollEnd() {
    prevDownSpeed = 0;
    fastDownTravel = 0;
    if (chromeScrollStopTimer) {
      clearTimeout(chromeScrollStopTimer);
      chromeScrollStopTimer = 0;
    }
    setScrollChromeHidden(false);
    syncMobileChrome();
  }

  function hasContentUnderTopHeader(shell) {
    var scrollY = getScrollY();
    if (scrollY <= 4) return false;
    if (shell.classList.contains('is-electron')) return true;
    var header = shell.querySelector(':scope > .mobile-topbar');
    var cutoff = (header ? header.getBoundingClientRect().bottom : 64) - 2;
    var body = document.querySelector('#app-main-content .main-content-body');
    if (!body) return false;
    var root = body.firstElementChild || body;
    var targets = root.querySelectorAll('h1, h2, h3, p, blockquote, img, .bento-card, .category-card, .store-app-card, .store-project-card, .dict-card, .about-card, .ms-hero-icon, .ms-hero-title, .variant-header-slot, .expand-pill, .quote-card, .art-card, .poem-card');
    for (var i = 0; i < targets.length; i++) {
      var el = targets[i];
      if (el.offsetHeight <= 0) continue;
      var r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 4 && r.top < cutoff) {
        return true;
      }
    }
    return false;
  }

  function hasContentUnderBottomChrome(shell, main) {
    var hasDock = Boolean(shell.querySelector(':scope > .writing-list-dock, :scope > .tool-mobile-dock'));
    var hasBottom = (main && !main.classList.contains('no-bottom-nav')) || hasDock;
    if (!hasBottom) return false;
    var threshold = hasDock ? 2 : 10;
    var scroller = getScrollEl();
    var moreBelow = scroller
      ? (scroller.scrollTop + scroller.clientHeight) < (scroller.scrollHeight - threshold)
      : (window.scrollY + window.innerHeight) < (document.documentElement.scrollHeight - threshold);
    return moreBelow;
  }

  function syncMobileChrome() {
    chromeFrame = 0;
    var shell = document.getElementById('app-shell');
    if (!shell) return;
    var scrollY = getScrollY();
    if (!mobileChrome.matches) {
      shell.removeAttribute('data-scroll-chrome-hidden');
      var dtProgress = Math.min(1, Math.max(0, (scrollY - 8) / 44));
      [shell.querySelector(':scope > .desktop-topbar'), shell.querySelector(':scope > .electron-topbar')].forEach(function (bar) {
        if (!bar) return;
        bar.style.setProperty('--desktop-title-opacity', String(1 - dtProgress));
        bar.style.setProperty('--desktop-title-offset', (-8 * dtProgress) + 'px');
        bar.classList.toggle('is-title-faded', dtProgress >= 0.85);
      });
      shell.toggleAttribute('data-desktop-scrolled', scrollY > 4);
      shell.removeAttribute('data-mobile-scrolled');
      shell.removeAttribute('data-mobile-bottom-fade');
      return;
    }
    shell.removeAttribute('data-desktop-scrolled');
    var progress = Math.min(1, Math.max(0, (scrollY - 12) / 64));
    [shell.querySelector(':scope > .mobile-topbar'), shell.querySelector(':scope > .electron-topbar')].forEach(function (header) {
      if (!header) return;
      header.style.setProperty('--mobile-title-opacity', String(1 - progress));
      header.style.setProperty('--mobile-title-offset', (-8 * progress) + 'px');
    });
    var main = document.getElementById('app-main-content');
    var scrolledTop = hasContentUnderTopHeader(shell);
    var bottomNeeded = hasContentUnderBottomChrome(shell, main);
    shell.toggleAttribute('data-mobile-scrolled', scrolledTop);
    shell.toggleAttribute('data-mobile-bottom-fade', bottomNeeded);
  }

  function queueMobileChrome() {
    if (!chromeFrame) {
      chromeFrame = window.requestAnimationFrame(syncMobileChrome);
    }
  }

  window.addEventListener('scroll', onChromeScroll, { passive: true });
  window.addEventListener('scrollend', onChromeScrollEnd, { passive: true });
  window.addEventListener('resize', syncMobileChrome);
  mobileChrome.addEventListener('change', function () {
    resetScrollChromeState(0);
    syncMobileChrome();
  });
  window.addEventListener('pageshow', function () {
    resetScrollChromeState(160);
    syncMobileChrome();
  });

  function bindMainScroll() {
    var main = document.getElementById('app-main-content');
    if (!main || main.dataset.scrollBound === '1') return;
    main.dataset.scrollBound = '1';
    main.addEventListener('scroll', onChromeScroll, { passive: true });
    main.addEventListener('scrollend', onChromeScrollEnd, { passive: true });
  }

  function refreshShell() {
    configuration = document.getElementById('app-shell')?.dataset;
    MAIN_LEVEL_PATHS = JSON.parse(configuration?.rootPaths || '[]');
    syncActiveNavItems(window.location.pathname, document);
    applyTheme(getSavedTheme(), document);
    bindPersistentShellEvents();
    bindPerPageMobileMenuAndThemes();
    bindMainScroll();
    syncMobileChrome();
    queueMobileChrome();
  }

  window.addEventListener('navil:refresh', refreshShell);
  refreshShell();

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    if (getSavedTheme() === 'auto') applyTheme('auto', document);
  });
}
