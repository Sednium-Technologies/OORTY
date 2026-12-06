import { ArrowUpRight, Brain, FileText } from 'lucide-react';
import { motion } from 'motion/react';
import { LINKS } from '../data/siteData';

export function MemorySection() {
  return (
    <section className="section section-surface" id="memory">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[03 // MEMORY]</span>
          <h2 className="section-title">Your chats stay on your device.</h2>
          <p className="section-desc">
            Oorty keeps your conversations saved locally on your own hardware and supports{' '}
            <a href={LINKS.aif} target="_blank" rel="noopener noreferrer" className="inline-link">
              AIF 4.5
            </a>{' '}
            for private, long-term memory.
          </p>
        </div>

        <div className="cards-grid-2">
          <article className="surface-card">
            <div className="card-kicker">
              <span className="duo-tag-accent">Local Chats</span>
              <span>No Account Required</span>
            </div>
            <div className="card-icon" aria-hidden="true">
              <FileText size={18} />
            </div>
            <h3>Plain files you own</h3>
            <p>
              Every conversation is saved on your device as plain Markdown files under{' '}
              <code>Documents/Oorty/chats/</code>. You can open, search, back up, or move your history anytime without vendor lock-in.
            </p>
          </article>

          <article className="surface-card featured">
            <div className="card-kicker">
              <span className="duo-tag-accent">Long-Term Memory</span>
              <span>AIF 4.5</span>
            </div>
            <div className="card-icon" aria-hidden="true">
              <Brain size={18} />
            </div>
            <h3>Powered by AIF 4.5</h3>
            <p>
              Oorty connects with AIF 4.5 so your assistant can remember helpful facts, preferences, and project context across chats while keeping everything private on your device.
            </p>
            <div className="model-links">
              <motion.a
                href={LINKS.aif}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
                whileTap={{ scale: 0.96 }}
              >
                <span>Learn about AIF 4.5</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </motion.a>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
