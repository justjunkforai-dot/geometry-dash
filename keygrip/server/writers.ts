/** Who writes: Claude when there is a key for it, and otherwise a free model on this computer. */
import type { Ask } from './claude.ts';
import type { Local } from './local.ts';
import { Problem } from './problem.ts';

export interface Writer {
  ask: Ask;
  /** Models for home computers follow short instructions and one task at a time better than long ones. */
  small: boolean;
}
export type PickWriter = () => Promise<Writer>;

const NOBODY = 'Nothing here can write yet. The free ways: install Ollama from ollama.com and run "ollama pull gemma4:e4b", or copy the prompt into any free chat and paste the answer back. The paid way needs a Claude API key, which goes into Settings.';

export const createWriters = ({ claude, hasClaude, local }: { claude: Ask; hasClaude: () => boolean; local: Local }): PickWriter => async () => {
  if (hasClaude()) return { ask: claude, small: false };
  if (await local.find()) return { ask: local.ask, small: true };
  throw new Problem(409, NOBODY);
};
