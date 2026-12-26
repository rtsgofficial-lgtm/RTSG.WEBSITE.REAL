CREATE TABLE `archive_directories` (`id` varchar(80) PRIMARY KEY, `parentId` varchar(80), `name` varchar(160) NOT NULL, `position` int NOT NULL DEFAULT 0, `archived` boolean NOT NULL DEFAULT false, INDEX `archive_parent` (`parentId`,`position`), FULLTEXT KEY `archive_directory_search` (`name`), FOREIGN KEY (`parentId`) REFERENCES `archive_directories` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_entries` (`id` int AUTO_INCREMENT PRIMARY KEY, `directoryId` varchar(80) NOT NULL, `authorId` int NOT NULL, `title` varchar(300) NOT NULL DEFAULT '', `body` mediumtext NOT NULL, `sourceAuthor` varchar(300) NOT NULL DEFAULT '', `publicationDate` varchar(40) NOT NULL DEFAULT '', `sourceUrl` text, `description` text, `language` varchar(80) NOT NULL DEFAULT '', `tags` json NOT NULL, `searchText` mediumtext NOT NULL, `pinned` boolean NOT NULL DEFAULT false, `archived` boolean NOT NULL DEFAULT false, `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, INDEX `archive_feed` (`directoryId`,`archived`,`pinned`,`createdAt`), FULLTEXT KEY `archive_search` (`searchText`), FOREIGN KEY (`directoryId`) REFERENCES `archive_directories` (`id`), FOREIGN KEY (`authorId`) REFERENCES `users` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_attachments` (`id` varchar(36) PRIMARY KEY, `entryId` int, `uploadedBy` int NOT NULL, `objectKey` varchar(255) NOT NULL UNIQUE, `filename` varchar(200) NOT NULL, `mime` varchar(120) NOT NULL, `bytes` int NOT NULL, `indexStatus` varchar(40) NOT NULL DEFAULT 'queued', `extractedText` mediumtext, `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX `archive_entry_files` (`entryId`), INDEX `archive_index_queue` (`indexStatus`), FOREIGN KEY (`entryId`) REFERENCES `archive_entries` (`id`), FOREIGN KEY (`uploadedBy`) REFERENCES `users` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_grants` (`userId` int PRIMARY KEY, `revoked` boolean NOT NULL DEFAULT false, `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (`userId`) REFERENCES `users` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_billing` (`userId` int PRIMARY KEY, `customerId` varchar(100) UNIQUE, `checkoutId` varchar(100), FOREIGN KEY (`userId`) REFERENCES `users` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_subscriptions` (`id` varchar(100) PRIMARY KEY, `userId` int NOT NULL, `status` varchar(40) NOT NULL, `paidUntil` timestamp NULL, `eventCreated` int NOT NULL DEFAULT 0, INDEX `archive_user_subscription` (`userId`,`paidUntil`), FOREIGN KEY (`userId`) REFERENCES `users` (`id`));
--> statement-breakpoint
CREATE TABLE `archive_audit` (`id` int AUTO_INCREMENT PRIMARY KEY, `actor` varchar(100) NOT NULL, `action` varchar(100) NOT NULL, `target` varchar(100) NOT NULL, `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX `archive_audit_time` (`createdAt`));
--> statement-breakpoint
CREATE TABLE `archive_rate_limits` (`key` varchar(100) PRIMARY KEY, `attempts` int NOT NULL DEFAULT 0, `windowStart` timestamp NOT NULL);
--> statement-breakpoint
INSERT INTO `site_settings` (`key`,`value`) VALUES ('archiveCodePolicy','{"enabled":false,"hash":""}') ON DUPLICATE KEY UPDATE `key`=`key`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('europe',NULL,'Europe & Post-USSR',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('european-union','europe','european-union',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('russia-tzarist','europe','russia-tzarist',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('russia-soviet','europe','russia-soviet',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('russia-modern','europe','russia-modern',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('germany','europe','germany',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('france','europe','france',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('britain','europe','britain',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('italy','europe','italy',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('communist-yugo','europe','communist-yugo',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('communist-albania','europe','communist-albania',9) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('balkans','europe','balkans',10) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('scandinavia','europe','scandinavia',11) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('west-asia-africa',NULL,'West Asia & Africa',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('iran','west-asia-africa','iran',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('iraq','west-asia-africa','iraq',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('syria','west-asia-africa','syria',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('turkey','west-asia-africa','turkey',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('egypt','west-asia-africa','egypt',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('afghanistan','west-asia-africa','afghanistan',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('azerbaijan-armenia','west-asia-africa','azerbaijan-armenia',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('israel-palestine','west-asia-africa','israel-palestine',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('ethiopia-eritrea','west-asia-africa','ethiopia-eritrea',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('burkina-faso','west-asia-africa','burkina-faso',9) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('south-africa','west-asia-africa','south-africa',10) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('niger','west-asia-africa','niger',11) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('lebanon','west-asia-africa','lebanon',12) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('saudi-arabia-gcc','west-asia-africa','saudi-arabia-gcc',13) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('libya','west-asia-africa','libya',14) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('east-asia-oceania',NULL,'East Asia & Oceania',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('china-communist','east-asia-oceania','china-communist',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('china-other','east-asia-oceania','china-other',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('korea-north','east-asia-oceania','korea-north',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('korea-south','east-asia-oceania','korea-south',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('kampuchea','east-asia-oceania','kampuchea',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('japan','east-asia-oceania','japan',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('australia','east-asia-oceania','australia',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('philippines','east-asia-oceania','philippines',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('saudi-arabia','east-asia-oceania','saudi-arabia',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('subcontinent-pk-bd-in','east-asia-oceania','subcontinent-pk-bd-in',9) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('vietnam','east-asia-oceania','vietnam',10) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('americas',NULL,'Americas',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('america','americas','america',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('canada','americas','canada',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('argentina','americas','argentina',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('venezuela','americas','venezuela',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('brazil','americas','brazil',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('cuba','americas','cuba',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('haiti','americas','haiti',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('trump-second-term','americas','trump-second-term',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('mexico','americas','mexico',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('theory-philosophy',NULL,'Theory & Philosophy',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('theory','theory-philosophy','theory',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('philosophy','theory-philosophy','philosophy',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('documents','theory-philosophy','documents',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('publications','theory-philosophy','publications',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('labortime','theory-philosophy','labortime',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('fascism','theory-philosophy','fascism',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('anti-left','theory-philosophy','anti-left',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('anti-west','theory-philosophy','anti-west',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('anti-wignat','theory-philosophy','anti-wignat',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('anarchism','theory-philosophy','anarchism',9) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('left-communism','theory-philosophy','left-communism',10) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('schizo','theory-philosophy','schizo',11) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('religion','theory-philosophy','religion',12) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('persons','theory-philosophy','persons',13) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('media-tools',NULL,'Media & Online Tools',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('media','media-tools','media',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('online-tools','media-tools','online-tools',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('propaganda-watch','media-tools','propaganda-watch',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('news-feed-sources','media-tools','news-feed-sources',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('useful-sites-blogs','media-tools','useful-sites-blogs',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('topics',NULL,'Topics',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('smo','topics','smo',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('wlf','topics','wlf',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('mrp','topics','mrp',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('covid-19','topics','covid-19',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('lend-lease','topics','lend-lease',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('multipolarity','topics','multipolarity',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('ngos','topics','ngos',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('science',NULL,'Science',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('economics','science','economics',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('biology','science','biology',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('energy','science','energy',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('military','science','military',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('technology-ai','science','technology-ai',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('climate','science','climate',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('space','science','space',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('miscellaneous',NULL,'Miscellaneous',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('other-misc','miscellaneous','other-misc',0) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('other-countries','miscellaneous','other-countries',1) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('pre-modern','miscellaneous','pre-modern',2) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('martial-arts','miscellaneous','martial-arts',3) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('urban-design','miscellaneous','urban-design',4) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('mathematics','miscellaneous','mathematics',5) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('fantasy','miscellaneous','fantasy',6) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('targets','miscellaneous','targets',7) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('music','miscellaneous','music',8) ON DUPLICATE KEY UPDATE `id`=`id`;
--> statement-breakpoint
INSERT INTO `archive_directories` (`id`,`parentId`,`name`,`position`) VALUES ('sort','miscellaneous','sort',9) ON DUPLICATE KEY UPDATE `id`=`id`;
