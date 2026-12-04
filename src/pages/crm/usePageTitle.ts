import { useEffect } from "react";

/** Sets the browser tab title for a Pulse surface. /crm is an
 *  authenticated app, not a public page, so its titles are set
 *  client-side per route rather than through the public SEO component
 *  (before this hook, every /crm tab carried the homepage title). */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
