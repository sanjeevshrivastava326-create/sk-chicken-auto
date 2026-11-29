import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { jpegToPdf } from "../../src/lib/book/pdf-image";

describe("bill PDF", () => {
  it("wraps a JPEG in a valid one-page PDF sized to the picture", async () => {
    const jpeg = new Uint8Array(
      await sharp({ create: { width: 200, height: 400, channels: 3, background: "#b4482f" } })
        .jpeg()
        .toBuffer(),
    );
    const pdf = jpegToPdf(jpeg, 200, 400);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // Page is A4-wide and keeps the picture's shape (1:2).
    expect(text).toContain("/MediaBox [0 0 595.28 1190.56]");
    expect(text).toContain(`/Width 200 /Height 400`);
    expect(text).toContain(`/Length ${jpeg.length}`);
    // The cross-reference table points at each object exactly.
    const startxref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((o, i) => expect(text.slice(o, o + 7)).toBe(`${i + 1} 0 obj`));
  });
});
