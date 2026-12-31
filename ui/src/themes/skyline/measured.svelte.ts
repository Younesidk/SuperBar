/**
 * What only the page knows and the outline needs too: how wide the time is, in the row and on the card, and how many
 * devices stand side by side. The surfaces measure it.
 */
export const measured = $state({ row: 98, card: 150, silos: 4 });

/** Whether the city stands. The first houses are there together with their island, and later ones are built. */
export const city = { stands: false };
