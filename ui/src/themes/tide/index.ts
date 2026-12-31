import { defineTheme } from '../contract';

export default defineTheme({
  id: 'tide',
  name: 'Tide',
  about: 'One line of water, with a wave for every running app.',
  order: 1,
  load: () => import('./theme'),
});
