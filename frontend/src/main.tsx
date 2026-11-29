import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {initExtensionSync} from '@/src/services/extensionSync';
import './index.css';

initExtensionSync();

createRoot(document.getElementById('root')!).render(<App />);
