/* eslint-disable react-hooks/use-memo -- caller-supplied dependency list */
import { useCallback, useEffect, useState } from "react";
import { api, downloadFromApi, getMode } from "../services/api";
import { arr, downloadCsv, downloadXlsx } from "../lib/core";
import type { Rec } from "../lib/core";

export function useFetch<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!path) { setLoading(false); return; }
    setLoading(true); setError("");
    try { setData((await api.get(path)) as T); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load data."); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { void load(); }, [load]);
  return { data, loading, error, load, setData };
}

export const useList = (path: string | null, deps: unknown[] = []) => {
  const r = useFetch<unknown>(path, deps);
  return { ...r, list: arr(r.data) };
};

/** Export rows: real API file download when connected, local CSV/XLSX in demo. */
export async function exportRows(opts: {
  apiPath: string; filenameBase: string; format: "csv" | "xlsx";
  demoRows: () => Promise<Rec[]> | Rec[];
}): Promise<string> {
  if (getMode() === "real") {
    await downloadFromApi(opts.apiPath, `${opts.filenameBase}.${opts.format}`);
    return `${opts.filenameBase}.${opts.format} downloaded.`;
  }
  const rows = await opts.demoRows();
  if (!rows.length) throw new Error("No rows to export.");
  if (opts.format === "csv") downloadCsv(rows, `${opts.filenameBase}.csv`);
  else downloadXlsx(rows, `${opts.filenameBase}.xlsx`);
  return `${opts.filenameBase}.${opts.format} downloaded (demo data).`;
}
