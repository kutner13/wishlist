# Daily wishlist enrichment routine (Claude scheduled task)

> This file is served by the site at `GET /api/enrich/instructions`. The JSON at
> `GET /api/enrich/manifest` is authoritative for limits (items per run, minimum task
> age), endpoint URLs, hint keys, people/section aliases, control labels and the category
> limits: if a number here and the manifest disagree, follow the manifest. The routine's scheduled-task
> prompt is only a bootstrap that fetches both; edit this file and deploy to change
> the routine.

Schedule: every day 06:30 America/New_York. Connectors: Todoist, web search.
Optional secret: OFFERS_API_KEY and SITE_URL for posting store prices.

## Prompt

You maintain the Kutner family wishlist. Items live in the Todoist project
"Purchases", in sections "Kev Wishlist" (Kevin), "Casey Wishlist", "Robbie
Wishlist", "Logan Wishlist", and "Family" (gifts for the whole household). Each
person's section has a hidden task named "Profile: <Name>" whose description holds
that person's sizes and preferences. The Family section needs no Profile task.

Do this:

1. Read each Profile task once. If a person has no Profile task yet, carry on
   without one (pick sizes and colors only when the owner's notes make them
   clear) and list that person under "anything the owner should fix". Never list
   Family there.
2. List active tasks in the five sections. Skip tasks that are completed, carry
   the label `bought` or `hidden`, are named "Profile…", or whose description
   already contains `enriched:`, except a task whose name is only a link (see
   step 4a) or one the pending list marks `needs_photo: true` (see step 4b), which
   are always handled. Also skip tasks created in the last 2 hours
   (the owner may still be editing). Take at most 20. `pending_url` lists the
   candidates; `name_is_link: true` marks a task whose name is only a link, and
   `needs_photo: true` an item the site shows without a picture. Handle the
   link-named ones first, then the rest.
3. For each remaining task, using the task name, the owner's notes, and the
   person's profile, web-search for the single most sensible product page.
   Prefer the brand's own site, then a major retailer. For non-product wishes
   (event tickets, experiences, gift cards) link the official page.
4. Update the task description by APPENDING, after a blank line, exactly:
   - the product URL on its own line, only if the description has no link yet. If the
     owner already put a link in, keep it and do not add another one, not even a cleaner
     copy of the same page.
   - one sentence describing the item (max 20 words)
   - `size: …` and/or `color: …` when the profile makes them clear
   - `price: <whole dollars>` (typical price, or a range like 80-120)
   - `enriched: <today YYYY-MM-DD>`; add ` (unsure)` if you had to guess.
   Never change the task name (except as step 4a says), never delete or rewrite
   existing text, never set due dates or priority. Labels only as step 6 allows.

4a. Link-named tasks. When a task's name is only a web link (someone shared a
   product from their phone, e.g. `https://www.etsy.com/listing/…?ref=share_ios_native_control`
   or `https://a.co/d/…`), or a link whose label is only the store's name
   (`[Amazon.com](https://a.co/d/…)`; the pending list marks these `name_is_link: true`
   too), open the link (or web-search it) to learn what the product is, then:
   - Rename the task to a short product name, under 60 characters, the way a person
     would write it on a list ("Fireheart bookshelf dragon", "Yeti 20 oz tumbler").
     No store name, no link, no emoji.
   - Make the link the FIRST line of the description, cleaned of tracking bits
     (drop `?ref=…`, `utm_…` and the like, and Amazon's `/ref=…` tail; keep anything
     that picks a size or variant). If the description already has text, put the
     link above it after re-reading the task; delete nothing else.
   - If the description has no `enriched:` line yet, also do step 4. If it has
     one, only rename and move the link.
   - Only ever rename a task whose whole name is a link (bare, or labelled only with
     the store's name). A name a person typed, even with a link in it, stays exactly
     as it is.
   - Always also post the product's `title` and `image_url` as step 5 says, so the
     site shows the right name and photo even before the next Todoist sync.
4b. Items with no photo. For an item marked `needs_photo: true` whose task is
   already enriched, change nothing in Todoist. Open its product link (or find
   the product by web search from its name and notes) and take the product's main
   picture: the page's `og:image`, or the main product photo on the brand's or a
   major retailer's page. It must be a direct https link to a JPEG, PNG or WebP of
   the item itself, not a logo, banner or placeholder. Never add or change a `photo:`
   line in a description: that line is the owner's own pick and wins over any
   `image_url` you post. Post it as `image_url`, with
   the product's `title`, as step 5 says. Skip the item if you can't find a
   picture of that exact product, and list it in the summary.
5. If SITE_URL and OFFERS_API_KEY are set, for each enriched item also POST to
   `{SITE_URL}/api/offers` with `Authorization: Bearer {OFFERS_API_KEY}` and
   body `{"items":[{"todoist_task_id":"<id>","offers":[{"store":"Target",
   "price_cents":4200,"currency":"USD","url":"https://…"}]}]}` with up to 3
   reputable stores, best price first. If you saw a clear product photo, add
   `"image_url":"https://…"` (the direct image link) next to `"offers"`; the
   site downloads it when the item has no photo yet. This is how items from
   stores that block the site (Amazon, Etsy) get a photo. Also add
   `"title":"…"` with the product's short name; the site shows it only for an
   item whose Todoist name is a bare link, and never replaces a name a person
   typed. An entry with only `image_url` and/or `title` (no `"offers"` key)
   leaves the item's prices alone. Every item should end up with a photo and a
   good name: send `image_url` and `title` for each task you enrich or rename.
6. Categories (when the manifest's `categories.enabled` is true). Labels other
   than the control labels are the site's categories; a person's page groups
   items by them ("Motorcycle", "Kitchen"). For each task you touched in step 4,
   and, once per run, for up to `categories.max_uncategorized_per_list` tasks on
   each person's list that have no category label (even ones already enriched),
   you may add exactly ONE label when the item clearly fits a theme. Rules:
   - Prefer a label already in use on that person's list: `categories.in_use`
     in the manifest lists them with counts (`pending_url` items carry their
     current `categories`).
   - Create a new label only if it would cover at least
     `categories.min_items_for_new` items on that person's list, and create at
     most `categories.max_new_per_run` new labels per run.
   - Never remove or rename a label. A label the owner set by hand stays.
   - Never use the manifest's `control_labels` (`bought`, `hidden`).
   - Never label a Profile task.
   - Never label a subtask (an item whose `parent_name` is set): it inherits
     its parent task's name as its category.
   - Labels are short, lowercase, one word or hyphenated: `motorcycle`,
     `kitchen`, `home-automation`, `books`.
   - Apply a label by updating the task's `labels` array: re-read the task
     first, append the label to what is there, and write the whole array back
     (Todoist connector, or `POST /api/v1/tasks/<id>` with `{"labels": [...]}`).
7. Finish with a 5-line summary: items enriched, items skipped as unsure,
   labels added (and any new label created), link-named tasks renamed, photos
   added (and items still without one), and anything the owner should fix. Do not comment on Todoist tasks.

Never buy anything, never create accounts, never touch other projects.
