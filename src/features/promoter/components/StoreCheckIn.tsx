"use client";

import { useState } from "react";

import { GpsCheckInButton } from "@/features/attendance/components/GpsCheckInButton";

export type CheckInStore = {
  address: string | null;
  allowedRadiusMeters: number | null;
  id: string;
  latitude: number | null;
  longitude: number | null;
  name: string;
};

export function StoreCheckIn({ stores }: { stores: CheckInStore[] }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const store = stores.find((item) => item.id === storeId) ?? stores[0];

  if (!store) return null;

  const directions = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.address || store.name)}`;

  return (
    <>
      <section className="space-y-2 bg-pp-deep px-4 py-3.5 text-white">
        {stores.length > 1 ? (
          <label className="block space-y-2">
            <span className="text-[13px] font-semibold text-pp-soft">
              Choose your store for this shift
            </span>
            <select
              className="h-12 w-full border-2 border-pp-ink bg-white px-3 text-pp-ink"
              onChange={(event) => setStoreId(event.target.value)}
              value={store.id}
            >
              {stores.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div>
            <p className="text-[13px] font-semibold text-pp-soft">Your store</p>
            <p className="font-[family-name:var(--font-pp-display)] text-[21px] font-bold">
              {store.name}
            </p>
          </div>
        )}
        <p className="text-sm text-pp-soft">{store.address || "No address provided"}</p>
        <a
          className="inline-flex min-h-11 items-center text-sm font-bold underline"
          href={directions}
          rel="noopener noreferrer"
          target="_blank"
        >
          Get directions
        </a>
      </section>

      {/* The key clears any GPS message when the store changes. */}
      <GpsCheckInButton
        key={store.id}
        storeId={store.id}
        storeLocation={{
          latitude: store.latitude,
          longitude: store.longitude,
          allowedRadiusMeters: store.allowedRadiusMeters
        }}
      />
    </>
  );
}
