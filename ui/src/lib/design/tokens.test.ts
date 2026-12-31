import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FALLBACK_SEED, palette } from './palette';
import { springs, toLinear } from './spring';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const block = (name: string) => css.split(`generated:${name} */`)[1]!.split('/* end:')[0]!;

// If one of these fails, run `node ui/playground/tokens.mjs`.
describe('tokens.css agrees with the code', () => {
  it.each(['dark', 'light'] as const)('in its %s fallback palette', (mode) => {
    for (const [name, value] of Object.entries(palette(FALLBACK_SEED, mode)))
      expect(block(mode)).toContain(`${name}: ${value};`);
  });

  it('in its springs', () => {
    for (const [name, spec] of Object.entries(springs)) {
      const { duration, easing } = toLinear(spec);
      expect(block('springs')).toContain(`--spring-${name}: ${duration}ms ${easing};`);
    }
  });
});
