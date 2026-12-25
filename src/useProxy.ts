import { useCallback, useEffect, useRef, useState } from "react";
import { getState, messageOf, type Center, type State } from "./api";

const ASK_EVERY = 1000;
const ASK_EVERY_LOGGED_OUT = 5000;

/** The server behind this page: the proxy on this machine, or the control center. */
export interface Proxy {
  /** The latest answer; null when logged out, undefined until the first answer. */
  state: State | Center | null | undefined;
  /** Why it cannot be used now, or "". */
  problem: string;
  /** Ask again now, such as after logging in or out. */
  check: () => Promise<void>;
}

/** Keeps asking the server what is going on. Stops while the page is not visible. */
export function useProxy(): Proxy {
  const [state, setState] = useState<State | Center | null>();
  const [problem, setProblem] = useState("");
  const latest = useRef(0);
  const loggedOut = !state;

  const check = useCallback(async () => {
    const mine = ++latest.current;
    let answer: State | Center | null | undefined;
    let failed = "";
    try {
      answer = await getState();
    } catch (error) {
      failed = messageOf(error);
    }
    // A later question, such as after logging out, makes this answer outdated.
    if (mine !== latest.current) return;
    if (answer !== undefined) setState(answer);
    setProblem(failed);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function keepAsking() {
      if (!document.hidden) await check();
      if (!stopped) timer = setTimeout(keepAsking, loggedOut ? ASK_EVERY_LOGGED_OUT : ASK_EVERY);
    }
    void keepAsking();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [check, loggedOut]);

  return { state, problem, check };
}
