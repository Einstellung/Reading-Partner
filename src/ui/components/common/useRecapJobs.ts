import { useEffect, useRef } from "react";
import { startRecapJobs } from "../../../reading/session/recap-live";

export function useRecapJobs(bookId: string | null, enabled: boolean): void {
  const jobs = useRef<ReturnType<typeof startRecapJobs> | null>(null);
  useEffect(() => {
    if (!enabled || import.meta.env?.VITE_DEMO === "1") return;
    const running = startRecapJobs();
    jobs.current = running;
    return () => {
      jobs.current = null;
      running.stop();
    };
  }, [enabled]);

  useEffect(() => {
    jobs.current?.setBook(bookId);
  }, [bookId, enabled]);
}
