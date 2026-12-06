import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Download, Menu, X } from 'lucide-react';
import { LINKS, NAV_ITEMS, type RoutePath } from '../data/siteData';

interface NavbarProps {
  currentRoute: RoutePath;
  onNavigate: (route: RoutePath, hash?: `#${string}`) => void;
}

export function Navbar({ currentRoute, onNavigate }: NavbarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeHash, setActiveHash] = useState<string>('');
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (currentRoute !== '/') {
      setActiveHash('');
      return;
    }

    const sectionIds = NAV_ITEMS.map((item) => item.href.slice(1));
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    if (!elements.length || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveHash(`#${entry.target.id}`);
          }
        }
      },
      { rootMargin: '-28% 0px -60% 0px', threshold: 0 },
    );

    for (const el of elements) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [currentRoute]);

  useEffect(() => {
    if (drawerOpen) {
      document.body.classList.add('drawer-open');
      const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }

    document.body.classList.remove('drawer-open');
    return undefined;
  }, [drawerOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
        hamburgerRef.current?.focus();
      }
    }

    function handleResize() {
      if (window.innerWidth > 980 && drawerOpen) {
        setDrawerOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [drawerOpen]);

  function handleNavClick(event: React.MouseEvent<HTMLAnchorElement>, href: `#${string}`) {
    event.preventDefault();
    setDrawerOpen(false);
    onNavigate('/', href);
  }

  function handleLogoClick(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    setDrawerOpen(false);
    onNavigate('/');
  }

  return (
    <>
      <header className="navbar">
        <div className="nav-container">
          <div className="logo-group">
            <a href="/" className="logo-btn" onClick={handleLogoClick} aria-label="Oorty home">
              <img
                src="/assets/oorty_icon.webp"
                alt="Oorty logo"
                className="logo-img"
                width={34}
                height={34}
              />
              <span className="logo-title">Oorty</span>
            </a>
            <a
              href={LINKS.sednium}
              target="_blank"
              rel="noopener noreferrer"
              className="logo-sub"
              title="Visit Sednium Technologies"
            >
              <span>By Sednium</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </div>

          <nav className="nav-links" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => handleNavClick(e, item.href)}
                className={`nav-link${activeHash === item.href ? ' active' : ''}`}
                aria-current={activeHash === item.href ? 'true' : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="nav-actions">
            <a
              href={LINKS.githubRepo}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-icon"
              aria-label="Oorty source on GitHub"
              title="Source on GitHub"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" />
              </svg>
            </a>

            <motion.a
              href={LINKS.releasesLatest}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm nav-download-btn"
              whileTap={{ scale: 0.96 }}
            >
              <span>Download</span>
              <Download size={15} aria-hidden="true" />
            </motion.a>

            <button
              ref={hamburgerRef}
              type="button"
              className="btn-icon hamburger-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-drawer"
            >
              <Menu size={19} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              className="drawer-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => {
                setDrawerOpen(false);
                hamburgerRef.current?.focus();
              }}
              aria-hidden="true"
            />
            <motion.div
              id="mobile-drawer"
              className="drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', duration: 0.32, bounce: 0 }}
            >
              <div>
                <div className="drawer-header">
                  <a href="/" className="logo-btn" onClick={handleLogoClick}>
                    <img
                      src="/assets/oorty_icon.webp"
                      alt="Oorty logo"
                      className="logo-img"
                      width={32}
                      height={32}
                    />
                    <span className="logo-title">Oorty</span>
                  </a>
                  <button
                    ref={closeBtnRef}
                    type="button"
                    className="btn-icon"
                    onClick={() => {
                      setDrawerOpen(false);
                      hamburgerRef.current?.focus();
                    }}
                    aria-label="Close navigation menu"
                  >
                    <X size={19} aria-hidden="true" />
                  </button>
                </div>

                <nav className="drawer-links" aria-label="Mobile navigation links">
                  {NAV_ITEMS.map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      className="drawer-link"
                      onClick={(e) => handleNavClick(e, item.href)}
                    >
                      <span>{item.label}</span>
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  ))}
                  <a
                    href={LINKS.sednium}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="drawer-link"
                    onClick={() => setDrawerOpen(false)}
                  >
                    <span>Sednium Technologies</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                </nav>
              </div>

              <div className="drawer-footer">
                <a
                  href={LINKS.releasesLatest}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-block"
                  onClick={() => setDrawerOpen(false)}
                >
                  <span>Download Latest Release</span>
                  <Download size={16} aria-hidden="true" />
                </a>
                <a
                  href={LINKS.githubRepo}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline btn-block"
                  onClick={() => setDrawerOpen(false)}
                >
                  <span>Source on GitHub</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
                <p className="drawer-note">Free &amp; open source. Desktop and Android v3.5.0.</p>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
