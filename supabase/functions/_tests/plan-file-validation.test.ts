import { inspectPlanFile } from "../_shared/plan-file-validation.ts";
import jpeg from "npm:jpeg-js@0.4.4";

Deno.test("structurally parses a bounded synthetic PDF and its real page count", async () => {
  const bytes = await Deno.readFile("public/plans-corpus/deux-niveaux.pdf");
  const accepted = await inspectPlanFile(
    bytes,
    "application/pdf",
    2,
    1_000_000,
  );
  if (!accepted.valid || accepted.pageCount !== 2) {
    throw new Error(`Unexpected PDF result: ${JSON.stringify(accepted)}`);
  }
  const limited = await inspectPlanFile(bytes, "application/pdf", 1, 1_000_000);
  if (limited.valid || limited.reasonCode !== "PAGE_LIMIT") {
    throw new Error(`Page limit was not enforced: ${JSON.stringify(limited)}`);
  }
});

Deno.test("fully decodes bounded PNG and JPEG images", async () => {
  const png = await Deno.readFile("public/plans-corpus/atelier-scan.png");
  const pngResult = await inspectPlanFile(png, "image/png", 1, 1_000_000);
  if (!pngResult.valid || pngResult.width !== 600 || pngResult.height !== 400) {
    throw new Error(`Unexpected PNG result: ${JSON.stringify(pngResult)}`);
  }
  const raw = {
    width: 3,
    height: 2,
    data: new Uint8Array(3 * 2 * 4).fill(255),
  };
  const jpegBytes = jpeg.encode(raw, 90).data;
  const jpegResult = await inspectPlanFile(
    jpegBytes,
    "image/jpeg",
    1,
    1_000_000,
  );
  if (!jpegResult.valid || jpegResult.width !== 3 || jpegResult.height !== 2) {
    throw new Error(`Unexpected JPEG result: ${JSON.stringify(jpegResult)}`);
  }
});

Deno.test("keeps malformed files out of the validated state", async () => {
  const invalid = await inspectPlanFile(
    new TextEncoder().encode("%PDF-truncated"),
    "application/pdf",
    10,
    1_000_000,
  );
  if (invalid.valid || invalid.reasonCode !== "INVALID_STRUCTURE") {
    throw new Error(`Malformed PDF was accepted: ${JSON.stringify(invalid)}`);
  }
});

Deno.test("detects PDF names across lexical chunks with the original boundary and priority", async () => {
  const acrossBoundary = (sample: string) => {
    const bytes = new Uint8Array(70_000).fill(32);
    const encode = new TextEncoder();
    bytes.set(encode.encode("%PDF-1.4"), 0);
    bytes.set(encode.encode(sample), 65_533);
    return inspectPlanFile(bytes, "application/pdf", 10, 100_000);
  };
  const attachment = await acrossBoundary("/EmbeddedFile");
  const active = await acrossBoundary("/EmbeddedFile /OpenAction");
  const longerName = await acrossBoundary("/OpenActionLabel");
  if (
    attachment.reasonCode !== "ATTACHMENTS" ||
    active.reasonCode !== "ACTIVE_CONTENT" ||
    longerName.reasonCode !== "INVALID_STRUCTURE"
  ) throw new Error("Unexpected PDF name or boundary handling");
});
