// Where the pages of one box are: "#box-3", and "#box-3/alice" for what a user visited.

/** Without a user, the box's own page. The user "" is whoever had no login. */
export const placeOf = (box: number, user?: string) =>
  `#box-${box}${user === undefined ? "" : `/${encodeURIComponent(user)}`}`;

/** The other way round, for the part after "#". Empty if it is another page. */
export function placeIn(hash: string): { box?: number; user?: string } {
  const [, box, user] = /^box-(\d+)(?:\/(.*))?$/.exec(hash) ?? [];
  if (!box) return {};
  try {
    return { box: Number(box), user: user === undefined ? undefined : decodeURIComponent(user) };
  } catch {
    return {}; // typed by hand, and wrong
  }
}

/** How a user is called in a sentence. Null is one whose history you deleted. */
export const nameOf = (user: string | null) =>
  user === null ? "a user whose history you deleted since" : user || "programs without a user";
