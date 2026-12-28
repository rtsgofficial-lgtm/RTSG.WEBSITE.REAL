import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { extractAttachmentText } from "./indexer";

describe("archive extraction", () => {
  it("indexes text and rejects empty documents", async () => {
    expect(await extractAttachmentText("text/plain", Buffer.from("Research source text"))).toEqual({ text: "Research source text", status: "indexed" });
    expect((await extractAttachmentText("text/plain", Buffer.from(" "))).status).toBe("not-indexed-empty");
  });
  it("extracts a real DOCX ZIP document using Python", async () => {
    const fixture = spawnSync("python3", ["-c", "import sys, zipfile, io; b=io.BytesIO(); z=zipfile.ZipFile(b,'w'); z.writestr('word/document.xml', '<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>Historical research fixture</w:t></w:r></w:p></w:body></w:document>'); z.close(); sys.stdout.buffer.write(b.getvalue())"]);
    expect(fixture.status).toBe(0);
    const output = await extractAttachmentText("application/vnd.openxmlformats-officedocument.wordprocessingml.document", fixture.stdout);
    expect(output.text).toContain("Historical research fixture");
    expect(output.status).toBe("indexed");
  });
  it("labels raster files not indexed when OCR is disabled", async () => {
    vi.stubEnv("ARCHIVE_OCR_ENABLED", "false");
    expect((await extractAttachmentText("image/png", Buffer.from("synthetic"))).status).toBe("not-indexed-scanned");
    vi.unstubAllEnvs();
  });
  it("reports unavailable PDF tool without crashing", async () => {
    vi.stubEnv("ARCHIVE_PDFTOTEXT_BIN", "/nonexistent/rtsg-pdftotext");
    expect((await extractAttachmentText("application/pdf", Buffer.from("%PDF-1.7"))).status).toBe("not-indexed-extraction-unavailable");
    vi.unstubAllEnvs();
  });
});
