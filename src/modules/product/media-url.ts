/**
 * Saleor serves an image as its original file, `/media/<dir>/<name>.<ext>`, and as generated
 * thumbnails, `/media/thumbnails/<dir>/<name>_thumbnail_<size>.<ext>`. Introspect exports the
 * original; versions up to 3.23.7 exported a thumbnail. This maps a thumbnail file URL to its
 * original's, so a config holding either names the same media. Other URLs are returned as is.
 */
export function canonicalMediaUrl(url: string): string {
  const trimmed = url.trim();

  try {
    const parsed = new URL(trimmed);
    const thumbnail = /^(.*)\/media\/thumbnails\/(.+)_thumbnail_\d+(\.[^./]+)$/.exec(
      parsed.pathname,
    );

    if (!thumbnail) return trimmed;
    parsed.pathname = `${thumbnail[1]}/media/${thumbnail[2]}${thumbnail[3]}`;

    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/** The media ID in a Saleor thumbnail route, `/thumbnail/<id>/<size>/`. */
export function thumbnailRouteMediaId(url: string): string | undefined {
  return /\/thumbnail\/([^/]+)\//i.exec(url.trim())?.[1];
}
