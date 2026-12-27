import React from 'react';
import { createRoot } from 'react-dom/client';
import contentCss from '../styles/content.css?inline';
import { MuggleOverlay } from './MuggleOverlay';

const HOST_ID = 'github-muggle-extension-host';

function mountMuggleExtension() {
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  document.documentElement.appendChild(host);

  const shadowRoot = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = contentCss;
  shadowRoot.appendChild(styleEl);

  const mountNode = document.createElement('div');
  mountNode.id = 'muggle-app-root';
  shadowRoot.appendChild(mountNode);

  const urlHasFlag = new URLSearchParams(window.location.search).get('muggle') === '1';

  const root = createRoot(mountNode);
  root.render(
    <React.StrictMode>
      <MuggleOverlay initialActive={urlHasFlag} />
    </React.StrictMode>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountMuggleExtension);
} else {
  mountMuggleExtension();
}
