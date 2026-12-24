// Test only: `node --import <this file>`. Gives the fake web pages of the course tests, and lets
// the process reach nothing else. A name of `PAGES` gets a public address, so learn-rig's own
// address checks stay on, and its https requests go to a small server in this process. Every
// other name isn't found, and every other https request fails.
//
// With LEARN_RIG_E2E_CONTROL (a folder), a `rig new` makes `command.reached` there before it runs
// at all, and waits while `command.hold` exists.
import dns from "node:dns";
import { existsSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

const PAGES = new Set([
  "one.example.org",
  "two.example.com",
  // The sites that the paper courses cite.
  "www.rae.es",
  "cvc.cervantes.es",
  "docs.aws.amazon.com",
  "learn.microsoft.com",
]);
const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
const PUBLIC = { address: "93.184.216.34", family: 4 };

const notFound = (host) =>
  Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND", hostname: host });

const lookupPromise = dns.promises.lookup;
dns.promises.lookup = async (host, options) => {
  if (LOCAL.has(host)) return lookupPromise(host, options);
  if (!PAGES.has(host)) throw notFound(host);
  return options?.all ? [PUBLIC] : PUBLIC;
};
const lookup = dns.lookup;
dns.lookup = (host, options, callback) => {
  if (LOCAL.has(host)) return lookup(host, options, callback);
  const done = typeof options === "function" ? options : callback;
  process.nextTick(done, notFound(host));
};

const server = http.createServer((request, response) => {
  const title = `Tea: ${request.url.slice(1)}`;
  const text = "Green tea is brewed with water that has cooled a little. ".repeat(60);
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end(
    `<!doctype html><html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>${text}</p></main></body></html>`,
  );
});
await new Promise((resolve, reject) => {
  server.on("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
server.unref();
const { port } = server.address();

https.request = (url, options) => {
  const target = url instanceof URL ? url : new URL(String(url));
  if (!PAGES.has(target.hostname)) throw notFound(target.hostname);
  return http.request(`http://127.0.0.1:${port}${target.pathname}${target.search}`, {
    method: options.method,
    headers: options.headers,
  });
};
syncBuiltinESMExports();

const control = process.env.LEARN_RIG_E2E_CONTROL;
if (control && process.argv[2] === "new") {
  writeFileSync(join(control, "command.reached"), String(process.pid));
  while (existsSync(join(control, "command.hold")))
    await new Promise((resolve) => setTimeout(resolve, 50));
}
