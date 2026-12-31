import { defineTheme } from '../contract';

export default defineTheme({
  id: 'facet',
  name: 'Facet',
  about: 'One long stone, cut into leaning pieces with a ridge on top.',
  order: 3,
  load: () => import('./theme'),
});
