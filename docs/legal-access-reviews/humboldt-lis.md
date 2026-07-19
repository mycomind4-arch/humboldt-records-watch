# Access Review — Humboldt County Land Information System Export

**Decision:** Approved for export-first public acquisition under the controls below.

## Reviewed public access

Humboldt County publishes a GIS Data Download page and Land Information System metadata document without authentication or payment. Slice 2 may retrieve the linked LIS archive and metadata from approved county HTTPS hosts.

Approved hosts:

- `humboldtgov.org`
- `www.humboldtgov.org`

Approved purpose:

- preserve the official county export;
- normalize non-ownership parcel identity and planning fields;
- detect publication changes;
- support evidence-backed correlation and analyst review.

## Access method

Use ordinary HTTP retrieval of the official source page, metadata, and archive. Prefer the published export over browser automation because it is less burdensome, more complete, replayable, and easier to audit.

The adapter must not:

- automate the interactive Property Assessment Inquiry or Web GIS interface;
- bypass CAPTCHA, authentication, payment, access controls, or technical restrictions;
- enumerate unpublished endpoints;
- follow redirects outside approved hosts;
- send more than two requests per minute;
- run more often than once per day by default.

## County disclaimer and evidentiary treatment

The source is planning-grade GIS data that may be incomplete or inaccurate and requires independent verification before material reliance. Records Watch must attach this limitation to imports, parcel records, changes, and analyst views.

The export is not treated as:

- a certified ownership record;
- a surveyed parcel boundary;
- a legal zoning or development-rights determination;
- proof that a parcel, record, or condition does not exist elsewhere.

## Privacy minimization

Although the source archive may contain ownership-related fields, Slice 2 excludes owner names, mailing addresses, ownership percentages, additional-owner flags, and unapproved fields from normalized storage and routine interfaces.

Original archive bytes are retained as restricted source evidence for reproducibility. They must not be copied into logs, metrics, search indexes, audit metadata, or public API responses.

## Operational stop rules

Stop retrieval or processing and surface evidence when:

- access terms or technical controls materially change;
- the archive cannot be identified unambiguously;
- the county redirects to an unapproved hostname;
- malware, MIME, or archive-safety checks fail;
- required schema fields disappear;
- exhaustive traversal cannot be established;
- source behavior indicates that the configured cadence is burdensome.

No failed run may advance the accepted parcel baseline. Paid retrieval, portal automation, ownership enrichment, and FairProcess handoff require separate review and approval.
