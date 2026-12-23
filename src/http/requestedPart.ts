import { hasTag } from "./etag";
import { type HeaderMap, headerValue } from "./parseHeaders";
import parseRange from "./parseRange";

// The part of a file that some request headers ask for, or null for all of it
export default function requestedPart(
  headers: HeaderMap,
  tag: string,
  size: number,
): ReturnType<typeof parseRange> {
  // They already hold the whole file, so this ends as a 304
  if (hasTag(headers["if-none-match"], tag)) return null;
  // The part they have is from another version, so it cannot be completed
  const version = headerValue(headers["if-range"]);
  if (version && version !== tag) return null;
  return parseRange(headerValue(headers.range), size);
}
