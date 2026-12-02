// notches.ts — Exchequer-scale notch decomposition

export interface NotchSequence {
  palms:       number;  // × 1000
  thumbs:      number;  // × 100
  fingers:     number;  // × 20  (little finger)
  barleycorns: number;  // × 1
}

/**
 * Greedy decomposition of an amount (1–9999) into the four Exchequer denominations.
 * 1000 → palm's width, 100 → thumb, 20 → little finger, 1 → barleycorn.
 */
export function calcNotches(amount: number): NotchSequence {
  let remainder = amount;
  const palms       = Math.floor(remainder / 1000); remainder -= palms       * 1000;
  const thumbs      = Math.floor(remainder / 100);  remainder -= thumbs      * 100;
  const fingers     = Math.floor(remainder / 20);   remainder -= fingers     * 20;
  const barleycorns = remainder;
  return { palms, thumbs, fingers, barleycorns };
}

/**
 * Sum the notch sequence back to the original amount.
 */
export function sumNotches(seq: NotchSequence): number {
  return seq.palms * 1000 + seq.thumbs * 100 + seq.fingers * 20 + seq.barleycorns;
}
