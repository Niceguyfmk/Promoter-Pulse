"use client";

import { useState, useTransition } from "react";

import { startGpsCheckInAction } from "../server/visit-report-actions";
import { validateGpsCheckIn, type AssignedPlaceLocation } from "../lib/gps-validation";
import {
  requestOneTimeGpsPosition,
  type GpsPermissionState
} from "../services/gps-check-in-service";
import { ButtonLoader, useLoading } from "@/shared/loading";

type Props = {
  storeId: string;
  storeLocation: {
    latitude: number | null;
    longitude: number | null;
    allowedRadiusMeters: number | null;
  };
};

export function GpsCheckInButton({ storeId, storeLocation }: Props) {
  const [permissionState, setPermissionState] = useState<GpsPermissionState>("idle");
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const { beginOperation } = useLoading();

  const canVerifyLocation = storeLocation.latitude != null && storeLocation.longitude != null;
  const isLoading = permissionState === "requesting" || isPending;

  async function handleCheckIn() {
    setMessage(null);

    if (!canVerifyLocation) {
      setMessage("Store location has not been configured yet.");
      return;
    }

    setPermissionState("requesting");
    const endGpsOperation = beginOperation({ kind: "background", label: "Reading GPS" });

    let position;
    try {
      position = await requestOneTimeGpsPosition();
      setPermissionState("ready");
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Unable to read your current location. Please retry.";
      setPermissionState(
        errorMessage.toLowerCase().includes("denied") ? "permission-denied" : "unsupported"
      );
      setMessage(errorMessage);
      endGpsOperation();
      return;
    }
    endGpsOperation();

    const validation = validateGpsCheckIn(position, storeLocation as AssignedPlaceLocation);
    if (!validation.allowed) {
      setMessage(validation.message);
      return;
    }

    const formData = new FormData();
    formData.append("storeId", storeId);
    formData.append("latitude", String(position.latitude));
    formData.append("longitude", String(position.longitude));
    formData.append("accuracy", String(position.accuracy));
    formData.append("timestamp", position.timestamp);

    startTransition(async () => {
      const end = beginOperation({ kind: "mutation", label: "Verifying GPS" });
      try {
        const result = await startGpsCheckInAction(formData);
        if (result?.error) {
          setMessage(result.error);
        }
      } finally {
        end();
      }
    });
  }

  return (
    <div className="flex flex-col gap-0.5">
      <button
        className="flex min-h-24 w-full items-center justify-center bg-pp-green px-4 text-[28px] font-bold text-white disabled:cursor-not-allowed disabled:bg-pp-off disabled:text-pp-ink"
        disabled={isLoading || !canVerifyLocation}
        onClick={handleCheckIn}
        type="button"
      >
        <ButtonLoader label="Check in" loading={isLoading} loadingLabel="Verifying GPS..." />
      </button>
      {message ? (
        <p className="bg-pp-amber px-4 py-2.5 text-sm font-semibold text-pp-ink">{message}</p>
      ) : null}
      {!canVerifyLocation ? (
        <p className="bg-pp-amber px-4 py-2.5 text-sm font-semibold text-pp-ink">
          Store location has not been configured yet.
        </p>
      ) : null}
    </div>
  );
}
