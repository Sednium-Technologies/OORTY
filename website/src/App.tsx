import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Changelog } from './components/Changelog';
import { Faq } from './components/Faq';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { LegalPage } from './components/LegalPage';
import { MemorySection } from './components/MemorySection';
import { Models } from './components/Models';
import { Navbar } from './components/Navbar';
import { Platforms } from './components/Platforms';
import { SyncAndUpdates } from './components/SyncAndUpdates';
import type { RoutePath } from './data/siteData';

function parseRoute(pathname: string): RoutePath {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/privacy' || clean === '/privacy.html') return '/privacy';
  if (clean === '/terms' || clean === '/terms.html') return '/terms';
  return '/';
}

export function App() {
  const [route, setRoute] = useState<RoutePath>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    function onPopState() {
      setRoute(parseRoute(window.location.pathname));
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route === '/' && window.location.hash) {
      const targetId = window.location.hash.slice(1);
      window.requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
  }, [route]);

  useEffect(() => {
    if (route === '/privacy') {
      document.title = 'Privacy Policy | Oorty v3.5.0';
    } else if (route === '/terms') {
      document.title = 'Terms of Service | Oorty v3.5.0';
    } else {
      document.title = 'Oorty v3.5.0: Free Offline AI App | Desktop & Android';
    }
  }, [route]);

  const handleNavigate = useCallback((targetRoute: RoutePath, hash?: `#${string}`) => {
    const nextUrl = hash ? `${targetRoute}${hash}` : targetRoute;
    const currentFull = `${window.location.pathname}${window.location.hash}`;
    if (currentFull !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute(targetRoute);

    if (hash) {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const el = document.getElementById(hash.slice(1));
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Navbar currentRoute={route} onNavigate={handleNavigate} />

      <main id="main-content">
        {route === '/' ? (
          <>
            <Hero />
            <Platforms />
            <Models />
            <MemorySection />
            <SyncAndUpdates />
            <Changelog />
            <Faq />
          </>
        ) : (
          <LegalPage
            mode={route === '/privacy' ? 'privacy' : 'terms'}
            onNavigate={handleNavigate}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} />
    </MotionConfig>
  );
}

export default App;
