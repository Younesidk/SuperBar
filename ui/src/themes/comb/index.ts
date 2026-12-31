import { defineTheme } from '../contract';

export default defineTheme({
  id: 'comb',
  name: 'Comb',
  about: 'Six-sided tiles in two rows that fit together like honeycomb.',
  order: 5,
  load: () => import('./theme'),
});
