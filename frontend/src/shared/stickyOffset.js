/**
 * OpenShift Airgap Architect - the offset the NEXT sticky layer uses (shared by Upgrade and Mirroring, v2.4.0 U1-c).
 *
 * The layer's measured height, rounded DOWN (owner QA 2026-12-01). Rounding up (the old Math.ceil) left a sub-pixel
 * gap under a fractional layer (Upgrade's step row is 42.39px: the route strip stuck at 43px), and the scrolled
 * content showed through it as a white line across the sticky header. Rounding down makes each layer overlap the one
 * above by less than a pixel; the layers' z-order hides the overlap (Upgrade: step header 6 > steps 5 > route strip 4 >
 * stage bar 3; Mirroring: step header 6 > content tabs 5). Mirroring's step header had the same latent
 * defect (it wraps on narrow screens and at browser zoom).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
export const stickyOffset = (el) => `${Math.floor(el.getBoundingClientRect().height)}px`;
