# Risen Gaming changelog

[Current technical report](../docs/technical-report.md) · [Live demo](https://app-store-selling-code-production.up.railway.app/) · [Store overview](../README.md)

Dates follow the commit time zone (UTC+7).

## January 1, 2027

- **Documentation.** Archived a public copy of the Group 10 report here and compared its six customer and administrator workflows with the current implementation. Future updates should record the affected workflow, tests and any storage migration in this log.
- **[Repository cleanup](https://github.com/tuanngocfun/app-store-selling-code/commit/84d7741).** Removed 19 legacy files, including old diagrams, an unrelated video, four photos, the old report at the root and a GitLab pipeline. All 70 catalog images and the storefront previews remained. The report is the only item from that set included in this archive.

## December 31, 2026

- **[Store guide](https://github.com/tuanngocfun/app-store-selling-code/commit/a881d92).** Published the live URL, local setup, demo checkout steps and data retention warning.
- **[Storefront and service rebuild](https://github.com/tuanngocfun/app-store-selling-code/commit/c49637c).** Replaced the previous frontend build and API. Added the English and Vietnamese storefront, guest cart, wishlist, demo receipts, library and catalog editor. Combined the UI and API in one Docker service with SQLite or PostgreSQL. Existing customer data was excluded.

## Original requirements

[Read the Group 10 report (PDF, 27 pages)](Group10_-_Report.pdf)

*Software Requirements Specification for the Online Game Key Shopping System*, March 1, 2023. The cover title says version 1.0 and the running headers say version 1.2. Both labels come from the source.

The public copy preserves the authors’ names and removes eight student IDs from the cover. We checked all 27 pages against the PDF that was present before the cleanup. The original remains in Git history. See the [technical report](../docs/technical-report.md) for the current implementation.
