import { describe, expect, it } from "vitest";
import { addressInHost, isLocalHost, isPublicAddress } from "../../src/sources/public-address.js";

/** Range, first and last address in it, and the neighbour on each side (undefined: none public). */
const IPV4: [string, string, string, string | undefined, string | undefined][] = [
  ["0.0.0.0/8", "0.0.0.0", "0.255.255.255", undefined, "1.0.0.0"],
  ["10.0.0.0/8", "10.0.0.0", "10.255.255.255", "9.255.255.255", "11.0.0.0"],
  ["100.64.0.0/10", "100.64.0.0", "100.127.255.255", "100.63.255.255", "100.128.0.0"],
  ["127.0.0.0/8", "127.0.0.0", "127.255.255.255", "126.255.255.255", "128.0.0.0"],
  ["169.254.0.0/16", "169.254.0.0", "169.254.255.255", "169.253.255.255", "169.255.0.0"],
  ["172.16.0.0/12", "172.16.0.0", "172.31.255.255", "172.15.255.255", "172.32.0.0"],
  ["192.0.0.0/24", "192.0.0.0", "192.0.0.255", "191.255.255.255", "192.0.1.0"],
  ["192.0.2.0/24", "192.0.2.0", "192.0.2.255", "192.0.1.255", "192.0.3.0"],
  ["192.88.99.0/24", "192.88.99.0", "192.88.99.255", "192.88.98.255", "192.88.100.0"],
  ["192.168.0.0/16", "192.168.0.0", "192.168.255.255", "192.167.255.255", "192.169.0.0"],
  ["198.18.0.0/15", "198.18.0.0", "198.19.255.255", "198.17.255.255", "198.20.0.0"],
  ["198.51.100.0/24", "198.51.100.0", "198.51.100.255", "198.51.99.255", "198.51.101.0"],
  ["203.0.113.0/24", "203.0.113.0", "203.0.113.255", "203.0.112.255", "203.0.114.0"],
  ["224.0.0.0/4", "224.0.0.0", "239.255.255.255", "223.255.255.255", undefined],
  ["240.0.0.0/4", "240.0.0.0", "255.255.255.255", undefined, undefined],
];

const MAX = "ffff:ffff:ffff:ffff:ffff:ffff";
const IPV6: [string, string, string, string | undefined, string | undefined][] = [
  ["below 2000::/3", "::", `1fff:ffff:${MAX}`, undefined, "2000::"],
  ["above 2000::/3", "4000::", `ffff:ffff:${MAX}`, undefined, undefined],
  ["2001::/23", "2001::", `2001:1ff:${MAX}`, `2000:ffff:${MAX}`, "2001:200::"],
  ["2001:db8::/32", "2001:db8::", `2001:db8:${MAX}`, `2001:db7:${MAX}`, "2001:db9::"],
  ["2002::/16", "2002::", `2002:ffff:${MAX}`, `2001:ffff:${MAX}`, "2003::"],
  ["3fff::/20", "3fff::", `3fff:fff:${MAX}`, `3ffe:ffff:${MAX}`, "3fff:1000::"],
];

describe("isPublicAddress", () => {
  it.each([...IPV4, ...IPV6])("refuses %s and nothing beside it", (_range, first, last, a, b) => {
    expect(isPublicAddress(first)).toBe(false);
    expect(isPublicAddress(last)).toBe(false);
    for (const neighbour of [a, b]) {
      if (neighbour !== undefined) {
        expect(isPublicAddress(neighbour), neighbour).toBe(true);
      }
    }
  });

  it.each(["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "2a00:1450::1"])(
    "accepts %s",
    (address) => expect(isPublicAddress(address)).toBe(true),
  );

  it.each([
    "::1",
    "::",
    "fe80::1",
    "fe80::1%eth0",
    "fd00::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(["", "example.com", "1.2.3", "8.8.8.8:443", "[2606:4700::1]", "999.1.1.1"])(
    "refuses %j, which is no address",
    (value) => expect(isPublicAddress(value)).toBe(false),
  );
});

describe("isLocalHost", () => {
  it.each([
    "localhost",
    "localhost.",
    "LOCALHOST",
    "a.localhost",
    "printer.local",
    "printer.local.",
    "router",
    "x.home.arpa",
    "home.arpa",
    "db.internal",
    "nas.lan",
    "127.0.0.1",
    "10.0.0.1",
    "[::1]",
    "[::ffff:7f00:1]",
    "",
  ])("%j is local", (host) => expect(isLocalHost(host)).toBe(true));

  it.each([
    "localhost.example.com",
    "example.com",
    "example.com.",
    "mylocal.example",
    "notlan.org",
    "8.8.8.8",
    "[2606:4700:4700::1111]",
  ])("%j is not", (host) => expect(isLocalHost(host)).toBe(false));
});

it("addressInHost unwraps IPv6 and leaves names alone", () => {
  expect(addressInHost("[::1]")).toBe("::1");
  expect(addressInHost("8.8.8.8")).toBe("8.8.8.8");
  expect(addressInHost("example.com")).toBeUndefined();
});
