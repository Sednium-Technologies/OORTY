import { ArrowUpRight } from 'lucide-react';
import { CHANGELOG_ENTRIES, LINKS } from '../data/siteData';

export function Changelog() {
  return (
    <section className="section section-surface" id="changelog">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[05 // CHANGELOG]</span>
          <h2 className="section-title">What&apos;s new in Oorty.</h2>
          <p className="section-desc">
            Latest releases across the desktop and Android apps.
          </p>
        </div>

        <div className="timeline">
          {CHANGELOG_ENTRIES.map((entry) => (
            <article key={`${entry.version}-${entry.target}`} className="timeline-item">
              <div className="timeline-meta">
                <span className={entry.isLatest ? 'badge-sub tabular' : 'badge-mono tabular'}>
                  {entry.version}
                </span>
                <strong style={{ fontSize: '0.96rem' }}>{entry.target}</strong>
                <span className="badge-mono">{entry.platformChip}</span>
              </div>

              <div className="timeline-card">
                <div className="timeline-card-head">
                  <h3>{entry.title}</h3>
                  <a
                    href={entry.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link"
                    style={{ minHeight: 'auto' }}
                  >
                    <span>{entry.linkLabel}</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                </div>

                <ul className="changelog-list">
                  {entry.items.map((item) => (
                    <li key={item.text}>
                      <span className={item.kind === 'Added' ? 'chip-added' : 'chip-changed'}>
                        {item.kind}
                      </span>
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>

        <div style={{ marginTop: 28, textAlign: 'center' }}>
          <a
            href={LINKS.releasesAll}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link"
          >
            <span>Browse all releases on GitHub</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
