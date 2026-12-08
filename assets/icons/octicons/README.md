# Octicons artwork

The SVGs directly in this directory are unmodified icons from GitHub's
`@primer/octicons` 19.40.0, published source commit
`f04253eb4088fb9869418771effb391fa13a2744`:

https://github.com/primer/octicons/blob/f04253eb4088fb9869418771effb391fa13a2744/icons/paper-airplane-24.svg

https://github.com/primer/octicons/blob/f04253eb4088fb9869418771effb391fa13a2744/icons/cursor-24.svg

https://github.com/primer/octicons/blob/f04253eb4088fb9869418771effb391fa13a2744/icons/library-24.svg

Library uses the official 24px `library` drawing (vertical book spines) for both
states, tinted with the navbar's selected or inactive color.

Navbar and header artwork is selected in `src/design/chrome-icons.ts`. The navbar
uses the matched 24px Home, People, Library, Search and Person drawings. Different
built-in margins are corrected at the call site to target about 20dp of visible
height in the same 26dp container. The header Bell and Cursor use the same 24px set.

The `medium/` directory contains derived outline variants targeting about 2dp
stroke weight at those render sizes. Their paths match the originals; an added
round stroke strengthens the outlines. Half-stroke viewbox padding prevents edge
clipping and keeps visible dimensions almost unchanged. Filled Home/Person icons
use the originals. Regenerate with `node scripts/generate-chrome-icons.mjs`, or
verify generated files with its `--check` flag. If render sizes change, update the
generator's size table as well.

The cursor opens Messages, while the paper airplane sends a message. The app uses
these drawings because `@expo/vector-icons` 15.1.1 lacks the cursor and scales an
older 16px paper-plane glyph. The other font icons still use that bundled set.
Rendering uses the existing `expo-image` dependency, with the app's normal tint
and requested dimensions. No native dependency is added.

The five `smiley*-16.svg` faces use Primer's 16px drawings for small 13dp feed and
Friends activity badges. Scores 1–5 show frustrated, frown, neutral, smile and grin
respectively. Episode chat keeps its existing emoji picker and labels.

https://github.com/primer/octicons/tree/f04253eb4088fb9869418771effb391fa13a2744/icons

Copyright GitHub Inc. Licensed under the included MIT license.
