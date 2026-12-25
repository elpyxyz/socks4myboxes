import { useCallback, useEffect, useRef, useState } from "react";
import { isLoggedIn, messageOf } from "./api";

const CHECK_EVERY = 5000;

export interface Login {
  /** Undefined until the proxy has answered for the first time. */
  loggedIn: boolean | undefined;
  /** Why the proxy cannot be used now, or "". */
  problem: string;
  /** Ask the proxy again now, such as after logging in or out. */
  check: () => Promise<void>;
}

/** Keeps asking the proxy whether it is there and this browser is logged in. */
export function useLogin(): Login {
  const [loggedIn, setLoggedIn] = useState<boolean>();
  const [problem, setProblem] = useState("");
  const latest = useRef(0);

  const check = useCallback(async () => {
    const mine = ++latest.current;
    let answer: boolean | undefined;
    let failed = "";
    try {
      answer = await isLoggedIn();
    } catch (error) {
      failed = messageOf(error);
    }
    // A later question, such as after logging out, makes this answer outdated.
    if (mine !== latest.current) return;
    if (answer !== undefined) setLoggedIn(answer);
    setProblem(failed);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function keepChecking() {
      if (!document.hidden) await check();
      if (!stopped) timer = setTimeout(keepChecking, CHECK_EVERY);
    }
    void keepChecking();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [check]);

  return { loggedIn, problem, check };
}
