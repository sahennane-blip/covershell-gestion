"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { postAction, type OpsData, type OpsFlow } from "./shared";

const EMPTY: OpsData = { orders: [], flows: [], couriers: [], operator: null };
const POLL_MS = 20000;

/** Live operations data: refreshes every 20 s while the page is visible. */
export function useOps() {
  const [data, setData] = useState<OpsData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number>(0);
  const [outdated, setOutdated] = useState(false);
  const inflight = useRef<Promise<void> | null>(null);

  const reload = useCallback(async () => {
    if (inflight.current) return inflight.current;
    inflight.current = (async () => {
      try {
        const r = await fetch("/api/workflow?light=1&orders=1", {
          cache: "no-store",
        });
        const d = (await r.json()) as OpsData & { error?: string };
        if (!r.ok) throw Error(d.error || "Chargement impossible.");
        setData({
          orders: d.orders || [],
          flows: d.flows || [],
          couriers: d.couriers || [],
          operator: d.operator,
          serverTime: d.serverTime,
          buildId: d.buildId,
        });
        if (d.buildId && d.buildId !== __BUILD_ID__) setOutdated(true);
        setUpdatedAt(Date.now());
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Chargement impossible.");
      } finally {
        setLoading(false);
        inflight.current = null;
      }
    })();
    return inflight.current;
  }, []);

  useEffect(() => {
    void reload();
    const tick = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const timer = window.setInterval(tick, POLL_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);

  /** Run one action on one order; refreshes afterwards. */
  const act = useCallback(
    async (flow: OpsFlow, action: string, values: Record<string, unknown> = {}) => {
      await postAction({
        action,
        orderId: flow.orderId,
        revision: flow.revision,
        ...values,
      });
      await reload();
    },
    [reload],
  );

  /** Same action on several orders, one by one; returns failures. */
  const actMany = useCallback(
    async (
      flows: OpsFlow[],
      action: string,
      values: (f: OpsFlow) => Record<string, unknown> = () => ({}),
    ) => {
      const failures: { orderId: number; error: string }[] = [];
      for (const f of flows) {
        try {
          await postAction({
            action,
            orderId: f.orderId,
            revision: f.revision,
            ...values(f),
          });
        } catch (e) {
          failures.push({
            orderId: f.orderId,
            error: e instanceof Error ? e.message : "Erreur",
          });
        }
      }
      await reload();
      return failures;
    },
    [reload],
  );

  return { data, loading, error, reload, act, actMany, updatedAt, outdated };
}
export type Ops = ReturnType<typeof useOps>;
