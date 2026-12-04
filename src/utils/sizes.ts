// Sizes in shop order: XS S M L XL XXL 3XL..., then numbers low to high,
// then anything else A-Z. Used by the counter's size filter and price tags.
const LETTER_SIZES = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];

function sizeRank(size: string): [number, number, string] {
  const up = size.toUpperCase().trim();
  const letter = LETTER_SIZES.indexOf(up);
  if (letter >= 0) return [0, letter, up];
  const n = parseFloat(up);
  if (Number.isFinite(n)) return [1, n, up];
  return [2, 0, up];
}

export function compareSizes(a: string, b: string): number {
  const [ga, na, sa] = sizeRank(a);
  const [gb, nb, sb] = sizeRank(b);
  return ga - gb || na - nb || sa.localeCompare(sb);
}
