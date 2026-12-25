import { useCallback, useEffect, useState } from "react";
import { getSettings, type Settings } from "../api";

const RETRY_AFTER = 3000;
const WATCH_RESTART_EVERY = 2000;

/** The proxy's settings, undefined until it has told them, and a way to ask again now. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>();
  const load = useCallback(async () => setSettings(await getSettings()), []);
  const waiting = !settings || !!settings.restart?.request;

  // Once is enough, except while there is no answer or a restart is on its way.
  useEffect(() => {
    if (!waiting) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function keepAsking() {
      let again = WATCH_RESTART_EVERY;
      try {
        await load();
      } catch {
        again = RETRY_AFTER; // the page says already that the proxy is not answering
      }
      if (!stopped) timer = setTimeout(keepAsking, again);
    }
    void keepAsking();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting, load]);

  return { settings, setSettings, load };
}
