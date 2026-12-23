import { BlockList, isIP } from "node:net";

/**
 * Which addresses and names are on the public web (FEAT-023). Every web read of the runner uses
 * this, so a page can never lead it to a router, an internal site or a cloud metadata service.
 */

/** IPv4 ranges (first and last address) that are not public: private, shared, reserved, documentation, multicast. */
const NOT_PUBLIC_IPV4: readonly (readonly [string, string])[] = [
  ["0.0.0.0", "0.255.255.255"],
  ["10.0.0.0", "10.255.255.255"],
  ["100.64.0.0", "100.127.255.255"],
  ["127.0.0.0", "127.255.255.255"],
  ["169.254.0.0", "169.254.255.255"],
  ["172.16.0.0", "172.31.255.255"],
  ["192.0.0.0", "192.0.0.255"],
  ["192.0.2.0", "192.0.2.255"],
  ["192.88.99.0", "192.88.99.255"],
  ["192.168.0.0", "192.168.255.255"],
  ["198.18.0.0", "198.19.255.255"],
  ["198.51.100.0", "198.51.100.255"],
  ["203.0.113.0", "203.0.113.255"],
  ["224.0.0.0", "239.255.255.255"],
  ["240.0.0.0", "255.255.255.255"],
];

/** Ranges inside `2000::/3` that are not public, or that carry an IPv4 address (Teredo, 6to4). */
const NOT_PUBLIC_IPV6: readonly (readonly [string, string])[] = [
  ["2001::", "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff"],
  ["2001:db8::", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff"],
  ["2002::", "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
  ["3fff::", "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff"],
];

function listOf(
  ranges: readonly (readonly [string, string])[],
  family: "ipv4" | "ipv6",
): BlockList {
  const list = new BlockList();
  for (const [first, last] of ranges) {
    list.addRange(first, last, family);
  }
  return list;
}

const blockedIpv4 = listOf(NOT_PUBLIC_IPV4, "ipv4");
const blockedIpv6 = listOf(NOT_PUBLIC_IPV6, "ipv6");
/**
 * The only IPv6 range in public use. Everything outside it is refused, which covers loopback,
 * unique-local, link-local, multicast, and IPv4 written as IPv6.
 */
const globalIpv6 = listOf([["2000::", "3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"]], "ipv6");

/** True when an IP address is on the public internet. Text that is no IP address is not. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blockedIpv4.check(address, "ipv4");
    case 6:
      return globalIpv6.check(address, "ipv6") && !blockedIpv6.check(address, "ipv6");
    default:
      return false;
  }
}

/** The IP address in a url's `hostname` (IPv6 without its brackets), or undefined for a name. */
export function addressInHost(hostname: string): string | undefined {
  const bare = hostname.replace(/^\[(.*)\]$/, "$1");
  return isIP(bare) === 0 ? undefined : bare;
}

/** Names that only mean something on a private network. */
const LOCAL_SUFFIXES = ["localhost", "local", "internal", "lan", "home.arpa"];

/**
 * True when a url's `hostname` is plainly not on the public web, before any name lookup: an
 * address that isn't public, a name without a dot, or a name reserved for local networks.
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const address = addressInHost(host);
  if (address !== undefined) {
    return !isPublicAddress(address);
  }
  return (
    !host.includes(".") ||
    LOCAL_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
  );
}
