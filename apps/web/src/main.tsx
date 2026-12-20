import './legacy';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installFonts } from './fonts';
import { applySun } from './sun';
import './styles.css';

installFonts();
applySun();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
