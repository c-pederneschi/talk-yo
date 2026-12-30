const maxSide = 1920;
const keepOriginalBelow = 1024 * 1024;
const webFormats = ["image/png", "image/jpeg", "image/webp"];

function decodeImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("Não foi possível abrir essa imagem. Tente uma foto em JPG ou PNG."));
    image.src = url;
  });
}

/**
 * Fotos de celular passam fácil do limite de envio e podem vir em HEIC. Reduz e
 * converte para JPG no próprio aparelho; GIFs seguem intactos para não parar a animação.
 */
export async function prepareImage(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  if (webFormats.includes(file.type) && file.size <= keepOriginalBelow) return file;

  const url = URL.createObjectURL(file);
  try {
    const image = await decodeImage(url);
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff"; // JPG não tem transparência.
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    canvas.width = canvas.height = 0; // Libera a memória na hora no Safari.
    return result ?? file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
