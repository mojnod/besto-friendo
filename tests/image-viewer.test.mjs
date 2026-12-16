import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const viewer = loadModule("src/components/image-viewer-model.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("the viewer and its menu open and close through one store", () => {
  let changes = 0;
  const unsubscribe = viewer.subscribeImageViewer(() => { changes += 1; });
  const openLink = () => undefined;
  viewer.openImageViewer(" https://i.imgur.com/a.gif ", { link: "https://anilist.co/anime/1", openLink });
  assert.deepEqual(plain(viewer.getImageViewerState()), { viewer: { url: "https://i.imgur.com/a.gif", link: "https://anilist.co/anime/1" }, menu: null });
  assert.equal(viewer.getImageViewerState().viewer.openLink, openLink);

  // The menu opens over the viewer; closing it leaves the viewer open.
  viewer.showImageActions("https://i.imgur.com/a.gif");
  assert.equal(viewer.getImageViewerState().menu.url, "https://i.imgur.com/a.gif");
  assert.equal(viewer.getImageViewerState().viewer.url, "https://i.imgur.com/a.gif");
  viewer.closeImageActions();
  assert.equal(viewer.getImageViewerState().menu, null);
  assert.ok(viewer.getImageViewerState().viewer);

  // Closing the viewer closes everything; a second close tells nobody.
  viewer.showImageActions("https://x.com/b.png");
  viewer.closeImageViewer();
  assert.deepEqual(plain(viewer.getImageViewerState()), { viewer: null, menu: null });
  const before = changes;
  viewer.closeImageViewer();
  viewer.closeImageActions();
  assert.equal(changes, before);
  assert.equal(before, 5);

  // Only web pictures open.
  viewer.openImageViewer("javascript:alert(1)");
  viewer.showImageActions("");
  assert.deepEqual(plain(viewer.getImageViewerState()), { viewer: null, menu: null });
  assert.equal(changes, before);
  unsubscribe();
  viewer.openImageViewer("https://x.com/c.png");
  assert.equal(changes, before);
  viewer.closeImageViewer();
});

test("the menu on its own (a long press in a post) does not open the viewer", () => {
  viewer.showImageActions("https://x.com/c.webp", { link: "https://y.com" });
  assert.deepEqual(plain(viewer.getImageViewerState()), { viewer: null, menu: { url: "https://x.com/c.webp", link: "https://y.com" } });
  // Opening the viewer from the menu replaces the menu.
  viewer.openImageViewer("https://x.com/c.webp");
  assert.equal(viewer.getImageViewerState().menu, null);
  viewer.closeImageViewer();
});

test("a saved picture gets the server's type, else the link's, else jpg", () => {
  assert.equal(viewer.imageExtension("https://x.com/a.PNG?w=20"), "png");
  assert.equal(viewer.imageExtension("https://x.com/a.jpeg#top"), "jpg");
  assert.equal(viewer.imageExtension("https://x.com/a.png", "image/gif; charset=binary"), "gif");
  assert.equal(viewer.imageExtension("https://x.com/a.webp", "application/octet-stream"), "webp");
  assert.equal(viewer.imageExtension("https://x.com/picture"), "jpg");
  assert.equal(viewer.imageExtension("https://x.com/file.exe"), "jpg");
  assert.equal(viewer.imageMimeType("https://x.com/a.gif"), "image/gif");
  assert.equal(viewer.imageMimeType("https://x.com/a", "image/pjpeg"), "image/jpeg");
  assert.equal(viewer.imageMimeType("https://x.com/a.avif", "text/html"), "image/avif");
  assert.equal(viewer.imageMimeType("https://x.com/a"), "image/jpeg");
});

test("file names are safe and keep the link's own name", () => {
  assert.equal(viewer.imageFileName("https://media.discordapp.net/attachments/1/2/My%20Cat%20(1).gif?ex=abc"), "My-Cat-1.gif");
  assert.equal(viewer.imageFileName("https://i.imgur.com/AbC123.png", "image/webp"), "AbC123.webp");
  assert.equal(viewer.imageFileName("https://x.com/", null, 42), "besto-picture-42.jpg");
  assert.equal(viewer.imageFileName("https://x.com/%E2%9C%A8.png", null, 7), "besto-picture-7.png");
  assert.equal(viewer.imageFileName("https://x.com/bad%ZZname.png"), "bad-ZZname.png");
  const long = viewer.imageFileName(`https://x.com/${"a".repeat(200)}.png`);
  assert.equal(long, `${"a".repeat(60)}.png`);
});

test("only picture answers are kept, and the menu names the picture's site", () => {
  assert.equal(viewer.isPictureResponse("image/png"), true);
  assert.equal(viewer.isPictureResponse(null), true);
  assert.equal(viewer.isPictureResponse("application/octet-stream"), true);
  assert.equal(viewer.isPictureResponse("text/html; charset=utf-8"), false);
  assert.equal(viewer.imageHost("https://www.Example.com/a/b.png?x=1"), "example.com");
  assert.equal(viewer.imageHost("https://i.imgur.com"), "i.imgur.com");
});

test("zoom stays between the whole picture and five times, with give while pinching", () => {
  assert.equal(viewer.clampZoom(0.4), 1);
  assert.equal(viewer.clampZoom(3), 3);
  assert.equal(viewer.clampZoom(9), 5);
  assert.equal(viewer.clampZoom(Number.NaN), 1);
  assert.equal(viewer.rubberZoom(2), 2);
  assert.ok(viewer.rubberZoom(0.5) > 0.5 && viewer.rubberZoom(0.5) < 1);
  assert.ok(viewer.rubberZoom(7) > 5 && viewer.rubberZoom(7) < 7);
});

test("a contained picture fits the screen and pans only as far as its edges", () => {
  assert.deepEqual(plain(viewer.containSize(1000, 500, 400, 800)), { width: 400, height: 200 });
  assert.deepEqual(plain(viewer.containSize(0, 0, 400, 800)), { width: 400, height: 800 });
  assert.equal(viewer.panLimit(400, 400, 1), 0);
  assert.equal(viewer.panLimit(400, 400, 2), 200);
  // A short, wide picture zoomed 2x is still shorter than the screen: no vertical panning.
  assert.equal(viewer.panLimit(200, 800, 2), 0);
  assert.equal(viewer.clampPan(500, 400, 400, 2), 200);
  assert.equal(viewer.clampPan(-500, 400, 400, 2), -200);
  assert.equal(viewer.clampPan(50, 400, 400, 2), 50);
});

test("a double tap zooms in around the tapped spot, and back out", () => {
  const screen = { width: 400, height: 800 };
  const picture = { width: 400, height: 800 };
  // Tapping the centre zooms in place.
  assert.deepEqual(plain(viewer.doubleTapTarget(1, 200, 400, screen, picture)), { scale: 2.5, x: 0, y: 0 });
  // Tapping right of centre moves the picture left so that spot stays under the finger.
  const right = viewer.doubleTapTarget(1, 300, 400, screen, picture);
  assert.equal(right.x, -150);
  assert.equal(right.y, 0);
  // A tap in the corner is held back by the picture's edge.
  const corner = viewer.doubleTapTarget(1, 400, 0, screen, picture);
  assert.equal(corner.x, -300);
  assert.equal(corner.y, 600);
  assert.equal(viewer.panLimit(400, 400, 2.5), 300);
  // Already zoomed: back to the whole picture.
  assert.deepEqual(plain(viewer.doubleTapTarget(3, 10, 10, screen, picture)), { scale: 1, x: 0, y: 0 });
});

test("pinching keeps the spot between the fingers under them", () => {
  // Starting unzoomed, a pinch 100 px right of centre that doubles the size moves the picture 100 px left.
  assert.equal(viewer.pinchOffset(0, 1, 100, 100, 2), -100);
  // Moving the fingers 30 px right while pinching carries the picture with them.
  assert.equal(viewer.pinchOffset(0, 1, 100, 130, 2), -70);
  // From an already zoomed, moved picture the same point stays put at the same scale.
  assert.equal(viewer.pinchOffset(-100, 2, 50, 50, 2), -100);
});

test("a long or quick swipe down closes the viewer, a nudge does not", () => {
  assert.equal(viewer.shouldDismiss(160, 0, 800), true);
  assert.equal(viewer.shouldDismiss(60, 1200, 800), true);
  assert.equal(viewer.shouldDismiss(60, 300, 800), false);
  assert.equal(viewer.shouldDismiss(10, 2000, 800), false);
  assert.equal(viewer.shouldDismiss(-200, -2000, 800), false);
});
