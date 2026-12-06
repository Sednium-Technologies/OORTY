import { ArrowLeft, ArrowRight } from 'lucide-react';
import { LINKS, type RoutePath } from '../data/siteData';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  onNavigate: (route: RoutePath) => void;
}

export function LegalPage({ mode, onNavigate }: LegalPageProps) {
  function go(event: React.MouseEvent<HTMLAnchorElement>, route: RoutePath) {
    event.preventDefault();
    onNavigate(route);
  }

  return (
    <section className="legal-page">
      <div className="container">
        <div className="legal-container">
          <header className="legal-header">
            <span className="badge-sub">Legal</span>
            <h1>{mode === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}</h1>
            <p className="legal-meta">Effective date: December 5, 2026</p>
            {mode === 'privacy' ? (
              <p className="legal-intro">
                Oorty is local-first. The core workflow does not require an account, and the desktop and Android apps do not send your conversations to a Sednium server. This page explains what is stored, what leaves your device, and how to control it.
              </p>
            ) : (
              <p className="legal-intro">
                These terms govern your use of Oorty, including the desktop application, the Android application, the command-line tools, and this website. By installing or using Oorty, you agree to these terms.
              </p>
            )}
          </header>

          {mode === 'privacy' ? (
            <article className="legal-article">
              <h2>1. Summary</h2>
              <ul>
                <li>No Sednium account is required for the core app.</li>
                <li>Conversations, AIF 4.5 memory, settings, and model files stay on your device.</li>
                <li>We do not operate a Sednium server for your conversations.</li>
                <li>Cloud model requests go directly to the provider you choose.</li>
                <li>You can open, export, or delete your local files at any time.</li>
              </ul>

              <h2>2. What the app stores on your device</h2>
              <p>Depending on how you use Oorty, the app may store:</p>
              <ul>
                <li>Conversation history and message content in local app storage.</li>
                <li>
                  Markdown copies of conversations in a folder under{' '}
                  <code>Documents/Oorty/chats/</code>, including metadata such as model name, timestamps, and tags.
                </li>
                <li>
                  AIF 4.5 encrypted local memory files stored on your own device.
                </li>
                <li>App settings, model presets, and workspace preferences.</li>
                <li>Model files and cached model metadata that you choose to download.</li>
                <li>
                  API keys and authentication tokens. On Android these are kept with Android Keystore encryption; on desktop they use the operating system credential storage where available.
                </li>
              </ul>

              <h2>3. What leaves your device</h2>
              <p>Oorty does not send your conversations to Sednium. Data leaves your device only when you choose an action that requires it:</p>
              <ul>
                <li>
                  <strong>Cloud models.</strong> When you send a prompt to a cloud provider, the request goes directly from your device to that provider. The provider terms and privacy policy apply.
                </li>
                <li>
                  <strong>Model downloads.</strong> When you download a model, your device contacts the model host, such as Hugging Face or another repository.
                </li>
                <li>
                  <strong>Device sync.</strong> When you pair desktop and Android, data moves directly between your devices over your local Wi-Fi network without passing through a Sednium server.
                </li>
                <li>
                  <strong>Support.</strong> If you email us, we receive the contents of your email and any attachments you choose to send.
                </li>
              </ul>

              <h2>4. This website</h2>
              <p>
                This is a static website. It does not use advertising trackers or third-party analytics scripts. The hosting provider may process standard server logs, such as IP address, user agent, requested URL, and timestamp, for security, reliability, and abuse prevention. Fonts load from Google Fonts; Google may receive standard request information when your browser fetches them.
              </p>

              <h2>5. Third-party services</h2>
              <p>
                Oorty can interact with third-party services, including GitHub Releases, Hugging Face, model providers, and operating-system services. We do not control those services. Review their privacy policies before using them. Model files and generated output remain subject to each publisher licence and terms.
              </p>

              <h2>6. Retention and control</h2>
              <p>
                Local data remains until you delete it. You can delete individual conversations, remove the Markdown vault, clear AIF 4.5 stores, or uninstall the app. Deleting local files does not delete data already sent to a third-party provider; contact that provider to request deletion.
              </p>

              <h2>7. Security</h2>
              <p>
                We use platform-provided storage for credentials and direct, authenticated connections for device sync. No system is perfectly secure. Protect your device with a screen lock, keep your operating system updated, and use unique API keys where possible.
              </p>

              <h2>8. Children</h2>
              <p>
                Oorty is a developer and productivity tool. It is not directed to children under 13, and we do not knowingly collect personal information from children.
              </p>

              <h2>9. Changes</h2>
              <p>
                We may update this policy as the app changes. The effective date at the top of this page updates when changes are published.
              </p>

              <h2>10. Contact</h2>
              <p>
                Privacy questions:{' '}
                <a href={LINKS.supportEmail} className="inline-link">
                  support@sednium.com
                </a>
                . For security reports, include "Security" in the subject line.
              </p>
            </article>
          ) : (
            <article className="legal-article">
              <h2>1. Who we are</h2>
              <p>
                Oorty is designed and developed by Ayush Pal and published by Sednium Technologies. In these terms, "we", "us", and "our" refer to Sednium Technologies. "You" means the person using Oorty.
              </p>

              <h2>2. The software</h2>
              <p>
                Oorty is an open-source application. The desktop project is licensed under the Apache License, Version 2.0. The licence for the source code governs your rights to use, modify, and distribute that code. If these terms conflict with the applicable open-source licence, the licence controls for the software itself.
              </p>
              <p>
                Third-party components, model files, and provider services keep their own licences and terms. You are responsible for reviewing and following them.
              </p>

              <h2>3. Local-first operation</h2>
              <p>
                Oorty runs on your own devices. Conversations, AIF 4.5 memory, settings, and model files are stored locally unless you choose to sync them to another device or send them to a third-party provider. We do not operate a central account system for the core workflow and do not require you to upload your data to us.
              </p>

              <h2>4. Your responsibilities</h2>
              <ul>
                <li>Use Oorty in compliance with applicable laws and the rights of others.</li>
                <li>Keep your API keys, devices, and local files secure.</li>
                <li>Review model licences and provider terms before downloading or using a model or service.</li>
                <li>Do not use Oorty to distribute malware, infringe intellectual property, or violate privacy or safety laws.</li>
                <li>Do not represent modified builds as official Sednium releases.</li>
              </ul>

              <h2>5. Third-party models and providers</h2>
              <p>
                Oorty can connect to third-party model files, model hubs, and cloud providers. We do not control those services and are not responsible for their availability, output, accuracy, pricing, or data practices. When you use a cloud provider, your request goes directly to that provider and is governed by its terms and privacy policy.
              </p>

              <h2>6. No warranty</h2>
              <p>
                Oorty is provided "as is" and "as available", without warranties of any kind, whether express, implied, or statutory. To the maximum extent permitted by law, we disclaim implied warranties of merchantability, fitness for a particular purpose, title, and non-infringement. We do not warrant that Oorty will be error-free, uninterrupted, or suitable for a particular model or workload.
              </p>

              <h2>7. Limitation of liability</h2>
              <p>
                To the maximum extent permitted by law, Sednium Technologies and its contributors are not liable for any indirect, incidental, special, consequential, or punitive damages, or for any loss of data, profits, revenue, or business opportunity, arising from or related to your use of Oorty. Where liability cannot be excluded, our total liability will not exceed the amount you paid us for Oorty, which is zero for the open-source software.
              </p>

              <h2>8. Support and changes</h2>
              <p>
                Support is provided on a best-effort basis through{' '}
                <a href={LINKS.supportEmail} className="inline-link">
                  support@sednium.com
                </a>{' '}
                and the GitHub issue tracker. We may update these terms from time to time. The effective date at the top of this page updates when changes are made. Continued use of Oorty after an update means you accept the revised terms.
              </p>

              <h2>9. Governing law</h2>
              <p>
                These terms are governed by the laws applicable to Sednium Technologies, without regard to conflict-of-law rules. Nothing in these terms limits rights that cannot be limited under applicable consumer law.
              </p>

              <h2>10. Contact</h2>
              <p>
                Questions about these terms:{' '}
                <a href={LINKS.supportEmail} className="inline-link">
                  support@sednium.com
                </a>
                .
              </p>
            </article>
          )}

          <div className="legal-actions">
            <a href="/" className="btn btn-outline" onClick={(e) => go(e, '/')}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Oorty</span>
            </a>

            {mode === 'privacy' ? (
              <a href="/terms" className="text-link" onClick={(e) => go(e, '/terms')}>
                <span>Read the Terms of Service</span>
                <ArrowRight size={15} aria-hidden="true" />
              </a>
            ) : (
              <a href="/privacy" className="text-link" onClick={(e) => go(e, '/privacy')}>
                <span>Read the Privacy Policy</span>
                <ArrowRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
