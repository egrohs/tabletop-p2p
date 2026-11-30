import { createRoot } from 'react-dom/client';
import { BombBustersGame } from './ui/BombBustersGame';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento root ausente');
createRoot(root).render(<BombBustersGame />);
