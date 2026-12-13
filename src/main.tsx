import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import { preloadRealTextures } from './engine/realTex';

// photo textures are decoded before any 3D view starts (see preloadRealTextures)
void preloadRealTextures().then(() => createRoot(document.getElementById('root')!).render(<App />));
