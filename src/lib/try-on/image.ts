/** Ảnh khách chỉ để render thử đồ. Cấm dùng các byte này để train model. */

const JPEG = "image/jpeg";
const PNG = "image/png";
const WEBP = "image/webp";

export type ImageMime = typeof JPEG | typeof PNG | typeof WEBP;

export function sniffImage(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return JPEG;
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return PNG;
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return WEBP;
  }
  return null;
}

function concat(parts: Uint8Array[]) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function stripJpeg(bytes: Uint8Array) {
  const parts: Uint8Array[] = [bytes.slice(0, 2)];
  let i = 2;
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker === 0xd9) {
      parts.push(bytes.slice(i, i + 2));
      break;
    }
    if (marker === 0xda) {
      parts.push(bytes.slice(i));
      break;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(bytes.slice(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) break;
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2 || i + 2 + length > bytes.length) break;
    const drop = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!drop) parts.push(bytes.slice(i, i + 2 + length));
    i += 2 + length;
  }
  return concat(parts);
}

const PNG_DROP = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

function stripPng(bytes: Uint8Array) {
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let i = 8;
  while (i + 8 <= bytes.length) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + i, 4).getUint32(0);
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    const end = i + 12 + length;
    if (end > bytes.length) break;
    if (!PNG_DROP.has(type)) parts.push(bytes.slice(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return concat(parts);
}

function stripWebp(bytes: Uint8Array) {
  const parts: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= bytes.length) {
    const type = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
    const size = bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24);
    const padded = size + (size % 2);
    const end = i + 8 + padded;
    if (end > bytes.length) break;
    if (type !== "EXIF") parts.push(bytes.slice(i, end));
    i = end;
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.slice(0, 4), 0);
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(bytes.slice(8, 12), 8);
  out.set(body, 12);
  return out;
}

export function prepareCustomerImage(bytes: Uint8Array, maxBytes: number) {
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    return { ok: false as const, error: "Ảnh vượt quá dung lượng cho phép." };
  }
  const mime = sniffImage(bytes);
  if (!mime) return { ok: false as const, error: "Chỉ nhận ảnh JPEG, PNG hoặc WebP." };
  const cleaned = mime === JPEG ? stripJpeg(bytes) : mime === PNG ? stripPng(bytes) : stripWebp(bytes);
  const still = sniffImage(cleaned);
  if (!still) return { ok: false as const, error: "Không đọc được ảnh sau khi bỏ dữ liệu máy ảnh." };
  return { ok: true as const, mime, bytes: cleaned };
}

export function containsExifMarker(bytes: Uint8Array) {
  for (let i = 0; i + 4 <= bytes.length; i += 1) {
    if (bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66) return true;
  }
  return false;
}
