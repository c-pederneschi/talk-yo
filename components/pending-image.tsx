"use client";

import { useEffect, useState } from "react";

interface PendingImageProps {
  file: File;
  onRemove: () => void;
}

export default function PendingImage({ file, onRemove }: PendingImageProps) {
  const [url, setUrl] = useState("");

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  return (
    <div className="pending-image">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt="Imagem colada" />}
      <span>Pronta para enviar</span>
      <button type="button" aria-label="Remover imagem" onClick={onRemove}>
        ×
      </button>
    </div>
  );
}
