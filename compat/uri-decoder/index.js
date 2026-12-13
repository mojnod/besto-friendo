// Expo Router 57 uses query-string 7, which calls require(...) as a function.
// The patched decoder is ESM. Keep its implementation and adapt only its export.
module.exports = require("patched-uri-decoder").default;
