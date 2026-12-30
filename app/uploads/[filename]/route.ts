import { NextResponse } from "next/server";
import { loadImage } from "@/lib/supabase";

export const runtime = "nodejs";

const imageTypes: Record<string, string> = {
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;
  const extension = /^[a-f0-9-]+\.(png|jpe?g|gif|webp)$/i.exec(filename)?.[1];
  if (!extension) return new NextResponse(null, { status: 404 });

  try {
    const image = await loadImage(filename);
    if (!image) return new NextResponse(null, { status: 404 });

    return new NextResponse(image.body, {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": imageTypes[extension.toLowerCase()],
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Falha ao carregar imagem enviada:", error);
    return NextResponse.json(
      { error: "Não foi possível carregar a imagem." },
      { status: 500 },
    );
  }
}
