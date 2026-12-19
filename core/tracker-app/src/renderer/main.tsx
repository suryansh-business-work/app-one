import '@fontsource-variable/inter/wght.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

createRoot(document.getElementById('root')!).render(<App bridge={window.dashapp} nonce={document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')!.content} />);
