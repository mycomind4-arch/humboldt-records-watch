# Humboldt County Land Information System Source

## Purpose

This source provides the countywide parcel-identity baseline for Humboldt Records Watch. It is used to correlate Assessor Parcel Numbers with situs addresses, planning designations, parcel characteristics, improvement counts, jurisdictional fields, and source-declared `OLDAPN` lineage.

It is a discovery and correlation source. It is not a certified ownership record, surveyed boundary, legal zoning determination, or substitute for Recorder, Assessor, Planning, or incorporated-city records.

## Approved source surfaces

- Source page: `https://humboldtgov.org/276/GIS-Data-Download`
- Metadata: `https://humboldtgov.org/DocumentCenter/View/567/Land-Information-System-APN-Zoning-Land-Use-Site-Address-Metadata-TXT`
- Approved HTTPS hosts: `humboldtgov.org`, `www.humboldtgov.org`
- Adapter ID: `humboldt-lis-dbf`
- Source type: `parcel_export`

Redirects to any other hostname fail closed and create source-health evidence.

## Schedule and load controls

- Default cadence: once every 1,440 minutes
- Maximum request rate: two requests per minute
- Request timeout: 120 seconds
- Use conditional requests and cached immutable captures when supported
- Do not crawl the interactive Web GIS or Property Assessment Inquiry portal in this slice

## Captured evidence

Each run preserves the source page, metadata document, ZIP archive, final URLs, safe HTTP response metadata, retrieval timestamps, byte lengths, SHA-256 hashes, and adapter/parser versions. Archive bytes enter quarantine and require MIME verification and a clean malware scan before processing.

Repeated archive hashes are linked to new search runs without duplicating the immutable object. Every scheduled check still produces auditable run coverage.

## Field minimization

Normalized records use an explicit allowlist. The system excludes owner names, ownership percentages, mailing addresses, additional-owner indicators, and every unapproved DBF field from normalized JSON, APIs, indexes, logs, metrics, change events, and audit metadata.

The original county archive remains restricted source evidence so an authorized analyst can reproduce the import without exposing excluded fields through routine product surfaces.

## Stop conditions

Stop normal ingestion and mark the source degraded or changed when any of the following occurs:

- the source page no longer exposes one unambiguous LIS archive;
- a redirect leaves an approved county hostname;
- required DBF fields are missing or renamed;
- multiple candidate DBF files are present;
- the archive exceeds configured compressed, extracted, entry-count, or per-entry limits;
- path traversal, absolute paths, symbolic links, or unsafe entries are detected;
- MIME verification or malware scanning fails;
- exhaustive DBF traversal cannot be proven.

Preserve the received bytes and schema/safety evidence. Do not advance the current parcel baseline after a failed or non-equivalent import.

## Source limitations shown to analysts

- Planning-grade GIS data may be incomplete or inaccurate.
- The export is not a certified ownership, boundary, or zoning determination.
- Material reliance requires independent verification.
- Incorporated-city zoning and general-plan enrichment are outside this slice.
- An APN absent from a later complete equivalent export is only “not returned”; it is not automatically deleted, retired, invalidated, or transferred.
