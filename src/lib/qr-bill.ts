// QR-Rechnung (Schweiz): SPC-Payload (Swiss Implementation Guidelines QR-bill v2.3),
// QRR-Referenz (27 Ziffern, Modulo-10-Rekursiv-Prüfziffer), strukturierte Adressen (Typ S).

const MAX_CHARS = 997;
const QRR_TABLE = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5];
// Latin character set allowed by the guidelines (Basic Latin + Latin-1 + Latin Extended-A + €)
const ALLOWED = /^[\x20-\x7e -ÿŒœŠšŽžŸŞșȚț€]*$/;

export class QrBillError extends Error {}

export type QrBillAddress = { name: string; street: string; building: string; postcode: string; town: string; country: string };

export type QrBillInput = {
  creditor: QrBillAddress;
  iban: string;
  amount: number | null; // null/0 → keine Betragszeile
  currency?: string;
  reference: string; // 26 oder 27 Ziffern (Prüfziffer optional)
  message?: string;
};

export function compactIban(iban: string): string {
  return iban.replace(/\s+/g, "").toUpperCase();
}

function ibanOk(iban: string): boolean {
  const s = compactIban(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

export function isSwissIban(iban: string): boolean {
  const s = compactIban(iban);
  return s.length === 21 && (s.startsWith("CH") || s.startsWith("LI")) && ibanOk(s);
}

/** QR-IBAN: CH/LI IBAN mit Institutions-ID (Positionen 5-9) in 30000-31999. */
export function isQrIban(iban: string): boolean {
  const s = compactIban(iban);
  return isSwissIban(s) && /^\d{5}$/.test(s.slice(4, 9)) && Number(s.slice(4, 9)) >= 30000 && Number(s.slice(4, 9)) <= 31999;
}

export function qrrCheckDigit(body26: string): string {
  let carry = 0;
  for (const ch of body26) carry = QRR_TABLE[(carry + Number(ch)) % 10];
  return String((10 - carry) % 10);
}

/** Aus 1–26 Ziffern eine 27-stellige QRR-Referenz aufbauen (Prüfziffer selbst berechnet). */
export function qrrReference(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits || digits.length > 26 || Number(digits) === 0) {
    throw new QrBillError("QR-Referenz braucht 1–26 Ziffern (nicht alle Nullen)");
  }
  const body = digits.padStart(26, "0");
  return body + qrrCheckDigit(body);
}

export function qrrValid(ref: string): boolean {
  return ref.length === 27 && /^\d{27}$/.test(ref) && Number(ref) !== 0 && qrrCheckDigit(ref.slice(0, 26)) === ref[26];
}

/** Normalisiert eine Eingabe (26 zufällige Ziffern oder 27 inkl. Prüfziffer) auf 27 Ziffern; wirft bei ungültiger Referenz. */
export function normalizeQrReference(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 27 && qrrValid(digits)) return digits;
  if (digits.length === 26) return qrrReference(digits);
  // 27 Ziffern ohne gültige Prüfziffer: Prüfziffer ggf. fehlerhaft → 26 nehmen
  if (digits.length === 27) {
    const body = digits.slice(0, 26);
    return qrrReference(body);
  }
  throw new QrBillError("QR-Referenz muss 26 oder 27 Ziffern haben");
}

type ParsedSwiss = { postcode: string; town: string; country: string; street: string; building: string };

/** Best-effort-Zerlegung einer Schweiz/Liechtenstein-Anschrift (letzte Zeile "PLZ Ort", darüber Straße + Nummer). */
export function parseSwissAddress(name: string, address: string | null | undefined): QrBillAddress | null {
  const lines = (address ?? "").split(/\r?\n|,\s*/).map((l) => l.trim()).filter(Boolean);
  const trimmedName = name.trim().replace(/\s+/g, " ");
  if (!trimmedName || !lines.length) return null;
  const m = /^(?:(CH|LI)[- ])?(\d{4})\s+(.+)$/.exec(lines[lines.length - 1]);
  if (!m) return null;
  const country = m[1] ?? (Number(m[2]) >= 9485 && Number(m[2]) <= 9498 ? "LI" : "CH");
  let street = "";
  let building = "";
  if (lines.length >= 2) {
    const s = lines[lines.length - 2];
    const sm = /^(.*?\D)\s+(\d+\s?[A-Za-z]?(?:[/-]\d+[A-Za-z]?)?)$/.exec(s);
    if (sm) {
      street = sm[1].trim();
      building = sm[2].replace(/\s/g, "");
    } else {
      street = s;
    }
  }
  return {
    name: trimmedName.slice(0, 70),
    street: street.slice(0, 70),
    building: building.slice(0, 16),
    postcode: m[2],
    town: m[3].slice(0, 35),
    country,
  };
}

function checkAddress(a: QrBillAddress, role: string) {
  const limits = { name: 70, street: 70, building: 16, postcode: 16, town: 35 };
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const v = a[key];
    if (v.length > limits[key] || !ALLOWED.test(v)) throw new QrBillError(`${role} ${key} zu lang oder nicht im QR-Zeichensatz`);
  }
  if (!a.name || !a.postcode || !a.town) throw new QrBillError(`${role} Name, PLZ und Ort fehlen`);
  if (!/^[A-Z]{2}$/.test(a.country)) throw new QrBillError(`${role} Land muss ISO-Ländercode sein`);
}

export function buildQrPayload(opts: QrBillInput): string {
  const iban = compactIban(opts.iban);
  if (!isSwissIban(iban)) throw new QrBillError("Konto muss eine gültige CH/LI-IBAN sein");
  const currency = (opts.currency ?? "CHF").toUpperCase();
  if (currency !== "CHF" && currency !== "EUR") throw new QrBillError("Währung muss CHF oder EUR sein");
  checkAddress(opts.creditor, "Kreditor");
  if (!isQrIban(iban)) throw new QrBillError("QRR erfordert eine QR-IBAN (Institutions-ID 30000–31999)");
  const reference = opts.reference.replace(/\s/g, "").toUpperCase();
  if (!qrrValid(reference)) throw new QrBillError("QRR braucht eine gültige 27-stellige QR-Referenz");
  let amt = "";
  if (opts.amount !== null && opts.amount !== undefined && Number.isFinite(opts.amount)) {
    const q = Math.round(opts.amount * 100) / 100;
    if (q < 0.01 || q > 999_999_999.99) throw new QrBillError("Betrag außerhalb 0.01–999999999.99");
    amt = q.toFixed(2);
  }
  const message = (opts.message ?? "").replace(/\s+/g, " ").trim();
  if (message.length > 140 || !ALLOWED.test(message)) throw new QrBillError("Verwendungszweck zu lang oder ungültig");
  const fields = [
    "SPC",
    "0200",
    "1",
    iban,
    "S",
    opts.creditor.name,
    opts.creditor.street,
    opts.creditor.building,
    opts.creditor.postcode,
    opts.creditor.town,
    opts.creditor.country,
    ...Array(7).fill(""), // ultimate creditor: reserviert, muss leer bleiben
    amt,
    currency,
    ...Array(7).fill(""), // debtor: nicht befüllt
    "QRR",
    reference,
    message,
    "EPD",
  ];
  const payload = fields.join("\r\n");
  if (payload.length > MAX_CHARS) throw new QrBillError("Nutzlast über 997 Zeichen");
  return payload;
}

/** Baut die QR-Bild-Buffers; `qrcode` wird dynamisch importiert. */
export async function qrImageBuffer(payload: string, width = 512): Promise<Buffer> {
  const qrcode = await import("qrcode");
  return qrcode.toBuffer(payload, { type: "png", width, errorCorrectionLevel: "M" });
}
