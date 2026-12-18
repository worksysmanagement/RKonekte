import { describe, expect, it } from "vitest";
import { degrees, PDFDocument } from "pdf-lib";
import { brandUploadedPdf, stampSignatureOnPdf } from "@/lib/utils/stamp-pdf";

const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJgg==";

describe("En-tête des PDF à signer", () => {
  it.each([0, 90, 180, 270])("réserve une seule marge après signature à %i°", async angle => {
    const pdf = await PDFDocument.create();
    const first = pdf.addPage([600, 800]);
    first.setRotation(degrees(angle));
    first.drawText("Document");
    pdf.addPage([600, 800]);

    const branded = await brandUploadedPdf(await pdf.saveAsBase64({ dataUri: true }), logo);
    const signed = await stampSignatureOnPdf({
      pdfDataUrlOrBytes: branded, companyLogo: logo, signatureDataUrl: logo, signerName: "Test",
    });
    const result = await PDFDocument.load(signed);
    expect(result.getPageCount()).toBe(2);
    expect(result.getPage(0).getSize()).toEqual(angle % 180
      ? { width: 656, height: 800 }
      : { width: 600, height: 856 });
    expect(result.getPage(1).getSize()).toEqual({ width: 600, height: 800 });
    expect(result.getKeywords()).toContain("RKCompanyLogo");
  });
});
