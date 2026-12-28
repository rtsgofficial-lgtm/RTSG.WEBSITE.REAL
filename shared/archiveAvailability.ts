// Production remains locked until an explicit release. For a local-only preview,
// set both ARCHIVE_LOCAL_PREVIEW and VITE_ARCHIVE_LOCAL_PREVIEW to true in dev.
export const ARCHIVE_RELEASE_APPROVED = true;
const serverPreview = typeof process !== "undefined" &&
  process.env.NODE_ENV === "development" &&
  process.env.ARCHIVE_LOCAL_PREVIEW === "true";
const clientPreview = import.meta.env?.DEV === true &&
  import.meta.env?.VITE_ARCHIVE_LOCAL_PREVIEW === "true";
export const ARCHIVE_UNDER_CONSTRUCTION = !ARCHIVE_RELEASE_APPROVED && !(serverPreview || clientPreview);
