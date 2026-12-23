import { api, serverEnabled } from "./api";
import { saveFeedSources } from "./feed";
import { saveRemoteCards } from "./localContent";

/** Pulls the centrally managed catalog and feed sources when the API is reachable. */
export async function refreshServerContent() {
  if (!serverEnabled()) return false;
  try {
    const [content, sources] = await Promise.all([api.content(), api.feedSources()]);
    let changed = false;
    if (Array.isArray(content.cards) && content.cards.length) {
      saveRemoteCards(content.cards);
      changed = true;
    }
    if (Array.isArray(sources) && sources.length) {
      saveFeedSources(sources);
      changed = true;
    }
    if (changed && typeof window !== "undefined")
      window.dispatchEvent(new Event("curious-content-updated"));
    return changed;
  } catch {
    return false;
  }
}
