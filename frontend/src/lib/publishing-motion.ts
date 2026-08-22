/**
 * Shared motion tokens for the Publishing Experience.
 * Inspired by Linear / Vercel / Arc — short, soft, never bouncy.
 */

/** Primary easing — soft deceleration, no overshoot. */
export const easeOut = [0.23, 1, 0.32, 1] as const;

/** Slightly sharper for presses / feedback. */
export const easeOutSoft = [0.25, 0.1, 0.25, 1] as const;

export const duration = {
  /** Instant feedback (press, icon swap). */
  fast: 0.2,
  /** Default microinteraction. */
  base: 0.25,
  /** Slightly longer for layout (expand, page crossfade). */
  slow: 0.3,
} as const;

export const transition = {
  fast: { duration: duration.fast, ease: easeOut },
  base: { duration: duration.base, ease: easeOut },
  slow: { duration: duration.slow, ease: easeOut },
} as const;

/** Hover lift — 1px, not a Material elevation jump. */
export const hoverLift = {
  y: -1,
  transition: transition.fast,
};

/** Press settle. */
export const tapPress = {
  y: 0,
  scale: 0.985,
  transition: { duration: 0.15, ease: easeOutSoft },
};

/** Enter from below by a few pixels. */
export const fadeUp = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
};
