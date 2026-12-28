import { createRoot } from 'react-dom/client';
import './styles/global.css';
import { App } from './App';
import { registerServiceWorker } from './pwa/register';

const container = document.getElementById('root');
if (!container) throw new Error('VANGLE root element is missing');
createRoot(container).render(<App />);
registerServiceWorker();
