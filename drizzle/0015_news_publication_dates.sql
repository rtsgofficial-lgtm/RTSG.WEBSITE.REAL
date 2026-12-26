-- Keep this migration replay-safe: the production news schema can be upgraded
-- independently while the older, intentionally paused archive migration awaits release.
SET @rtsg_news_publish_date_ddl = IF(
  EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'news_articles' AND COLUMN_NAME = 'publishedAt'
  ),
  'SELECT 1',
  'ALTER TABLE `news_articles` ADD `publishedAt` timestamp NULL'
);
--> statement-breakpoint
PREPARE rtsg_news_publish_date_stmt FROM @rtsg_news_publish_date_ddl;
--> statement-breakpoint
EXECUTE rtsg_news_publish_date_stmt;
--> statement-breakpoint
DEALLOCATE PREPARE rtsg_news_publish_date_stmt;
--> statement-breakpoint
UPDATE `news_articles` SET `publishedAt` = `createdAt`, `updatedAt` = `updatedAt` WHERE `status` = 'published' AND `isPublished` = true AND `publishedAt` IS NULL;
