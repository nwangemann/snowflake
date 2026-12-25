import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { installDebug } from './debug.ts';
import { hasWebGL, showBroken, whenStyled } from './fault.ts';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

window.snowFault?.started();

whenStyled(() => {
  installDebug();
  if (hasWebGL())
    createRoot(root, { onUncaughtError: showBroken }).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  else window.snowFault?.show('webgl', false);
});
