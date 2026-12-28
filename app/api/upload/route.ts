import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const maxFileSize = 5 * 1024 * 1024;
const imageFormats = [
  {
    mime: "image/png",
    extension: "png",
    signature: (bytes: Buffer) =>
      bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  {
    mime: "image/jpeg",
    extension: "jpg",
    signature: (bytes: Buffer) =>
      bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  {
    mime: "image/gif",
    extension: "gif",
    signature: (bytes: Buffer) =>
      bytes.subarray(0, 3).toString("ascii") === "GIF",
  },
  {
    mime: "image/webp",
    extension: "webp",
    signature: (bytes: Buffer) =>
      bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP",
  },
];

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Não foi possível ler o arquivo." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Selecione uma imagem." }, { status: 400 });
  }

  if (file.size > maxFileSize) {
    return NextResponse.json(
      { error: "A imagem deve ter no máximo 5 MB." },
      { status: 413 },
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const format = imageFormats.find(
    (candidate) => candidate.mime === file.type && candidate.signature(bytes),
  );

  if (!format) {
    return NextResponse.json(
      { error: "Use uma imagem PNG, JPG, GIF ou WebP válida." },
      { status: 415 },
    );
  }

  const directory = path.join(process.cwd(), "public", "uploads");
  await mkdir(directory, { recursive: true });
  const filename = `${randomUUID()}.${format.extension}`;

  try {
    await writeFile(path.join(directory, filename), bytes, { flag: "wx" });
  } catch (error) {
    console.error("Falha ao salvar imagem enviada:", error);
    return NextResponse.json(
      { error: "Não foi possível salvar a imagem. Tente novamente." },
      { status: 500 },
    );
  }

  return NextResponse.json({ imageUrl: `/uploads/${filename}` });
}
