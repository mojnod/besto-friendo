# Expo Router 57 URL decoding

Expo Router 57 uses query-string 7, which expects a callable CommonJS
decoder. The patched upstream decoder exports an ES module. This private
workspace adapts only the export and delegates decoding to the upstream
package installed under the npm alias `patched-uri-decoder`.

The local version identifies the adapter. The registry version and integrity
hash are recorded under `node_modules/patched-uri-decoder` in package-lock.json.
Use npm from the repository root. Keep the adapter and the alias together.

On the next Expo SDK migration, check `npm explain query-string` and remove
the workspace, alias and query-string override when the router no longer
needs them. Also check whether @expo/fingerprint supports a patched
minimatch directly. Verify URL parsing with
`node --test tests/router-dependencies.test.mjs`, rerun Expo Doctor and
test the actual AniList callback in a rebuilt Android development client.
