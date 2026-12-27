import { useEffect } from "react";

/** What the browser calls this page, in its tab and its history. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title}, SOCKS4MyBOXES`;
  }, [title]);
}
