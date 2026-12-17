/**
 * The state and arithmetic behind the full-screen picture viewer (image-viewer.tsx), kept free of React Native so it
 * can be tested on its own and imported anywhere (a post's pictures call `openImageViewer` and `showImageActions`
 * without passing props down).
 *
 * The viewer and its picture menu are one tiny store: `ImageViewerHost`, mounted once at the root, draws whatever is
 * open. The menu can open on its own (a long press on a picture in a post) or on top of the viewer (its "…" button).
 */

/** The browser headers the app sends for pictures from other sites, so hotlink guards (such as Discord's CDN) let them through. */
export const EXTERNAL_IMAGE_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
};

export type ImageViewerOptions = {
  /** Where the picture itself links to; the menu then offers "Open link". */
  link?: string;
  /** Opens that link (for example the app's own AniList router). Without it the link opens in the browser. */
  openLink?: (link: string) => void;
};
export type ImageTarget = { url: string } & ImageViewerOptions;
export type ImageViewerState = { viewer: ImageTarget | null; menu: ImageTarget | null };

let state: ImageViewerState = { viewer: null, menu: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const subscribeImageViewer = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getImageViewerState = () => state;

const target = (url: string, options?: ImageViewerOptions): ImageTarget | null => {
  const clean = typeof url === "string" ? url.trim() : "";
  if (!/^https?:\/\//i.test(clean)) return null;
  return { url: clean, ...(options?.link ? { link: options.link } : {}), ...(options?.openLink ? { openLink: options.openLink } : {}) };
};

/** Opens the picture full screen, over everything. Anything but an http(s) link is ignored. */
export function openImageViewer(url: string, options?: ImageViewerOptions) {
  const next = target(url, options);
  if (!next) return;
  state = { viewer: next, menu: null };
  emit();
}

export function closeImageViewer() {
  if (!state.viewer && !state.menu) return;
  state = { viewer: null, menu: null };
  emit();
}

/** Opens the picture menu (share, open in browser, save), over the viewer when it is open. */
export function showImageActions(url: string, options?: ImageViewerOptions) {
  const next = target(url, options);
  if (!next) return;
  state = { ...state, menu: next };
  emit();
}

export function closeImageActions() {
  if (!state.menu) return;
  state = { ...state, menu: null };
  emit();
}

// Files

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", heic: "image/heic", heif: "image/heif",
};
const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/pjpeg": "jpg", "image/png": "png", "image/apng": "png", "image/gif": "gif", "image/webp": "webp",
  "image/avif": "avif", "image/bmp": "bmp", "image/x-ms-bmp": "bmp", "image/heic": "heic", "image/heif": "heif",
};

/** The picture's last path segment, decoded, with no query or fragment. */
function lastSegment(url: string) {
  const path = url.replace(/^[a-z]+:\/\/[^/]*/i, "").split(/[?#]/)[0];
  const segment = path.split("/").filter(Boolean).at(-1) ?? "";
  try { return decodeURIComponent(segment); } catch { return segment; }
}

/** A file extension for the picture: from the server's content type when it names a picture, else from the link, else jpg. */
export function imageExtension(url: string, mimeType?: string | null): string {
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (EXTENSION_BY_MIME[mime]) return EXTENSION_BY_MIME[mime];
  const match = /\.([a-z0-9]{2,5})$/i.exec(lastSegment(url));
  const extension = match?.[1].toLowerCase() === "jpeg" ? "jpg" : match?.[1].toLowerCase();
  return extension && MIME_BY_EXTENSION[extension] ? extension : "jpg";
}

/** The MIME type for a picture: the server's when it names a picture, else the one its extension implies. */
export function imageMimeType(url: string, mimeType?: string | null): string {
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  if (EXTENSION_BY_MIME[mime]) return mime === "image/jpg" || mime === "image/pjpeg" ? "image/jpeg" : mime;
  return MIME_BY_EXTENSION[imageExtension(url)];
}

/**
 * A safe file name for a saved picture: the link's own name (letters, digits, - and _ only, at most 60 characters)
 * with the right extension, or "besto-picture-<time>" when the link has no usable name.
 */
export function imageFileName(url: string, mimeType?: string | null, now = Date.now()): string {
  const base = lastSegment(url)
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 60);
  return `${base.length >= 2 ? base : `besto-picture-${now}`}.${imageExtension(url, mimeType)}`;
}

/** Whether a download's content type can be a picture (a missing or generic type gets the benefit of the doubt; a web page does not). */
export function isPictureResponse(mimeType?: string | null): boolean {
  const mime = (mimeType ?? "").split(";")[0].trim().toLowerCase();
  return !mime || mime.startsWith("image/") || mime === "application/octet-stream" || mime === "binary/octet-stream";
}

/** The site a picture comes from, as the menu's title ("i.imgur.com"). */
export function imageHost(url: string): string {
  return url.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0].replace(/^www\./i, "").toLowerCase();
}

// Zoom

// Worklet closures are unpacked inside the function body. Default arguments
// run before that, so resolve zoom constants inside each worklet.
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2.5;

/** The zoom kept once the fingers lift: never smaller than the whole picture, never past MAX_ZOOM. */
export function clampZoom(scale: number, maximum?: number) {
  "worklet";
  const max = maximum ?? MAX_ZOOM;
  return Math.min(max, Math.max(MIN_ZOOM, Number.isFinite(scale) ? scale : MIN_ZOOM));
}

/** While pinching the picture may go a little past its limits, with growing resistance, then springs back. */
export function rubberZoom(scale: number, maximum?: number) {
  "worklet";
  const max = maximum ?? MAX_ZOOM;
  if (scale < MIN_ZOOM) return MIN_ZOOM - (MIN_ZOOM - scale) * 0.4;
  if (scale > max) return max + (scale - max) * 0.25;
  return scale;
}

/** The size a `contain` picture is drawn at in a box (the whole box until the picture's size is known). */
export function containSize(imageWidth: number, imageHeight: number, boxWidth: number, boxHeight: number) {
  "worklet";
  if (!(imageWidth > 0 && imageHeight > 0 && boxWidth > 0 && boxHeight > 0)) return { width: boxWidth, height: boxHeight };
  const fit = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  return { width: imageWidth * fit, height: imageHeight * fit };
}

/** How far the zoomed picture may move from the centre on one axis before its edge would leave the screen's edge. */
export function panLimit(content: number, viewport: number, scale: number) {
  "worklet";
  return Math.max(0, (content * scale - viewport) / 2);
}

export function clampPan(offset: number, content: number, viewport: number, scale: number) {
  "worklet";
  const limit = panLimit(content, viewport, scale);
  // + 0 turns -0 (a centred tap times a negative factor) into a plain 0.
  return Math.min(limit, Math.max(-limit, offset)) + 0;
}

/**
 * Where a double tap takes the picture. Zoomed in, it goes back to the whole picture; otherwise it zooms to
 * DOUBLE_TAP_ZOOM keeping the tapped spot under the finger (as far as the picture's edges allow).
 * `tapX`/`tapY` are measured from the viewer's top left; `content` is the picture's drawn (unzoomed) size.
 */
export function doubleTapTarget(scale: number, tapX: number, tapY: number, viewport: { width: number; height: number }, content: { width: number; height: number }, zoom?: number) {
  "worklet";
  if (scale > MIN_ZOOM + 0.01) return { scale: MIN_ZOOM, x: 0, y: 0 };
  const next = clampZoom(zoom ?? DOUBLE_TAP_ZOOM);
  const fromCentreX = tapX - viewport.width / 2, fromCentreY = tapY - viewport.height / 2;
  return {
    scale: next,
    x: clampPan(fromCentreX * (1 - next), content.width, viewport.width, next),
    y: clampPan(fromCentreY * (1 - next), content.height, viewport.height, next),
  };
}

/**
 * The offset that keeps the picture point first under the pinch's focal point under it as the fingers move and spread.
 * `focal` and `startFocal` are measured from the viewer's centre.
 */
export function pinchOffset(startOffset: number, startScale: number, startFocal: number, focal: number, scale: number) {
  "worklet";
  const point = (startFocal - startOffset) / startScale;
  return focal - point * scale;
}

/** Whether a downward drag of the unzoomed picture (distance and speed in px, px/s) closes the viewer. */
export function shouldDismiss(translationY: number, velocityY: number, viewportHeight: number) {
  "worklet";
  return translationY > Math.min(140, viewportHeight * 0.18) || (velocityY > 900 && translationY > 20);
}
