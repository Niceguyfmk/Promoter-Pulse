"use client";

import { useEffect, useRef, useState } from "react";

export type Position = { accuracy: number; latitude: number; longitude: number };

/** Follows the phone's GPS while `on` is true. */
export function usePosition(on: boolean) {
  const [position, setPosition] = useState<Position | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!on || !navigator.geolocation) return;

    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setError(null);
        setPosition({
          accuracy: coords.accuracy,
          latitude: coords.latitude,
          longitude: coords.longitude
        });
      },
      (failure) =>
        setError(
          failure.code === failure.PERMISSION_DENIED
            ? "Location is blocked. Allow it in your browser settings."
            : "Could not read your location."
        ),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 }
    );

    return () => navigator.geolocation.clearWatch(watch);
  }, [on]);

  return { position, error };
}

export function useNow() {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}

/** Shrinks a camera photo so it uploads quickly on mobile data. */
export async function shrinkPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
  if (!blob) throw new Error("Could not read the photo");
  return new File([blob], "selfie.jpg", { type: "image/jpeg" });
}

export function useRecorder(onDone: (file: File, seconds: number) => void, onFail: () => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);

  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);

  async function toggle() {
    if (recorder.current) {
      recorder.current.stop();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const started = Date.now();
      const limit = window.setTimeout(() => media.stop(), 120_000);

      media.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      media.onstop = () => {
        window.clearTimeout(limit);
        stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        setStartedAt(null);
        const type = (media.mimeType || "audio/webm").split(";")[0]!;
        onDone(
          new File([new Blob(chunks, { type })], "note", { type }),
          Math.max(1, (Date.now() - started) / 1000)
        );
      };

      recorder.current = media;
      media.start();
      setStartedAt(started);
    } catch {
      onFail();
    }
  }

  return { startedAt, toggle };
}
