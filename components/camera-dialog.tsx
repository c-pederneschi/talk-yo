"use client";

import { useEffect, useRef, useState } from "react";

type Facing = "environment" | "user";

interface CameraDialogProps {
  onPhoto: (photo: File) => void;
  onClose: () => void;
  /** Abre o aplicativo de câmera do aparelho, para quando esta não funciona. */
  onUseSystemCamera: () => void;
}

function describeFailure(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") {
    return "O navegador não tem permissão para usar a câmera. Libere nas permissões do site e tente de novo.";
  }
  if (name === "NotReadableError") return "A câmera está sendo usada por outro aplicativo.";
  return "Não foi possível abrir a câmera por aqui.";
}

/**
 * Câmera dentro da página. O aplicativo de câmera abre por cima do navegador, e
 * muitos celulares fecham a página nesse momento para liberar memória.
 */
export default function CameraDialog({ onPhoto, onClose, onUseSystemCamera }: CameraDialogProps) {
  const [facing, setFacing] = useState<Facing>("environment");
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [canFlip, setCanFlip] = useState(false);
  const [failure, setFailure] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    setReady(false);
    setFailure("");

    async function start() {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        stream = opened;
        const video = videoRef.current;
        if (!active || !video) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = opened;
        await video.play().catch(() => undefined);
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (active) setCanFlip(devices.filter(({ kind }) => kind === "videoinput").length > 1);
      } catch (error) {
        if (active) setFailure(describeFailure(error));
      }
    }

    // Alguns celulares desligam a câmera quando a página sai da tela.
    function handleReturn() {
      const ended = stream?.getTracks().some((track) => track.readyState === "ended");
      if (document.visibilityState === "visible" && ended) setAttempt((count) => count + 1);
    }

    void start();
    document.addEventListener("visibilitychange", handleReturn);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleReturn);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [facing, attempt]);

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 0;
        if (!blob) {
          setFailure("Não foi possível tirar a foto. Tente de novo.");
          return;
        }
        const file = new File([blob], "foto.jpg", { type: "image/jpeg" });
        setPhoto({ file, url: URL.createObjectURL(file) });
      },
      "image/jpeg",
      0.85,
    );
  }

  return (
    <dialog className="camera-dialog" ref={dialogRef} aria-label="Câmera" onClose={onClose}>
      <div className="camera-view">
        <video
          ref={videoRef}
          className={facing === "user" ? "is-mirrored" : undefined}
          autoPlay
          muted
          playsInline
          onLoadedData={() => setReady(true)}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.url} alt="Foto tirada" />}
        {!photo && !failure && !ready && <p role="status">Abrindo a câmera…</p>}
        {!photo && failure && (
          <div className="camera-failure" role="alert">
            <p>{failure}</p>
            <button type="button" onClick={() => setAttempt((count) => count + 1)}>
              Tentar de novo
            </button>
            <button type="button" onClick={onUseSystemCamera}>
              Usar o aplicativo de câmera
            </button>
          </div>
        )}
      </div>
      <button className="image-viewer-close" type="button" aria-label="Fechar câmera" onClick={onClose}>
        ×
      </button>
      <div className="camera-actions">
        {photo ? (
          <>
            <button type="button" onClick={() => setPhoto(null)}>Tirar outra</button>
            <button className="camera-send" type="button" onClick={() => onPhoto(photo.file)}>
              Enviar foto
            </button>
          </>
        ) : (
          <>
            <span />
            <button
              className="camera-shutter"
              type="button"
              aria-label="Tirar foto"
              disabled={!ready || failure !== ""}
              onClick={takePhoto}
            />
            {canFlip ? (
              <button
                type="button"
                onClick={() => setFacing(facing === "user" ? "environment" : "user")}
              >
                Virar
              </button>
            ) : (
              <span />
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
