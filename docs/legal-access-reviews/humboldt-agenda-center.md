# Access Review — Humboldt County Agenda Center

**Reviewed:** 2026-07-19  
**Scope:** Official Humboldt County Agenda Center and Zoning Administrator RSS feed

## Public entry points

- `https://humboldtgov.org/AgendaCenter`
- `https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65`

The monitored surface is publicly accessible without a login, payment, or private credential. The adapter is limited to the official RSS feed, linked public Agenda Center pages, and public documents on approved Humboldt County hostnames.

## Approved acquisition method

- HTTPS GET requests only
- Maximum default rate: two requests per minute
- Conditional requests and caching when supported
- Thirty-second HTTP timeout
- No browser automation for this source in Slice 1

## Prohibited behavior

The application must not bypass CAPTCHA, authentication, payment, robots restrictions, anti-automation controls, or technical access controls. It must not follow documents to an unapproved hostname merely because a link appears in public HTML.

## Data classes

- meeting-body and item titles;
- source-provided posting and meeting timestamps;
- canonical public item URLs;
- agenda, packet, minutes, staff-report, and attachment references when exposed;
- exact raw RSS or HTML response bytes and retrieval metadata.

## Limitations and language

The feed may publish metadata before every attachment is available. A successful check covers the configured feed only. It does not prove the absence of records in another department, portal, packet, or recording system. Missing results are never characterized as deletion, concealment, or wrongdoing without independent evidence and human review.
