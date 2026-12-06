import { ArrowUpRight } from 'lucide-react';
import { LOCAL_MODELS } from '../data/siteData';

export function Models() {
  return (
    <section className="section" id="models">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[02 // MODELS]</span>
          <h2 className="section-title">Offline models that fit your device.</h2>
          <p className="section-desc">
            Run compact text and image models directly on your computer or phone. You can also connect Ollama, LM Studio, or your own cloud API keys anytime.
          </p>
        </div>

        <div className="model-grid">
          {LOCAL_MODELS.map((model) => (
            <article
              key={model.name}
              className={`surface-card${model.featured ? ' featured' : ''}`}
            >
              <div className="card-kicker">
                <span className="duo-tag-accent">{model.badge}</span>
                <span className="tabular">{model.footprint}</span>
              </div>
              <h3>{model.name}</h3>
              <p>{model.summary}</p>
              <div className="target-pills">
                <span className="target-pill">{model.formats}</span>
              </div>
              {model.links && (
                <div className="model-links">
                  {model.links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="model-link-btn"
                    >
                      <span>{link.label}</span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
