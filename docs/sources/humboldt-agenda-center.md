# Humboldt County Agenda Center Source

## Source identity

- Agency: Humboldt County, California
- Initial body: Zoning Administrator
- Public index: `https://humboldtgov.org/AgendaCenter`
- Official RSS feed: `https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65`
- Adapter: `civicplus-agenda-rss`
- Initial adapter version: `1.0.0`

## Captured public data

The adapter captures meeting and posting metadata exposed by the official feed, canonical item links, agenda and packet document references, source-provided descriptions, and later versions of the same item. Raw feed responses and downloaded documents are retained as immutable, hash-addressed captures.

## Retrieval schedule

The default interval is 60 minutes with at most two requests per minute. The HTTP worker uses ordinary HTTPS retrieval only. Browser automation is not used for this Slice 1 source.

## Interpretation limits

A completed feed run describes only the returned Agenda Center surface. It does not establish that no related county record exists elsewhere. A record absent from a later equivalent response is described neutrally as “not returned by the latest equivalent search.”
