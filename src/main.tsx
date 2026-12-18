import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { i18n } from './i18n.js';
import './index.css';
import { parseStudioUrl } from './lib/url-state.js';

void i18n.changeLanguage(parseStudioUrl(window.location.search).locale);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
