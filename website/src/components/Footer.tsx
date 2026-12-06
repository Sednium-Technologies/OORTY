import { ArrowUpRight } from 'lucide-react';
import { FOOTER_PROJECTS, LINKS, NAV_ITEMS, type RoutePath } from '../data/siteData';

interface FooterProps {
  onNavigate: (route: RoutePath, hash?: `#${string}`) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  function handleRouteClick(event: React.MouseEvent<HTMLAnchorElement>, route: RoutePath) {
    event.preventDefault();
    onNavigate(route);
  }

  function handleSectionClick(event: React.MouseEvent<HTMLAnchorElement>, href: `#${string}`) {
    event.preventDefault();
    onNavigate('/', href);
  }

  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-col">
            <div className="footer-brand-row">
              <a
                href="/"
                className="footer-brand-link"
                onClick={(e) => handleRouteClick(e, '/')}
                aria-label="Oorty home"
              >
                <img
                  src="/assets/oorty_icon.webp"
                  alt="Oorty icon"
                  className="footer-oorty-icon"
                  width={28}
                  height={28}
                  loading="eager"
                  decoding="async"
                />
                <span className="footer-brand-title">OORTY</span>
              </a>
              <span className="footer-brand-by" aria-hidden="true">by</span>
              <a
                href={LINKS.sednium}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-brand-link"
                title="Sednium Technologies"
              >
                <img
                  src="/assets/sednium.png"
                  alt="Sednium Technologies emblem"
                  className="sednium-emblem"
                  width={28}
                  height={28}
                  loading="eager"
                  decoding="async"
                />
                <span className="footer-brand-title">SEDNIUM</span>
              </a>
            </div>
            <p className="footer-mission">
              Free, open-source AI software from Sednium Technologies. Built to run on your own hardware with zero tracking and zero accounts.
            </p>
            <a
              href={LINKS.sednium}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              <span>sednium.com</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>

          <div className="footer-col">
            <h3>Projects</h3>
            {FOOTER_PROJECTS.map((project) => (
              <a
                key={project.label}
                href={project.url}
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link"
              >
                <span>{project.label}</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            ))}
          </div>

          <div className="footer-col">
            <h3>Oorty</h3>
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="footer-link"
                onClick={(e) => handleSectionClick(e, item.href)}
              >
                {item.label}
              </a>
            ))}
          </div>

          <div className="footer-col">
            <h3>Support &amp; Legal</h3>
            <a href={LINKS.supportEmail} className="footer-link">
              support@sednium.com
            </a>
            <a
              href={LINKS.donate}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              <span>Support / Donate</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            <a
              href="/terms"
              className="footer-link"
              onClick={(e) => handleRouteClick(e, '/terms')}
            >
              Terms of Service
            </a>
            <a
              href="/privacy"
              className="footer-link"
              onClick={(e) => handleRouteClick(e, '/privacy')}
            >
              Privacy Policy
            </a>
          </div>
        </div>

        <div className="footer-bottom-bar">
          <span>OORTY v3.5.0 · © 2026 SEDNIUM TECHNOLOGIES</span>
          <a
            href={LINKS.license}
            target="_blank"
            rel="noopener noreferrer"
            className="footer-link"
            style={{ fontSize: 'inherit' }}
          >
            APACHE 2.0 / MIT
          </a>
        </div>
      </div>
    </footer>
  );
}
