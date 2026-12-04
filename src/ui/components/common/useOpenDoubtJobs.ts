import { useEffect, useRef } from "react";
import { startOpenDoubtJobs } from "../../../reading/session/open-doubt-live";

export function useOpenDoubtJobs(bookId: string | null, enabled: boolean): void {
  const jobs = useRef<ReturnType<typeof startOpenDoubtJobs> | null>(null);
  useEffect(() => {
    if (!enabled || import.meta.env?.VITE_DEMO === "1") return;
    const running = startOpenDoubtJobs();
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
