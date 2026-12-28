CREATE TABLE `archive_copy_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`entryId` int NOT NULL,
	`entryTitle` varchar(300) NOT NULL,
	`directoryName` varchar(160) NOT NULL,
	`userId` int NOT NULL,
	`requesterName` text,
	`requesterEmail` varchar(320),
	`requestedAt` timestamp NOT NULL DEFAULT (now()),
	`pending` boolean DEFAULT true,
	`handledAt` timestamp,
	`handledBy` varchar(100),
	CONSTRAINT `archive_copy_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `archive_copy_request_pending_uq` UNIQUE(`entryId`,`userId`,`pending`),
	CONSTRAINT `archive_copy_requests_entryId_archive_entries_id_fk` FOREIGN KEY (`entryId`) REFERENCES `archive_entries`(`id`) ON DELETE no action ON UPDATE no action,
	INDEX `archive_copy_request_inbox_idx` (`pending`,`requestedAt`,`id`),
	INDEX `archive_copy_request_time_idx` (`requestedAt`,`id`)
);
