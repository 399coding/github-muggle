import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import { Hub } from './Hub';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Hub />
  </React.StrictMode>
);
