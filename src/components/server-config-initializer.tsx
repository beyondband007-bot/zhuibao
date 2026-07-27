"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/lib/stores/settings-store";

/**
 * Hydrates safe server-configured markers into the client store.
 * The endpoint never returns real credentials; API routes resolve the marker server-side.
 */
export function ServerConfigInitializer() {
  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/runtime-config", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("runtime config unavailable"))))
      .then((config) => useSettingsStore.getState().applyServerConfig(config))
      .catch((error) => {
        if (error instanceof Error && error.name !== "AbortError") {
          console.warn("Unable to load server runtime configuration");
        }
      });

    return () => controller.abort();
  }, []);

  return null;
}
