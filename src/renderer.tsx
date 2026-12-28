import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorScreen } from './ErrorScreen';
import { PreviewOverlayProvider } from './components/ui/preview-overlay';
import { TooltipProvider } from './components/ui/tooltip';
import { installTauriBridge } from './tauri-bridge';
import '@fontsource-variable/geist';
import '@fontsource-variable/plus-jakarta-sans';
import './design/tailwind.css';
import './index.css';

installTauriBridge();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorScreen>
      <PreviewOverlayProvider>
        <TooltipProvider delayDuration={250}>
          <App />
        </TooltipProvider>
      </PreviewOverlayProvider>
    </ErrorScreen>
  </StrictMode>,
);
