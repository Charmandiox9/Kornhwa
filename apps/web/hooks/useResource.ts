"use client";
import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchJson } from "@/lib/http";

export function useResource<T>(path: string | null) {
  const [result, setResult] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(Boolean(path));
  const [failed, setFailed] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [retry, setRetry] = useState(0);

  const reload = useCallback(() => {
    setRetry((i) => i + 1);
  }, []);

  useEffect(() => {
    if (!path) {
      setResult(undefined);
      setLoading(false);
      setFailed(false);
      setErrorStatus(null);
      setErrorMessage("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setFailed(false);
    setErrorStatus(null);
    setErrorMessage("");

    fetchJson<T>(path, {}, controller.signal)
      .then((data) => {
        if (!active) return;
        setResult(data);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
        if (error instanceof ApiError) {
          setErrorStatus(error.status);
          setErrorMessage(error.message);
        } else {
          setErrorStatus(null);
          setErrorMessage("No se pudo cargar la información.");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [path, retry]);

  return { result, loading, failed, errorStatus, errorMessage, reload };
}
