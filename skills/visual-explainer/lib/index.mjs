// The `lib` object passed to every scene's build({ scenario, lib }).
// Domain-neutral only; domain packs (e.g. examples/net) are imported directly by the scenes that need them.
import * as bytes from './bytes.mjs';
import { Tracer, MARKS } from './algo/tracer.mjs';
import { pictures } from './pictures/index.mjs';

export const lib = Object.freeze({
  pictures,
  bytes,
  algo: Object.freeze({ Tracer, MARKS }),
});
export default lib;
