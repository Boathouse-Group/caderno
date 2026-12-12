/**
 * What the folders badge of a connection says (issue #149).
 *
 * `null` or `undefined` means the connection reaches every folder. An empty list means the
 * person limited it to folders and since deleted all of them, so the badge names that case
 * instead of showing no text.
 */
export function folderBadgeText(
	folders: readonly string[] | null | undefined,
	labels: { all: string; none: string }
): string {
	if (folders == null) return labels.all;
	if (folders.length === 0) return labels.none;
	return folders.join(', ');
}
