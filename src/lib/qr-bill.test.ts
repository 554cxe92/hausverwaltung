import { describe, it, expect } from "vitest";
import {
  QrBillError,
  buildQrPayload,
  normalizeQrReference,
  parseSwissAddress,
  qrrCheckDigit,
  qrrValid,
  isSwissIban,
  isQrIban,
} from "./qr-bill";

// Valide Test-QR-IBAN (CH, Institutions-ID 31386 = QR-IBAN) und gültige 27-stellige QRR-Referenz
const TEST_IBAN = "CH2331386000000000006";
const TEST_REF = "123456789012345678901234567";

describe("qr-bill", () => {
  it("validiert Pascal-IBANs und erkennt QR-IBANs", () => {
    expect(isSwissIban(TEST_IBAN)).toBe(true);
    expect(isQrIban(TEST_IBAN)).toBe(true);
    expect(isQrIban("CH5800791123000889012")).toBe(false); // keine QR-Institutions-ID
    expect(isSwissIban("DE89370400440532013000")).toBe(false); // nicht CH/LI
  });

  it("berechnet die QRR-Prüfziffer (Modulo-10-Rekursiv)", () => {
    const body = "12345678901234567890123456";
    expect(qrrCheckDigit(body)).toBe("7");
    expect(qrrValid(TEST_REF)).toBe(true);
    expect(qrrValid("123456789012345678901234560")).toBe(false); // ungültige Prüfziffer
  });

  it("normalisiert 26- oder 27-stellige Referenzen", () => {
    expect(normalizeQrReference("12345678901234567890123456")).toBe(TEST_REF); // 26 → Prüfziffer
    expect(normalizeQrReference(TEST_REF)).toBe(TEST_REF); // 27, gültig
    expect(normalizeQrReference("12345678901234567890123456 ")).toBe(TEST_REF);
    expect(() => normalizeQrReference("123")).toThrow(QrBillError);
  });

  it("Zerlegt eine Adresszeile best-effort strukturiert", () => {
    const a = parseSwissAddress("Verwaltung Bachtelstrasse 5", "Bachtelstrasse 5\n8001 Zürich");
    expect(a).not.toBeNull();
    expect(a!.postcode).toBe("8001");
    expect(a!.town).toBe("Zürich");
    expect(a!.country).toBe("CH");
    expect(a!.name).toBe("Verwaltung Bachtelstrasse 5");
    expect(a!.street).toBe("Bachtelstrasse");
    expect(a!.building).toBe("5");
  });

  it("baut einen validen SPC-Payload mit QRR", () => {
    const creditor = parseSwissAddress("Hausverwaltung GmbH", "Bachtelstrasse 5\n8001 Zürich")!;
    const payload = buildQrPayload({
      creditor,
      iban: TEST_IBAN,
      amount: 1234.5,
      currency: "CHF",
      reference: TEST_REF,
      message: "Betriebskosten 2026",
    });
    const lines = payload.split("\r\n");
    expect(lines[0]).toBe("SPC");
    expect(lines[1]).toBe("0200");
    expect(lines[2]).toBe("1");
    expect(lines[3]).toBe(TEST_IBAN);
    expect(lines[4]).toBe("S");
    expect(lines[5]).toBe("Hausverwaltung GmbH");
    expect(lines[10]).toBe("CH");
    expect(lines[18]).toBe("1234.50");
    expect(lines[19]).toBe("CHF");
    expect(lines[27]).toBe("QRR");
    expect(lines[28]).toBe(TEST_REF);
    expect(lines[30]).toBe("EPD");
    // die 31 Zeilen müssen knacken
    expect(lines).toHaveLength(31);
  });

  it("wirft bei ungültigem QRR-Konto", () => {
    const creditor = parseSwissAddress("Hausverwaltung GmbH", "Bachtelstrasse 5\n8001 Zürich")!;
    expect(() =>
      buildQrPayload({ creditor, iban: "DE89370400440532013000", amount: 1, currency: "CHF", reference: TEST_REF }),
    ).toThrow(QrBillError);
    expect(() =>
      buildQrPayload({ creditor, iban: TEST_IBAN, amount: 1, currency: "CHF", reference: "123" }),
    ).toThrow(QrBillError);
  });

  it("lässt den Betrag weg bei fehlendem/null Betrag", () => {
    const creditor = parseSwissAddress("Hausverwaltung GmbH", "Bachtelstrasse 5\n8001 Zürich")!;
    const payload = buildQrPayload({ creditor, iban: TEST_IBAN, amount: null, currency: "CHF", reference: TEST_REF });
    const lines = payload.split("\r\n");
    expect(lines[18]).toBe("");
    expect(lines).toHaveLength(31);
  });
});
