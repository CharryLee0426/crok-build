// The sidebar's folds and "Show N more" limits, shared by local project folders and Other computers
// (macOS SidebarView.folderLimit and remoteFolderLimit).

/** Tasks a local project folder shows before "Show N more" (macOS folderLimit). */
export const FOLDER_LIMIT = 5;
/** Sessions another computer's folder shows before "Show N more" (macOS remoteFolderLimit). */
export const REMOTE_FOLDER_LIMIT = 3;

export interface VisibleList<T> {
  /** The rows to render now. */
  shown: readonly T[];
  /** How many rows stay behind "Show N more" while the list is folded. */
  hidden: number;
}

/** The first `limit` rows of a list, or all of them once expanded, and how many remain hidden. */
export function limitList<T>(items: readonly T[], limit: number, expanded: boolean): VisibleList<T> {
  if (expanded) return { shown: items, hidden: 0 };
  const shown = items.slice(0, Math.max(0, limit));
  return { shown, hidden: Math.max(0, items.length - shown.length) };
}

/** Adds or removes a fold key, returning a new set for React state. */
export function toggleFold(keys: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(keys);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}

const key = (...parts: string[]) => parts.join("\u0000");

/** The fold key of one of the person's other computers. */
export function remoteComputerKey(deviceID: string): string {
  return key("computer", deviceID);
}

/** The fold key of a project folder on another computer; the same path may exist on several computers. */
export function remoteProjectKey(deviceID: string, projectKey: string): string {
  return key("project", deviceID, projectKey);
}

/** The "Show N more" key of a project folder's sessions on another computer. */
export function remoteSessionListKey(deviceID: string, projectKey: string): string {
  return key("sessions", deviceID, projectKey);
}
