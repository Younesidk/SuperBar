import { defineTheme } from '../contract';

export default defineTheme({
  id: 'ledge',
  name: 'Ledge',
  about: 'Low rounded plinths anchored to the screen edge, the same height as the Windows taskbar.',
  order: 6,
  fixedSize: 'Always matches the height of the Windows taskbar.',
  load: () => import('./theme'),
});
