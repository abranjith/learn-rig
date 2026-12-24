type Name = string | number;
const lessons = (n: Name) => `${n} ${Number(n) === 1 ? "lesson" : "lessons"}`;

/** What lessons asked for: a site or a page the course may not read yet. */
export const requestCopy = {
  heading: "Site requests",
  hint: "Some lessons needed a site this course may not read yet.",
  asked: (n: Name, host: Name) => `${lessons(n)} asked for ${host}`,
  askedForPage: (topic: Name) => `${topic} asked for this page`,
  lesson: (topic: Name, depth: Name, reason: Name) => `${topic}, ${depth}: ${reason}`,
  notWritten: "Not written yet",
  allow: "Allow this site",
  refuse: "Don't allow",
  addPage: "Add this page",
  refusePage: "Don't add",
  /** Tells apart buttons with the same words. */
  about: (action: Name, target: Name) => `${action}: ${target}`,
  ready: (host: Name) => `${host} is allowed now. These lessons were written without it.`,
  rewrite: (n: Name, depth: Name) => `Rewrite ${lessons(n)} at ${depth}`,
  keep: "Keep them as they are",
  pageUnreadable:
    "This page could not be opened, so it was not added. Try again, or choose another page.",
  link: (n: Name) => `${n} site ${Number(n) === 1 ? "request" : "requests"} to answer`,
  siteAllowed: "Site allowed.",
  siteRefused: "Site not allowed.",
  pageAdded: "Page added.",
};
