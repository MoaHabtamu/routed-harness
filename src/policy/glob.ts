/** Minimal glob matcher for sensitive-path patterns: `**` any depth, `*` within a segment. */
export function globToRegExp(pattern: string): RegExp {
	let re = "";
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern[i]!;
		if (c === "*") {
			if (pattern[i + 1] === "*") {
				// "**/" matches zero or more directories
				if (pattern[i + 2] === "/") {
					re += "(?:.*/)?";
					i += 2;
				} else {
					re += ".*";
					i += 1;
				}
			} else re += "[^/]*";
		} else if (c === "?") re += "[^/]";
		else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${re}$`, "i");
}

/** True if the path, or any directory prefix of it, matches. Paths are normalised to forward slashes. */
export function pathMatches(pattern: string, path: string): boolean {
	const p = path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
	const re = globToRegExp(pattern);
	if (re.test(p) || re.test(`${p}/`)) return true;
	// A directory named in a command ("cd payments") also counts.
	return re.test(`${p}/x`);
}
