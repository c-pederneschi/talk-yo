import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const imageTypes: Record<string, string> = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;
  if (!/^[a-f0-9-]+\.(png|jpe?g|gif|webp)$/i.test(filename)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const image = await readFile(
      path.join(process.cwd(), "public", "uploads", filename),
    );
    const contentType = imageTypes[path.extname(filename).toLowerCase()];

    return new NextResponse(new Uint8Array(image), {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Length": String(image.length),
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return new NextResponse(null, { status: 404 });
    }

    console.error("Falha ao carregar imagem enviada:", error);
    return NextResponse.json(
      { error: "Não foi possível carregar a imagem." },
      { status: 500 },
    );
  }
}
