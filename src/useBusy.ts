import { useState } from "react";
import { messageOf } from "./api";

/** For a button that asks the server for something. `run` does the work, unless the last one is
 * still going on. Meanwhile it is `busy`, and afterwards `error` says why it failed, or "". */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
