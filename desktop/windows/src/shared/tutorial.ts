// The nine /tutorial topics, generated from the terminal's pages by scripts/gen-tutorial.py.
import topics from "./tutorial.json";

export interface TutorialTopic { id: string; title: string; blurb: string; goDeeper: string | null; content: string }
export const TUTORIAL_TOPICS: TutorialTopic[] = topics as TutorialTopic[];

/** The terminal's key names, as a Windows user presses them (Cmd → Ctrl, Option → Alt). */
export function windowsKeys(markdown: string): string {
  return markdown.replace(/`Cmd\+/g, "`Ctrl+").replace(/`Option\+/g, "`Alt+");
}
