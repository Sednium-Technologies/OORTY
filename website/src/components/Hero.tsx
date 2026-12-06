import { motion } from 'motion/react';
import { ArrowUpRight, Download } from 'lucide-react';
import { LINKS } from '../data/siteData';

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

function staggerProps(step: number) {
  return {
    initial: { opacity: 0, y: 12, filter: 'blur(4px)' },
    animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
    transition: {
      duration: 0.3,
      delay: step * 0.1,
      ease: EASE_OUT,
    },
  };
}

export function Hero() {
  return (
    <section className="hero" id="top">
      <div className="container hero-centered">
        <motion.h1 className="hero-title" {...staggerProps(0)}>
          Local AI workspaces for the hardware{' '}
          <span style={{ whiteSpace: 'nowrap' }}>
            <span className="word-highlight">you own</span>.
          </span>
        </motion.h1>

        <motion.p className="hero-subtitle" {...staggerProps(1)}>
          A free, open-source AI app for Windows, macOS, Linux, and Android. Run models offline on your own device, store memory with AIF 4.5, and sync over local Wi-Fi.
        </motion.p>

        <motion.div className="hero-actions" {...staggerProps(2)}>
          <motion.a
            href={LINKS.releasesLatest}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-lg"
            whileTap={{ scale: 0.96 }}
          >
            <span>Download Latest</span>
            <Download size={17} aria-hidden="true" />
          </motion.a>

          <motion.a
            href={LINKS.githubRepo}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline btn-lg"
            whileTap={{ scale: 0.96 }}
          >
            <span>Source on GitHub</span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </motion.a>
        </motion.div>

        <motion.div className="hero-metrics" {...staggerProps(3)}>
          <div className="metric-card">
            <div className="metric-value tabular">v3.5.0</div>
            <div className="metric-label">Desktop App</div>
          </div>
          <div className="metric-card">
            <div className="metric-value tabular">v3.5.0</div>
            <div className="metric-label">Android App</div>
          </div>
          <div className="metric-card">
            <div className="metric-value tabular">100%</div>
            <div className="metric-label">Offline Ready</div>
          </div>
          <div className="metric-card">
            <div className="metric-value tabular">0</div>
            <div className="metric-label">Accounts Needed</div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
