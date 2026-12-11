// Turn a title into a URL slug: lowercase, words joined by single dashes, no leading/trailing dashes.
export function slugify(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
