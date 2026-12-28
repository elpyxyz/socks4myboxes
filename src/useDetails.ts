import { useCallback, useEffect, useRef, useState } from "react";
import { getDetails, messageOf } from "./api";
import type { Box, Details } from "./types";

export interface LoadedDetails {
  /** Undefined until they are here. */
  details: Details | undefined;
  /** Why they are not here, or "". */
  problem: string;
  /** Asks for them again. */
  reload: () => Promise<void>;
}

/** The details of a box, asked for again after each of its reports. */
export function useDetails({ id, seen }: Box, secondFactor: boolean): LoadedDetails {
  const [details, setDetails] = useState<Details>();
  const [problem, setProblem] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    // A later question, such as after deleting, makes the answer to this one outdated.
    const mine = ++latest.current;
    try {
      const answer = await getDetails(id);
      if (mine !== latest.current) return;
      setDetails(answer);
      setProblem("");
    } catch (error) {
      if (mine === latest.current) setProblem(messageOf(error));
    }
  }, [id]);
  useEffect(() => void reload(), [reload, seen, secondFactor]);
  return { details, problem, reload };
}
