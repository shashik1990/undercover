import { useCallback, useEffect, useState } from "react";

const POLL_MS = 2000;

/** Loads data from the backend, and keeps it up to date when `poll` is set. */
export function useData<T>(
  load: (id: string) => Promise<T>,
  id: string,
  poll: boolean,
) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    const refresh = () => {
      load(id).then(
        (loaded) => {
          if (!current) return;
          setData(loaded);
          setFailed(false);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    };
    refresh();
    const timer = poll ? setInterval(refresh, POLL_MS) : undefined;
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [load, id, poll, version]);

  const reload = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);
  return { data, failed, reload };
}
