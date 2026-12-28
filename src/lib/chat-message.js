const MAX_NAME_LENGTH = 24;
const MAX_TEXT_LENGTH = 2000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const DATA_URL_PREFIX = /^data:image\/(png|jpeg|gif|webp);base64,/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function hasMatchingImageSignature(image, mimeType) {
  if (mimeType === "png") {
    return image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === "jpeg") {
    return image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;
  }
  if (mimeType === "gif") {
    return image.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/) !== null;
  }
  return (
    mimeType === "webp" &&
    image.length >= 12 &&
    image.subarray(0, 4).toString("ascii") === "RIFF" &&
    image.subarray(8, 12).toString("ascii") === "WEBP"
  );
}

function validateImage(value) {
  if (typeof value !== "string") return null;
  const match = value.match(DATA_URL_PREFIX);
  if (!match) return null;

  const base64 = value.slice(match[0].length);
  if (!base64 || base64.length > MAX_BASE64_LENGTH || !BASE64_PATTERN.test(base64)) {
    return null;
  }

  const image = Buffer.from(base64, "base64");
  if (image.length > MAX_IMAGE_BYTES || !hasMatchingImageSignature(image, match[1])) {
    return null;
  }
  return value;
}

function validateMessage(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;

  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  const image = payload.image == null ? null : validateImage(payload.image);

  if (
    !name ||
    name.length > MAX_NAME_LENGTH ||
    text.length > MAX_TEXT_LENGTH ||
    (!text && !image) ||
    (payload.image != null && !image)
  ) {
    return null;
  }

  return { name, text, image };
}

export { validateMessage };
