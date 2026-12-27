import { useEffect, useRef, useState } from "react";
import { keepScrolledTo } from "./scrolling";

/** The part of the address after "#", which says what page to show. */
export function useHash(): string {
  const [hash, setHash] = useState(location.hash);
  const moved = useRef(false);

  useEffect(() => {
    // The browser would do it before the page is there, and end up somewhere else.
    history.scrollRestoration = "manual";
    // Where you were, after Back, Forward or loading again. A page you go to has nothing yet.
    const scrollBack = () => keepScrolledTo(history.state?.scrolled ?? 0);
    let stop = scrollBack();
    const update = () => {
      moved.current = true;
      setHash(location.hash);
      stop();
      stop = scrollBack();
    };
    const remember = () => history.replaceState({ scrolled: scrollY }, "");
    addEventListener("hashchange", update);
    addEventListener("scrollend", remember);
    return () => {
      stop();
      removeEventListener("hashchange", update);
      removeEventListener("scrollend", remember);
    };
  }, []);

  // The link that was clicked is gone, so the keyboard goes on from the top of the new page.
  useEffect(() => {
    if (moved.current) document.querySelector("main")?.focus({ preventScroll: true });
  }, [hash]);

  return hash.slice(1);
}
