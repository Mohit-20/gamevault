# GameVault metadata refresh fix

## Root cause
The game detail page skipped metadata enrichment whenever `metadataFetchedAt` was already set. Games enriched before Phase 2 therefore never requested the newly added age-rating, franchise, collection, or platform fields.

## Changes
- Added a manual **Refresh metadata** action to the Game Intelligence card.
- Kept the card visible for previously enriched games so the refresh action remains accessible even when optional metadata is empty.
- Updated the metadata API to preserve existing non-empty storyline, screenshots, themes, modes, perspectives, age ratings, franchise, collection, platform names, and IGDB rating values when IGDB returns missing values.
- Kept the existing automatic first-enrichment behavior for games without a metadata timestamp.
- No database migration is included; this patch expects migrations 0004 and 0005 to be applied.

## Apply
Copy the included `src` folder into the GameVault project, merging/replacing the two matching files.

Then run:

```bash
npm run typecheck
npm test
npm run build
```

These checks were not run as dependencies (`node_modules`) were not present in the uploaded snapshot.
