import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent third-party browser extensions (e.g., VPN/adblock content scripts trying to
// overwrite read-only window.fetch) from interrupting the studio UI.
window.addEventListener('error', (event) => {
  if (
    typeof event.filename === 'string' &&
    (event.filename.startsWith('chrome-extension://') ||
      event.filename.startsWith('moz-extension://'))
  ) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
