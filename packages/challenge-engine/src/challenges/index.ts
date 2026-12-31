// Registry of the fifteen challenges, in tournament order.
import type { ChallengeModule } from '../types';
import { peacekeepersLounge } from './c01-peacekeepers-lounge';
import { rescueWorkshop } from './c02-rescue-workshop';
import { grandAuditorium } from './c03-grand-auditorium';
import { mysteryInvestigation } from './c04-mystery-investigation';
import { puzzleTemple } from './c05-puzzle-temple';
import { knowledgeLibrary } from './c06-knowledge-library';
import { inventionGarage } from './c07-invention-garage';
import { sportsArena } from './c08-sports-arena';
import { impossibleLab } from './c09-impossible-lab';
import { motivationCampus } from './c10-motivation-campus';
import { decisionCouncil } from './c11-decision-council';
import { crisisCommand } from './c12-crisis-command';
import { creativeStudio } from './c13-creative-studio';
import { trustMaze } from './c14-trust-maze';
import { restorationPark } from './c15-restoration-park';

export const CHALLENGES: ReadonlyArray<ChallengeModule<any>> = [
  peacekeepersLounge,
  rescueWorkshop,
  grandAuditorium,
  mysteryInvestigation,
  puzzleTemple,
  knowledgeLibrary,
  inventionGarage,
  sportsArena,
  impossibleLab,
  motivationCampus,
  decisionCouncil,
  crisisCommand,
  creativeStudio,
  trustMaze,
  restorationPark,
];

export { peacekeepersLounge, rescueWorkshop, grandAuditorium, mysteryInvestigation, puzzleTemple, knowledgeLibrary, inventionGarage, sportsArena, impossibleLab, motivationCampus, decisionCouncil, crisisCommand, creativeStudio, trustMaze, restorationPark };
