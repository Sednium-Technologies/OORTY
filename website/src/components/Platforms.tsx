import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Download, Monitor, Smartphone } from 'lucide-react';
import { PLATFORMS, type PlatformSpec } from '../data/siteData';

export function Platforms() {
  const [activePlatform, setActivePlatform] = useState<PlatformSpec['id']>('desktop');
  const current = PLATFORMS.find((item) => item.id === activePlatform) ?? PLATFORMS[0];

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return;
    }
    event.preventDefault();
    const nextIndex =
      event.key === 'ArrowRight'
        ? (index + 1) % PLATFORMS.length
        : (index - 1 + PLATFORMS.length) % PLATFORMS.length;
    setActivePlatform(PLATFORMS[nextIndex].id);
  }

  return (
    <section className="section section-surface" id="platforms">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[01 // PLATFORMS]</span>
          <h2 className="section-title">Built for your computer and your phone.</h2>
          <p className="section-desc">
            Install Oorty on Windows, macOS, or Linux, or use the Android app on your phone. Both keep your chats on your own devices and sync over Wi-Fi.
          </p>
        </div>

        <div className="platform-tabs-wrap">
          <div className="platform-tablist" role="tablist" aria-label="Oorty platforms">
            {PLATFORMS.map((platform, index) => {
              const isSelected = platform.id === activePlatform;
              return (
                <button
                  key={platform.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  className="platform-tab"
                  onClick={() => setActivePlatform(platform.id)}
                  onKeyDown={(e) => handleKeyDown(e, index)}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="platform-tab-pill"
                      className="platform-tab-pill"
                      transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                    />
                  )}
                  {platform.id === 'desktop' ? (
                    <Monitor size={16} aria-hidden="true" />
                  ) : (
                    <Smartphone size={16} aria-hidden="true" />
                  )}
                  <span className="platform-tab-copy">
                    <span>{platform.tabLabel}</span>
                    <span className="platform-tab-detail">{platform.tabDetail}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="platform-shell">
          <div className="platform-surface">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                role="tabpanel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="platform-grid"
              >
                <div>
                  <div className="platform-badges">
                    <span className="duo-tag">
                      <span className="duo-tag-accent tabular">{current.version}</span>
                      <span>{current.platformTag}</span>
                    </span>
                  </div>

                  <h3 className="platform-title">{current.title}</h3>
                  <p className="platform-summary">{current.summary}</p>

                  <ul className="feature-list">
                    {current.capabilities.map((cap) => (
                      <li key={cap.heading}>
                        <strong>{cap.heading}</strong> {cap.detail}
                      </li>
                    ))}
                  </ul>

                  <div className="platform-actions">
                    <motion.a
                      href={current.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                      whileTap={{ scale: 0.96 }}
                    >
                      <span>{current.downloadLabel}</span>
                      <Download size={16} aria-hidden="true" />
                    </motion.a>
                    <a
                      href={current.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link"
                    >
                      <span>{current.sourceLabel}</span>
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  </div>
                </div>

                <div className="capability-panel">
                  <h4>{current.targetsTitle}</h4>
                  <div className="target-pills">
                    {current.targets.map((target) => (
                      <span key={target} className="target-pill">
                        {target}
                      </span>
                    ))}
                  </div>

                  <h4>{current.highlightsTitle}</h4>
                  <ul className="feature-list">
                    {current.highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
