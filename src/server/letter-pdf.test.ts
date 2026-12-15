import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { parseSwissAddress } from "@/lib/qr-bill";

vi.mock("server-only", () => ({}));
const { letterPdf } = await import("./letter-pdf");

const TEST_QR_IBAN = "CH2331386000000000006";
const TEST_QR_REF = "123456789012345678901234567";

describe("letterPdf mit formatiertem Text (#67)", () => {
  it("rendert HTML-Brieftext (fett, kursiv, Liste) zu einer gültigen PDF-Seite", async () => {
    const pdf = await letterPdf({
      sender: { name: "Verwaltung", lines: ["Hauptstr. 1", "10115 Berlin"] },
      recipient: ["Max Mieter", "Nebenstr. 2", "10115 Berlin"],
      place: "Berlin",
      date: "15.10.2026",
      subject: "Test",
      body: "<p>Hallo <strong>fett</strong> <em>kursiv</em> <u>unter</u></p><ul><li><p>eins</p></li><li><p>zwei</p></li></ul>",
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("rendert QR-Rechnung-Block bei konfiguriertem qrBill", async () => {
    const creditor = parseSwissAddress("Verwaltung GmbH", "Bachtelstrasse 5\n8001 Z\u00fcrich")!;
    const pdf = await letterPdf({
      sender: { name: "Verwaltung GmbH", lines: ["Bachtelstrasse 5", "8001 Z\u00fcrich"] },
      recipient: ["Max Mieter", "Nebenstr. 2", "8001 Z\u00fcrich"],
      place: "Z\u00fcrich",
      date: "15.10.2026",
      subject: "Test",
      body: "<p>Hallo</p>",
      qrBill: { creditor, iban: TEST_QR_IBAN, amount: 1234.5, reference: TEST_QR_REF, currency: "CHF" },
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("rendert ohne QR-Block, wenn die Konfiguration unvollständig ist", async () => {
    const pdf = await letterPdf({
      sender: { name: "Verwaltung GmbH", lines: ["Bachtelstrasse 5", "8001 Z\u00fcrich"] },
      recipient: [],
      place: "Z\u00fcrich",
      date: "15.10.2026",
      subject: "Test",
      body: "<p>Hallo</p>",
      qrBill: { creditor: parseSwissAddress("Verwaltung GmbH", "Bachtelstrasse 5\n8001 Z\u00fcrich")!, iban: "DE89370400440532013000", amount: null, reference: TEST_QR_REF, currency: "CHF" },
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
