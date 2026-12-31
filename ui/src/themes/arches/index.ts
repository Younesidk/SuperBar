import { defineTheme } from '../contract';

export default defineTheme({
  id: 'arches',
  name: 'Arches',
  about: 'A stone aqueduct with an app in every arch.',
  order: 4,
  load: () => import('./theme'),
});
