import { defineTheme } from '../contract';

export default defineTheme({
  id: 'islands',
  name: 'Islands',
  about: 'Sheets of card with one corner cut off and a coloured edge.',
  order: 0,
  load: () => import('./theme'),
});
