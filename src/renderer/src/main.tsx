import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Before the screens, so that a rule in the file of a group of screens wins over a shared one.
import './app.css';
import { App } from './App';
import { Boundary } from './Boundary';

const root = document.getElementById('root');
if (!root) throw new Error('The page has no #root element.');

createRoot(root).render(
  <StrictMode>
    <Boundary title="GritShip" whole>
      <App />
    </Boundary>
  </StrictMode>,
);
