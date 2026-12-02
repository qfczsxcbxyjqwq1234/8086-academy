import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LearningApp } from './learning/LearningApp.tsx';
import './circuit/workbench.css';
import './ui/tokens.css';
import './ui/studio.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode><LearningApp /></StrictMode>,
);
