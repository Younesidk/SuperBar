// The logo ideas. Every mark is drawn on 256 x 256 from flat shapes: [role, path]. A role is a colour of the dock.
const poly = (...p) => 'M' + p.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';
const box = (x, y, w, h, cut = 0) => poly([x, y], [x + w - cut, y], ...(cut ? [[x + w, y + cut]] : []), [x + w, y + h], [x, y + h]);
const plate = ['surface', box(12, 12, 232, 232, 56)];

/** The start mark of the dock (24 x 24 in `icons.ts`), placed on the card. */
const START = 'M8.7 3h9.9a2.4 2.4 0 0 1 0 4.8H8.9a.9.9 0 0 0 0 1.8h6.4a5.7 5.7 0 0 1 0 11.4H5.4a2.4 2.4 0 0 1 0-4.8h9.7a.9.9 0 0 0 0-1.8H8.7A5.7 5.7 0 0 1 8.7 3z';

export const marks = [
  { id: 'fold', name: 'Fold', idea: 'One strip of paper, folded twice into an S.', plate: true, shapes: [
    ['mid', poly([50, 96], [120, 96], [206, 164], [136, 164])],
    ['accent', box(50, 48, 156, 54, 38)],
    ['accent', poly([50, 158], [206, 158], [206, 212], [88, 212], [50, 174])],
  ], mono: [
    ['mid', poly([24, 84], [122, 84], [232, 172], [134, 172])],
    ['accent', box(24, 20, 208, 72, 50)],
    ['accent', poly([24, 164], [232, 164], [232, 236], [74, 236], [24, 186])],
  ] },
  { id: 'swell', name: 'Swell', idea: 'A calm line that rises where something happens.', plate: true, shapes: [
    ['accent', 'M12 176C76 176 84 56 128 56S180 176 244 176V206C176 206 164 100 128 100S80 206 12 206Z'],
    ['mid', 'M12 206C80 206 92 100 128 100S176 206 244 206V228C172 228 158 140 128 140S84 228 12 228Z'],
    ['seat', 'M12 228C84 228 98 140 128 140S172 228 244 228V244H12Z'],
  ], mono: [
    ['accent', 'M20 172C84 172 88 48 128 48S172 172 236 172V202C160 202 156 92 128 92S96 202 20 202Z'],
    ['accent', 'M52 216C98 206 104 128 128 128S158 206 204 216Z'],
  ] },
  { id: 'card', name: 'Card', idea: 'The start mark you know, on two sheets of card.', shapes: [
    ['accent', poly([12, 12], [184, 12], [244, 72], [244, 112], [172, 44], [12, 44])],
    ['surface', box(12, 40, 232, 204, 68)],
    ['ink', START, 'translate(36 50) scale(7.6)'],
  ], mono: [['accent', START, 'translate(8 8) scale(10)']] },
  // Chosen. Its outer corners were trimmed afterwards, so that nobody reads a 5.
  { id: 'hooks', name: 'Hooks', idea: 'Two islands with a cut corner lock into an S.', plate: true, shapes: [
    ['accent', 'M5.5 2H16.5L21 6.5H7.5V9.75H14.75L10.25 14.25H5.5L3 11.75V4.5Z', 'translate(24 24) scale(8.667)'],
    ['ink', 'M18.5 22H7.5L3 17.5H16.5V14.25H11.75L16.25 9.75H18.5L21 12.25V19.5Z', 'translate(24 24) scale(8.667)'],
  ] },
  { id: 'tops', name: 'Three shapes', idea: 'One dock, many characters: an arch, a card, a stone.', shapes: [
    ['mid', 'M12 232V134a36 36 0 0 1 72 0V232Z'],
    ['accent', box(92, 24, 72, 208, 40)],
    ['mid', poly([172, 232], [172, 136], [244, 92], [244, 232])],
  ] },
];
export { plate };
