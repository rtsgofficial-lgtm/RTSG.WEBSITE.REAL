CREATE TABLE IF NOT EXISTS `news_comments` (
  `id` int AUTO_INCREMENT NOT NULL,
  `articleId` int NOT NULL,
  `authorId` int NOT NULL,
  `content` text NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT (now()),
  CONSTRAINT `news_comments_id` PRIMARY KEY(`id`),
  CONSTRAINT `news_comments_articleId_news_articles_id_fk` FOREIGN KEY (`articleId`) REFERENCES `news_articles`(`id`) ON DELETE cascade ON UPDATE no action,
  INDEX `news_comments_article_created_idx` (`articleId`, `createdAt`, `id`),
  INDEX `news_comments_author_idx` (`authorId`)
);
