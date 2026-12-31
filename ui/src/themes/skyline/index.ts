import { defineTheme } from '../contract';

export default defineTheme({
  id: 'skyline',
  name: 'Skyline',
  about: 'A city on the edge of the screen. The app in front is a tower.',
  order: 2,
  load: () => import('./theme'),
});
