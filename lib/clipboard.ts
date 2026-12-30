/**
 * Imagem de um "colar", ou null quando o conteúdo é texto. Word e planilhas mandam
 * também uma foto do trecho copiado, e nesse caso a pessoa espera colar o texto.
 */
export function pastedImage(data: DataTransfer): File | null {
  const image = [...data.files].find((file) => file.type.startsWith("image/"));
  if (!image) return null;
  const text = data.getData("text/plain").trim();
  const isAddress = /^[a-z][a-z\d+.-]*:\S+$/i.test(text);
  return text && !isAddress && data.getData("text/html") ? null : image;
}

/** Para celulares, onde o "colar" do sistema não aceita imagem em campos de texto. */
export async function readClipboardImage(): Promise<File | null> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((candidate) => candidate.startsWith("image/"));
    if (type) return new File([await item.getType(type)], "imagem", { type });
  }
  return null;
}
