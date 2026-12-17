import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import './index.css';

// npm run build:web → chỉ website công khai (web.jsx); còn lại → phần mềm nội bộ đầy đủ (App.jsx)
const load = import.meta.env.VITE_PUBLIC_ONLY === '1' ? import('./web.jsx') : import('./App.jsx');
load.then(({ default: Root }) => createRoot(document.getElementById('root')).render(<StrictMode><Root /></StrictMode>));
