import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { useI18n } from "../../i18n/index.js";
import { can } from "../../lib/ability.js";
import { api } from "../../lib/api/core-client.js";

export type Marketplace = {
  id: string;
  name: string;
  owner: string;
  repository: string;
  enabled: boolean | number;
  isDefault: boolean | number;
  trustState: string;
  keyFingerprint: string | null;
  lastSyncedAt: string | number | null;
  lastErrorCode: string | null;
};

export const marketplaceSources = queryOptions({
  queryKey: ["plugin-marketplaces"],
  queryFn: () => api<{ items: Marketplace[] }>("/api/v1/plugin-marketplaces"),
});

export function useMarketplaceSyncOnEntry(
  view: "installed" | "catalog" | null,
) {
  const client = useQueryClient();
  const { t } = useI18n();
  const allowed =
    can("core.marketplace.read") && can("core.marketplace.update");

  useEffect(() => {
    if (!view || !allowed) return;
    // Share an in-flight check across remounts and fast tab switches.
    void client
      .fetchQuery({
        queryKey: ["plugin-marketplace-entry-sync"],
        staleTime: 0,
        retry: false,
        queryFn: async () => {
          const { items } = await client.fetchQuery({
            ...marketplaceSources,
            staleTime: 0,
          });
          const enabled = items.filter((source) => source.enabled);
          if (!enabled.length) return null;
          const results = await Promise.allSettled(
            enabled.map(({ id }) =>
              api(
                `/api/v1/plugin-marketplaces/${encodeURIComponent(id)}/sync`,
                { method: "POST" },
              ),
            ),
          );
          // An initial catalog read may still be returning the pre-sync releases.
          await client.cancelQueries({ queryKey: ["plugin-catalog"] });
          await Promise.all([
            client.invalidateQueries({ queryKey: ["plugin-catalog"] }),
            client.invalidateQueries({ queryKey: marketplaceSources.queryKey }),
          ]);
          if (results.some((result) => result.status === "rejected")) {
            throw new Error("marketplace_sync_failed");
          }
          return null;
        },
      })
      .catch(() =>
        toast.error(t("plugins.marketplaceAutoSyncFailed"), {
          id: "marketplace-auto-sync",
        }),
      );
  }, [allowed, client, t, view]);
}
