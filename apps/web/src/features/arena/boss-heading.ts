import { challengesCopy } from "../../copy/challenges.js";

export function bossHeading(noun: string | undefined) {
  if (noun === undefined || noun.trim() === "" || /^boss$/i.test(noun))
    return challengesCopy.challenges;
  const word = noun.trim();
  const title = word.charAt(0).toUpperCase() + word.slice(1);
  return /(s|x|z|ch|sh)$/i.test(title) ? `${title}es` : `${title}s`;
}
