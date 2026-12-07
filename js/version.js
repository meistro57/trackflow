// filename: js/version.js
// The single app version. Semantic versioning: MAJOR.MINOR.PATCH.
//   PATCH — fixes; MINOR — features / catalog parts, saved layouts still load;
//   MAJOR — a saved layout or shelf file no longer loads as before.
// package.json and CHANGELOG.md must match — test/version.test.mjs enforces it.

export const VERSION = '1.1.0';
export const RELEASE_URL = `https://github.com/meistro57/TrackFlow/releases/tag/v${VERSION}`;
