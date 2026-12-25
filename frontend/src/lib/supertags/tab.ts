// The view of a tag is in a tab like a file, under a name that no file can have.

const PREFIX = "tag:";
/** Without slashes: a nested tag is not in a folder. */
export const tagTab = (tag: string) => PREFIX + encodeURIComponent(tag);
export const tabTag = (path: string | null | undefined) => (path?.startsWith(PREFIX) ? decodeURIComponent(path.slice(PREFIX.length)) : null);
