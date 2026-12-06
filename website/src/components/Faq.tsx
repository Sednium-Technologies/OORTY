import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Search } from 'lucide-react';
import { FAQ_ITEMS } from '../data/siteData';

export function Faq() {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? FAQ_ITEMS.filter(
        (item) =>
          item.question.toLowerCase().includes(normalized) ||
          item.answer.toLowerCase().includes(normalized),
      )
    : FAQ_ITEMS;

  function toggleItem(id: string) {
    setOpenId((prev) => (prev === id ? null : id));
  }

  return (
    <section className="section" id="faq">
      <div className="container">
        <div className="section-header centered">
          <span className="badge-sub">[06 // FAQ]</span>
          <h2 className="section-title">Frequently asked questions.</h2>
          <p className="section-desc">
            Simple answers about supported devices, offline models, memory, Wi-Fi sync, and updates.
          </p>
        </div>

        <div className="faq-search-wrap">
          <label htmlFor="faq-search-input" className="sr-only">
            Filter FAQ questions
          </label>
          <Search size={17} className="faq-search-icon" aria-hidden="true" />
          <input
            id="faq-search-input"
            type="search"
            className="faq-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter FAQ (Windows, Android, MiniCPM 5, Nyx, AIF 4.5, Wi-Fi)..."
            autoComplete="off"
          />
        </div>

        <div className="faq-list">
          {filtered.map((item) => {
            const isOpen = openId === item.id;
            const panelId = `faq-panel-${item.id}`;
            return (
              <div key={item.id} className="faq-item">
                <button
                  type="button"
                  className="faq-trigger"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleItem(item.id)}
                >
                  <span>{item.question}</span>
                  <motion.span
                    animate={{ rotate: isOpen ? 180 : 0 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    style={{ display: 'inline-flex', flexShrink: 0 }}
                  >
                    <ChevronDown size={18} aria-hidden="true" />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={panelId}
                      className="faq-answer-wrap"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <div className="faq-answer">{item.answer}</div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        {filtered.length === 0 && <p className="faq-empty">No matching questions found.</p>}
      </div>
    </section>
  );
}
