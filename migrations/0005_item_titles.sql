-- Product titles for items whose Todoist name is only a link (shared from a phone).
-- `title` comes from a trusted caller (POST /api/offers, the enrichment routine);
-- `page_title` from the site's own product-page fetch. Neither replaces a name a person typed.
ALTER TABLE items ADD COLUMN title TEXT;
ALTER TABLE items ADD COLUMN page_title TEXT;
