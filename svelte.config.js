/** The parts of the interface a theme may restyle. */
const themed = /[\\/]ui[\\/]src[\\/](?:islands|lib)[\\/]/;

/** @type {import('@sveltejs/vite-plugin-svelte').SvelteConfig} */
export default {
  compilerOptions: { runes: true },
  // The styles of the islands go into a layer of their own. A theme's stylesheet stands outside of every layer, so
  // whatever it says wins, however specific the island was.
  preprocess: {
    style: ({ content, filename }) => (themed.test(filename ?? '') ? { code: `@layer widgets{${content}}` } : undefined),
  },
};
