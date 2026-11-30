-- Todoist task comments, shown on the item as extra notes (README "Comments").
CREATE TABLE item_comments (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
	todoist_comment_id TEXT NOT NULL UNIQUE,
	content TEXT NOT NULL,
	posted_at TEXT NOT NULL
);
CREATE INDEX item_comments_item ON item_comments(item_id);
