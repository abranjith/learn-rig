/** Rules every planned web page follows, shared by the schemas, the gates and the runner. */

/** True for a tool whose result is a list of search hits, never a page. */
export function isSearchTool(tool: string): boolean {
  return /search/i.test(tool);
}

const SEARCH_PATH = /^(?:search|results|find)(?:\.[a-z]+)?$/i;
const SEARCH_PARAMS = ["q", "query", "search", "search_query", "s"];

/** True for the address of a search-results page: `/search?q=…`, or a site root with a query. */
export function isSearchPage(url: URL): boolean {
  const last = url.pathname
    .split("/")
    .filter((part) => part !== "")
    .at(-1);
  return (
    (last === undefined || SEARCH_PATH.test(last)) &&
    SEARCH_PARAMS.some((param) => url.searchParams.has(param))
  );
}

/** Why a web address can't be planned or requested, or undefined when it can. */
export function plannedUrlProblem(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "must be a web address";
  }
  if (url.protocol !== "https:") {
    return "must use https";
  }
  if (url.username !== "" || url.password !== "") {
    return "must not hold credentials";
  }
  if (isSearchPage(url)) {
    return "must be a page, not a list of search results";
  }
  return undefined;
}
