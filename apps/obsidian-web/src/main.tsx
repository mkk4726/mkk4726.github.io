import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initPwaUpdater } from './lib/pwaUpdate';
import './index.css';
import App from './App';

initPwaUpdater();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
