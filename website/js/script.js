// ==========================================================================
// Oorty by Sednium — Site Controller
// Theme switch suppression, accessible tabs, drawer, copy, FAQ filter.
// ==========================================================================

(function () {
    'use strict';

    const $ = (selector, context = document) => context.querySelector(selector);
    const $$ = (selector, context = document) => [...context.querySelectorAll(selector)];

    const REDUCED_MOTION_QUERY = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const ICONS = {
        check: '<svg class="toast-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
        copy: '<svg class="toast-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        moon: '<svg class="toast-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
        sun: '<svg class="toast-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>',
        warning: '<svg class="toast-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    };

    function showToast(message, icon = 'check') {
        const container = $('#toast-container');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.innerHTML = `${ICONS[icon] || ICONS.check}<span></span>`;
        toast.querySelector('span').textContent = message;
        container.appendChild(toast);

        window.setTimeout(() => {
            toast.style.opacity = '0';
            if (!REDUCED_MOTION_QUERY || !REDUCED_MOTION_QUERY.matches) {
                toast.style.transform = 'translateY(8px)';
            }
            window.setTimeout(() => toast.remove(), 260);
        }, 2600);
    }

    // ------------------------------------------------------------------
    // Theme with transition suppression on switch (better-ui)
    // ------------------------------------------------------------------
    const themeToggle = $('#themeToggle');
    const root = document.documentElement;
    const THEME_STORAGE_KEY = 'oorty-theme';

    function withTransitionsSuppressed(callback) {
        const style = document.createElement('style');
        style.append(
            document.createTextNode('*,*::before,*::after{transition:none !important}')
        );
        document.head.appendChild(style);
        callback();
        if (document.body) {
            void document.body.offsetHeight;
        }
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => style.remove());
        });
    }

    function applyTheme(theme, { suppressTransitions = false } = {}) {
        const update = () => {
            root.setAttribute('data-theme', theme);
            if (themeToggle) {
                const isDark = theme === 'dark';
                themeToggle.setAttribute(
                    'aria-label',
                    isDark ? 'Switch to light theme' : 'Switch to dark theme'
                );
            }
        };

        if (suppressTransitions) {
            withTransitionsSuppressed(update);
        } else {
            update();
        }
    }

    function initTheme() {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        const colorSchemeMql = window.matchMedia
            ? window.matchMedia('(prefers-color-scheme: light)')
            : null;
        const initial = saved || (colorSchemeMql && colorSchemeMql.matches ? 'light' : 'dark');
        applyTheme(initial, { suppressTransitions: false });

        if (colorSchemeMql) {
            colorSchemeMql.addEventListener('change', (event) => {
                if (!localStorage.getItem(THEME_STORAGE_KEY)) {
                    applyTheme(event.matches ? 'light' : 'dark', { suppressTransitions: true });
                }
            });
        }
    }

    if (themeToggle) {
        themeToggle.addEventListener('click', () => {
            const current = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
            const next = current === 'dark' ? 'light' : 'dark';
            applyTheme(next, { suppressTransitions: true });
            localStorage.setItem(THEME_STORAGE_KEY, next);
            showToast(`Theme: ${next}`, next === 'dark' ? 'moon' : 'sun');
        });
    }

    initTheme();

    // ------------------------------------------------------------------
    // Mobile drawer
    // ------------------------------------------------------------------
    const drawer = $('#mobileDrawer');
    const hamburger = $('#hamburger');
    const drawerClose = $('#drawerClose');
    let lastFocused = null;

    function openDrawer() {
        if (!drawer) return;
        lastFocused = document.activeElement;
        drawer.classList.add('open');
        drawer.setAttribute('aria-hidden', 'false');
        document.body.classList.add('menu-open');
        if (hamburger) hamburger.setAttribute('aria-expanded', 'true');
        window.setTimeout(() => drawerClose && drawerClose.focus(), 40);
    }

    function closeDrawer({ restoreFocus = true } = {}) {
        if (!drawer) return;
        drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('menu-open');
        if (hamburger) hamburger.setAttribute('aria-expanded', 'false');
        if (restoreFocus && lastFocused && typeof lastFocused.focus === 'function') {
            lastFocused.focus();
        }
    }

    if (hamburger) {
        hamburger.addEventListener('click', () => {
            if (drawer && drawer.classList.contains('open')) {
                closeDrawer();
            } else {
                openDrawer();
            }
        });
    }

    if (drawerClose) {
        drawerClose.addEventListener('click', () => closeDrawer());
    }

    if (drawer) {
        drawer.addEventListener('click', (event) => {
            if (event.target === drawer) closeDrawer();
        });

        $$('.drawer-link, .drawer-footer a', drawer).forEach((link) => {
            link.addEventListener('click', () => closeDrawer({ restoreFocus: false }));
        });
    }

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && drawer && drawer.classList.contains('open')) {
            closeDrawer();
        }
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth > 768 && drawer && drawer.classList.contains('open')) {
            closeDrawer({ restoreFocus: false });
        }
    });

    // ------------------------------------------------------------------
    // Accessible Tab Groups ([data-tab-group])
    // ------------------------------------------------------------------
    $$('[data-tab-group]').forEach((group) => {
        const tabs = $$('[role="tab"]', group);
        const groupId = group.getAttribute('data-tab-group');
        const panels = $$(`[data-tab-panel="${groupId}"]`);

        function activateTab(targetTab) {
            const targetId = targetTab.getAttribute('data-tab-target');
            tabs.forEach((tab) => {
                const isSelected = tab === targetTab;
                tab.classList.toggle('active', isSelected);
                tab.setAttribute('aria-selected', String(isSelected));
                tab.setAttribute('tabindex', isSelected ? '0' : '-1');
            });
            panels.forEach((panel) => {
                panel.hidden = panel.id !== targetId;
            });
        }

        tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => activateTab(tab));
            tab.addEventListener('keydown', (event) => {
                let nextIndex = null;
                if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
                if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
                if (event.key === 'Home') nextIndex = 0;
                if (event.key === 'End') nextIndex = tabs.length - 1;
                if (nextIndex !== null) {
                    event.preventDefault();
                    activateTab(tabs[nextIndex]);
                    tabs[nextIndex].focus();
                }
            });
        });
    });

    // ------------------------------------------------------------------
    // Copy actions
    // ------------------------------------------------------------------
    function fallbackCopy(text) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        let copied = false;
        try {
            copied = document.execCommand('copy');
        } catch (_err) {
            copied = false;
        }
        textarea.remove();
        return copied;
    }

    async function copyText(text) {
        if (!text) return false;
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            }
            return fallbackCopy(text);
        } catch (_err) {
            return fallbackCopy(text);
        }
    }

    $$('[data-copy]').forEach((button) => {
        button.addEventListener('click', async () => {
            const targetId = button.getAttribute('data-copy-target');
            const text = targetId
                ? ($(`#${targetId}`)?.textContent || '')
                : button.getAttribute('data-copy');
            const copied = await copyText(text);
            showToast(copied ? 'Copied to clipboard' : 'Copy unavailable', copied ? 'copy' : 'warning');
        });
    });

    // ------------------------------------------------------------------
    // FAQ search
    // ------------------------------------------------------------------
    const faqInput = $('#faqInput');
    const faqCards = $$('.faq-card');
    const faqEmpty = $('#faqEmpty');

    if (faqInput) {
        faqInput.addEventListener('input', () => {
            const query = faqInput.value.trim().toLowerCase();
            let visible = 0;

            faqCards.forEach((card) => {
                const matches = !query || card.textContent.toLowerCase().includes(query);
                card.hidden = !matches;
                if (matches) visible += 1;
            });

            if (faqEmpty) faqEmpty.hidden = visible !== 0;
        });
    }

    // ------------------------------------------------------------------
    // Active navigation link
    // ------------------------------------------------------------------
    const navLinks = $$('.nav-link[href^="#"]');
    const sections = $$('main section[id]');

    if ('IntersectionObserver' in window && navLinks.length && sections.length) {
        const byId = new Map(navLinks.map((link) => [link.getAttribute('href'), link]));

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (!entry.isIntersecting) return;
                    navLinks.forEach((link) => {
                        link.classList.remove('active');
                        link.removeAttribute('aria-current');
                    });
                    const link = byId.get(`#${entry.target.id}`);
                    if (link) {
                        link.classList.add('active');
                        link.setAttribute('aria-current', 'true');
                    }
                });
            },
            { rootMargin: '-30% 0px -60% 0px', threshold: 0 }
        );

        sections.forEach((section) => observer.observe(section));
    }

    // ------------------------------------------------------------------
    // Current year
    // ------------------------------------------------------------------
    $$('#currentYear').forEach((element) => {
        element.textContent = String(new Date().getFullYear());
    });
})();
