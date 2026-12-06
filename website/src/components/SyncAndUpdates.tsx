import { ArrowUpRight, RefreshCw, Wifi } from 'lucide-react';
import { LINKS } from '../data/siteData';

export function SyncAndUpdates() {
  return (
    <section className="section" id="sync">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[04 // SYNC &amp; UPDATES]</span>
          <h2 className="section-title">Sync over Wi-Fi and stay up to date.</h2>
          <p className="section-desc">
            Move chats between your computer and phone over your local network, and install verified updates straight from GitHub Releases.
          </p>
        </div>

        <div className="cards-grid-2">
          <article className="surface-card">
            <div className="card-kicker">
              <span className="duo-tag-accent">Local Network</span>
              <span>No Cloud</span>
            </div>
            <div className="card-icon" aria-hidden="true">
              <Wifi size={18} />
            </div>
            <h3>Wi-Fi Sync</h3>
            <p>
              Scan a QR code to sync chats between your computer and phone over your own Wi-Fi. No cloud servers involved.
            </p>
          </article>

          <article className="surface-card featured">
            <div className="card-kicker">
              <span className="duo-tag-accent">Desktop &amp; Android</span>
              <span className="tabular">v3.5.0</span>
            </div>
            <div className="card-icon" aria-hidden="true">
              <RefreshCw size={18} />
            </div>
            <h3>Automatic Updates</h3>
            <p>
              Desktop and Android check GitHub Releases for updates and verify each file before installing.
            </p>
            <div className="model-links">
              <a
                href={LINKS.releasesLatest}
                target="_blank"
                rel="noopener noreferrer"
                className="model-link-btn"
              >
                <span>View GitHub Releases</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
