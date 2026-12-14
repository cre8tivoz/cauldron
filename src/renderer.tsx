import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorScreen } from './ErrorScreen';
import { PreviewOverlayProvider } from './components/ui/preview-overlay';
import '@fontsource/source-sans-3/400.css';
import '@fontsource/source-sans-3/600.css';
import './design/tailwind.css';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorScreen>
      <PreviewOverlayProvider>
        <App />
      </PreviewOverlayProvider>
    </ErrorScreen>
  </StrictMode>,
);
