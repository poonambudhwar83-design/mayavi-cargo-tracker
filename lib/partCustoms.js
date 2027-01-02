import {partIdentity} from './partMail.js';

// A missing key means a combined row. Never redirect a stale explicit ID,
// including a replay of a click on a part that has since cleared.
export function customsTarget(parts, key, clearing) {
  const candidates = [];
  const seen = new Set();
  for (const [index, part] of parts.entries()) {
    if (!part || part._saudiaPendingVirtual) continue;
    const id = partIdentity(part, index);
    if (seen.has(id) && (!key || id === key)) return null;
    seen.add(id);
    if (key ? id === key : clearing && part.customsCleared !== true)
      candidates.push({id, index, part});
  }
  return candidates.length === 1 ? candidates[0] : null;
}
