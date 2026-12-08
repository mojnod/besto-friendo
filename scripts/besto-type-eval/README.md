# Besto Type accuracy test

Checks how well a Besto Type matches what members actually like, using the app's own engine on real public AniList lists.

    node scripts/besto-type-eval/fetch.mjs 60      # samples 60 scoring members from recent list activity (~15 min, paced for AniList)
    node scripts/besto-type-eval/eval.mjs .        # held-out score prediction, someone-else's-type control, drops, stability

The downloaded lists stay on your machine (lists.json is gitignored) and are only used for this test.
