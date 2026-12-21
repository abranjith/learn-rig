# Motion

Define keyframes only in packages/ui CSS, each with a unique name: a repeated name silently replaces the first everywhere, and packages/ui/test/keyframes.test.ts fails on a repeat or on any infinite animation. Use duration-fast for feedback, duration-base for state changes and duration-slow for larger entrances. Pair with ease-standard for routine transitions or ease-emphasized for a focal change. See packages/ui/src/themes/motion.css.

For every animation provide a static final state under both :root[data-calm="true"] and @media (prefers-reduced-motion: reduce). Set animation-name to none, stop loops and skip view transitions. Keep progress understandable without motion. Only the rank character may loop. Outside Journey allow at most one visible loop.
