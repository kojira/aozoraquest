import { recruitById } from '@aozoraquest/core';
import type { ServerParty } from '@/lib/world-server';

/** 仲間の顔の絵を決める名前。なまえのふだ で改名しても、ギルドで会ったときの名前のまま (D-ALLYFACE-001)。 */
export const allyFaceName = (id: string, party: ServerParty): string | undefined =>
  party.members?.find((m) => m.id === id)?.name ?? recruitById(id)?.name;
