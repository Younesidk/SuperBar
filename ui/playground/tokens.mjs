/**
 * Writes the values that come from code into tokens.css: the fallback palette and the springs.
 * Run it after changing palette.ts or spring.ts: `node ui/playground/tokens.mjs`.
 * tokens.test.ts fails when it was forgotten.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { FALLBACK_SEED, palette } from '../src/lib/design/palette.ts';
import { springs, toLinear } from '../src/lib/design/spring.ts';

const file = new URL('../src/lib/design/tokens.css', import.meta.url);

const colours = (mode) => Object.entries(palette(FALLBACK_SEED, mode)).map(([name, value]) => `${name}: ${value};`);
const easings = Object.entries(springs).map(([name, spec]) => {
  const { duration, easing } = toLinear(spec);
  return `--spring-${name}: ${duration}ms ${easing};`;
});
const still = Object.keys(springs).map((name) => `--spring-${name}: 0ms linear;`);

let css = readFileSync(file, 'utf8');
for (const [block, lines] of Object.entries({
  dark: colours('dark'), light: colours('light'), springs: easings, still,
})) {
  css = css.replace(
    new RegExp(`( *)/\\* generated:${block} \\*/[\\s\\S]*?/\\* end:${block} \\*/`),
    (_, pad) => [`/* generated:${block} */`, ...lines, `/* end:${block} */`].map((l) => pad + l).join('\n'),
  );
}
writeFileSync(file, css);
