import { useCallback, useEffect, useRef, useState } from "react";

const SHOWN_FOR = 4000;

/** A short message at the bottom of the page, and how to show one. It goes by itself. */
export function useToast(): [string, (text: string) => void] {
  const [text, setText] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string) => {
    clearTimeout(timer.current);
    setText(text);
    timer.current = setTimeout(() => setText(""), SHOWN_FOR);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [text, say];
}
