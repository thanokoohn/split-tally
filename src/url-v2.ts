/**
 * URL fragment encoding/decoding for v2 offers and acceptances
 */

import type { TallyOffer, TallyAcceptance, TallyHalf } from './record-v2';
import { encodeOffer, decodeOffer, encodeAcceptance, decodeAcceptance, encodeHalf, decodeHalf } from './encoding';

export type FragmentType = 'offer' | 'acceptance' | 'half';

export interface ParsedFragment {
  type: FragmentType;
  data: TallyOffer | TallyAcceptance | TallyHalf;
}

/**
 * Encode offer as URL fragment
 */
export async function encodeOfferURL(offer: TallyOffer): Promise<string> {
  const encoded = await encodeOffer(offer);
  return `#o=${encoded}`;
}

/**
 * Encode acceptance as URL fragment
 */
export async function encodeAcceptanceURL(acceptance: TallyAcceptance): Promise<string> {
  const encoded = await encodeAcceptance(acceptance);
  return `#a=${encoded}`;
}

/**
 * Encode half as URL fragment (for v1 compatibility or single-party use)
 */
export async function encodeHalfURL(half: TallyHalf): Promise<string> {
  const encoded = await encodeHalf(half);
  return `#h=${encoded}`;
}

/**
 * Parse URL fragment and determine type
 */
export async function parseFragment(fragment: string): Promise<ParsedFragment | null> {
  // Remove leading # if present
  const frag = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  
  // Check for type prefix
  if (frag.startsWith('o=')) {
    // Offer
    const encoded = frag.slice(2);
    const offer = await decodeOffer(encoded);
    return { type: 'offer', data: offer };
  } else if (frag.startsWith('a=')) {
    // Acceptance
    const encoded = frag.slice(2);
    const acceptance = await decodeAcceptance(encoded);
    return { type: 'acceptance', data: acceptance };
  } else if (frag.startsWith('h=')) {
    // Half (v1 or single-party)
    const encoded = frag.slice(2);
    const half = await decodeHalf(encoded);
    return { type: 'half', data: half };
  }
  
  return null;
}

/**
 * Get current URL fragment
 */
export function getCurrentFragment(): string {
  return window.location.hash;
}

/**
 * Set URL fragment without reloading page
 */
export function setFragment(fragment: string): void {
  if (!fragment.startsWith('#')) {
    fragment = '#' + fragment;
  }
  window.location.hash = fragment;
}

/**
 * Clear URL fragment
 */
export function clearFragment(): void {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}
