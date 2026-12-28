# News homepage placements

The hero box beside the motto is called **Breaking**. The main Featured story remains below the hero. Both selections are independently controlled under Admin → News → Homepage placements, or from each published article's action menu. The article editor can also assign either placement when publishing.

The previous explicit Featured pin remains valid. Breaking uses the existing `site_settings` key `newsBreakingArticleId`; no schema migration is required for this change. Blank or missing settings indicate automatic mode. Both public endpoints exclude unpublished articles and omit private view counts. Unpublishing or deleting a selected Breaking article clears only its own pin.

Automatic mode honors an explicit pick first and chooses the most recent other published article when available. When both placements are automatic, Breaking receives the newest article and Featured the next newest. If only one story is published it can appear in both locations, or editors may intentionally select the same article manually.

The server-generated news landing page and React client resolve the same choices. Deploy the updated server and client together. The separately prepared news-comments migration remains unchanged.
