import './lib/promise-with-resolvers';
import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { onNeedReload } from './lib/update';
import { isNative } from './lib/native';
import App from './App';
import './styles.css';

// Service worker: precaches the app + OCR engine + language data so it works offline.
// New versions activate in the background; the reload waits for scans, editors and writes to finish (src/lib/update.ts).
// In the iOS app (Capacitor) the files ship inside the app, so no service worker is needed (and WKWebView does not
// support one on the app:// scheme).
if (!isNative()) registerSW({ immediate: true, onNeedReload });

// App Store screenshot builds only (VITE_SHOTS=1 in the CI screenshot workflow); removed from every other build.
if (import.meta.env.VITE_SHOTS === '1') {
  try { localStorage.setItem('actioncard.intro.v1', '1'); } catch { /* */ }
  import('./lib/shots').then((m) => m.runShot()).catch((e) => console.error(e));
}

class ErrorBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="content" role="alert">
      <h1>LetterScan</h1>
      <p>Something went wrong. Reload LetterScan to try again.</p>
      <button className="btn primary" onClick={() => location.reload()}>Reload</button>
    </main>;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
);
