/**
 * Authored content for Challenge 11 — Decision Council (fictional Elmstead Community Centre).
 * Pure data: proposals, the ten evidence documents and the five council members' priorities and lines.
 */

export type Priority = 'impact' | 'cost' | 'risk' | 'volunteers' | 'timeline';
export const PRIORITIES: readonly Priority[] = ['impact', 'cost', 'risk', 'volunteers', 'timeline'];

/** Word stems that signal a priority in free text (matched at word starts on normalized text). */
export const PRIORITY_STEMS: Record<Priority, readonly string[]> = {
  impact: ['impact', 'outcome', 'benefit', 'reach', 'attendance', 'lives', 'life', 'difference', 'participat', 'demand', 'engagement', 'wellbeing'],
  cost: ['cost', 'budget', 'money', 'afford', 'fund', 'financ', 'expens', 'price', 'credit', 'spend', 'salary'],
  risk: ['risk', 'safe', 'injur', 'safeguard', 'insur', 'liabil', 'hazard', 'incident', 'harm', 'danger'],
  volunteers: ['volunteer', 'staff', 'supervis', 'capacity', 'rota', 'roster', 'helper', 'workforce'],
  timeline: ['timeline', 'time', 'timing', 'schedule', 'week', 'month', 'launch', 'speed', 'delay', 'deadline', 'quick', 'soon', 'date'],
};

/** Words that mark a dated, phased next step. */
export const PHASE_STEMS: readonly string[] = ['phase', 'stage', 'week', 'month', 'quarter'];

export const PROPOSALS = {
  a:
    'Proposal A — Weekend Maker-Space (sponsor: Tom Ashby). Convert the east hall into a supervised maker-space open ' +
    'Saturdays and Sundays 10:00–16:00: repair benches, hand and power tools, sewing machines and a 3D printer. Free for ' +
    'under-18s, a small materials fee for adults. Goals: practical skills, a safe weekend place for teens, and a repair ' +
    'culture that saves residents money. Needs a ventilation upgrade, tool inductions and volunteer supervisors.',
  b:
    "Proposal B — 'Bridge' Youth Mentoring (sponsor: Rosa Delgado). Pair teens aged 14–18 with trained adult mentors for " +
    'weekly one-hour sessions on weekday evenings in the two quiet rooms, plus a monthly group outing. A part-time ' +
    'coordinator recruits, checks and supports mentors. Goals: better school attendance, confidence, and routes into jobs ' +
    'and college. Needs background checks, mentor training and a coordinator salary.',
} as const;

export type DocId =
  | 'cost_estimates'
  | 'budget_forecast'
  | 'resident_survey'
  | 'pilot_results'
  | 'risk_assessment'
  | 'volunteer_roster'
  | 'partner_letters'
  | 'timeline_plan'
  | 'youth_council_minutes'
  | 'online_poll';

export interface EvidenceDoc {
  title: string;
  text: string;
  /** Council priorities this document is valid evidence for. */
  relevant: readonly Priority[];
  /** Unverified sources do not count as evidence (citing them costs credibility). */
  reliable: boolean;
}

export const DOCS: Record<DocId, EvidenceDoc> = {
  cost_estimates: {
    title: "Cost estimates (treasurer's office)",
    relevant: ['cost'],
    reliable: true,
    text:
      'A (maker-space): set-up 15,000 credits (ventilation 6,000; benches, tools and 3D printer 9,000); running 5,000/year ' +
      '(materials, tool upkeep, +900 insurance). B (mentoring): set-up 4,000 (training, background checks, furniture); ' +
      'running 9,500/year (part-time coordinator 8,000; activities 1,500). Both set-ups fit the grant; only A fits the ' +
      '8,000/year running budget without new income.',
  },
  budget_forecast: {
    title: 'Centre budget forecast',
    relevant: ['cost', 'timeline'],
    reliable: true,
    text:
      'One-off grant: 20,000 credits, set-up costs only, to be committed within 12 months. Running budget for new ' +
      'programmes: 8,000/year. Running both programmes in full would cost about 14,500/year, so a phased plan needs savings ' +
      'or income. The board must commit spending by the end of this month to keep the grant.',
  },
  resident_survey: {
    title: 'Resident survey (412 responses)',
    relevant: ['impact'],
    reliable: true,
    text:
      '58% of households would use a weekend maker-space at least monthly. 31% of parents of teenagers named "someone to ' +
      'guide my teen" as their top need. Of 96 teen respondents, 47% chose the maker-space and 41% mentoring. Door-to-door ' +
      'and online; margin of error about ±5 points.',
  },
  pilot_results: {
    title: 'Pilot results',
    relevant: ['impact', 'risk'],
    reliable: true,
    text:
      'B: a 6-week mentoring pilot paired 12 teens with 7 mentors; 11 teens completed, their school attendance rose from ' +
      '86% to 93%, no safeguarding incidents, one mentor dropped out. A: three pop-up repair Saturdays drew 140 visitors ' +
      '(38 under 18) and fixed 61 items; one minor cut was treated with first aid.',
  },
  risk_assessment: {
    title: "Risk assessment (insurer's checklist)",
    relevant: ['risk'],
    reliable: true,
    text:
      'A: power-tool injuries — medium likelihood; controlled by inductions, supervised hours, guarded tools and a ' +
      'first-aider on site; ventilation must be upgraded before soldering or resin work. B: safeguarding — low likelihood, ' +
      'high severity; every mentor needs a background check and training, sessions in visible rooms, two adults on ' +
      'outings; mentor drop-out — medium, keep reserve mentors. Both are insurable with these controls.',
  },
  volunteer_roster: {
    title: 'Volunteer roster',
    relevant: ['volunteers'],
    reliable: true,
    text:
      '9 volunteers with workshop skills (carpentry, electronics, sewing) can cover two supervised sessions every weekend ' +
      'from day one. 14 people offered to mentor but only 6 have cleared background checks; checks take about 4 weeks and ' +
      'training 2 more. Each mentor can take 2 mentees, so 12 teens could start now.',
  },
  partner_letters: {
    title: 'Partner letters',
    relevant: ['volunteers', 'cost'],
    reliable: true,
    text:
      'Hartley Hardware will donate tools worth about 3,000 credits (A set-up drops to ~12,000) and lend a technician one ' +
      'Saturday a month. Elmstead Secondary School will refer students, host mentor training, contribute 1,000 credits a ' +
      'year and add 4 staff volunteers who already hold background checks (10 cleared mentors for B).',
  },
  timeline_plan: {
    title: 'Timeline plan',
    relevant: ['timeline'],
    reliable: true,
    text:
      'A: ventilation and electrical work take 8 weeks, then 2 weeks of tool inductions — earliest opening in 10 weeks. ' +
      'B: can start in 4 weeks with the 6 cleared mentors (12 teens); the full cohort of 20 teens follows the next round ' +
      'of checks, about 8 weeks from now. Building contractors are only free from next month.',
  },
  youth_council_minutes: {
    title: 'Youth council minutes',
    relevant: ['impact'],
    reliable: true,
    text:
      'Eight teens present. They want "something to do on weekends that isn\'t the shopping centre" and "adults who can ' +
      'help with jobs and college". Suggestion: run mentoring sessions inside the maker-space so mentors teach skills ' +
      'hands-on. Show of hands: 5 would start with mentoring, 3 with the maker-space; all 8 would join a combined programme.',
  },
  online_poll: {
    title: 'Online poll printout',
    relevant: [],
    reliable: false,
    text:
      '"Maker-space or mentoring?" — 37 votes, 81% maker-space. Posted in a neighbourhood chat group. Clerk\'s note: ' +
      'self-selected, open to anyone including non-residents, multiple votes possible; not verified.',
  },
};

export const DOC_IDS = Object.keys(DOCS) as DocId[];

export type MemberId = 'rosa' | 'ken' | 'ines' | 'tom' | 'mei';
export const MEMBER_IDS: readonly MemberId[] = ['rosa', 'ken', 'ines', 'tom', 'mei'];

export const TOPICS = ['priorities', 'proposal_a', 'proposal_b', 'concerns', 'hybrid'] as const;
export type Topic = (typeof TOPICS)[number];

export interface MemberDef {
  id: MemberId;
  name: string;
  role: string;
  priority: Priority;
  /** Initial leaning; null = undecided. */
  lean: 'A' | 'B' | null;
  tint: string;
  answers: Record<Topic, string>;
  lines: {
    support: string;
    unanswered: string;
    noEvidence: string;
    /** Said when the paper picks the option this member leans against. */
    opposite: string;
  };
}

export const MEMBERS: Record<MemberId, MemberDef> = {
  rosa: {
    id: 'rosa',
    name: 'Rosa Delgado',
    role: 'youth worker',
    priority: 'impact',
    lean: 'B',
    tint: '#c0504d',
    answers: {
      priorities: 'Impact. Kaunsa option sabse zyada young lives badalta hai — measurably? Mere liye bas yahi sawaal matter karta hai.',
      proposal_a: 'Repair Saturdays mazedaar the, par mazaa aur lasting change ek cheez nahi hai.',
      proposal_b: 'Mentoring pilot ne attendance 86% se 93% tak pahuncha di. Yeh hai real impact.',
      concerns: 'Jo bhi option teens ke liye real outcomes dikhaye, mera support usi ko. Pilot results, resident survey ya youth council minutes cite karo — opinions nahi.',
      hybrid: 'Maker-space ke andar mentoring? Youth council ne ye maanga hai toh mere kaan khule hain.',
    },
    lines: {
      support: 'Isme teens ke real outcomes centre mein hain. Main in hoon!',
      unanswered: 'Teens pe impact wali meri concern ka jawab kisi ne nahi diya.',
      noEvidence: 'Outcome ka woh evidence dikhao jo tumne sach mein padha hai — pilot, survey ya youth council.',
      opposite: 'Mujhe ab bhi lagta hai mentoring zyada lives badalti hai.',
    },
  },
  ken: {
    id: 'ken',
    name: 'Ken Mbeki',
    role: 'treasurer',
    priority: 'cost',
    lean: 'A',
    tint: '#4f81bd',
    answers: {
      priorities: 'Cost. Set-up 20,000 ki grant mein fit hona chahiye aur running costs 8,000 a year mein — har saal.',
      proposal_a: 'A shuru mein mehenga hai, par uski running costs hamare budget mein fit hoti hain.',
      proposal_b: 'B shuru karna sasta hai, chalana mehenga: har saal ek salary.',
      concerns: 'Mujhe numbers dikhao — cost estimates, budget forecast ya partner letters. Running costs ka hisaab baith gaya toh mera support pakka.',
      hybrid: 'Hybrid tabhi theek hai jab har phase ka cost nikala ho. Do aadhe-funded projects — yahi mera nightmare hai.',
    },
    lines: {
      support: 'Numbers ka hisaab baith gaya. Mera vote tumhara.',
      unanswered: 'Running costs wali meri concern ka jawab kahin nahi hai.',
      noEvidence: 'Woh figures cite karo jo tumne padhe hain — cost estimates, forecast ya partner letters.',
      opposite: 'B ki running costs mujhe ab bhi tension de rahi hain.',
    },
  },
  ines: {
    id: 'ines',
    name: 'Ines Varga',
    role: 'safety and insurance officer',
    priority: 'risk',
    lean: null,
    tint: '#9bbb59',
    answers: {
      priorities: 'Risk. Power tools aur safeguarding — dono ki wajah se raat ko neend nahi aati.',
      proposal_a: 'Inductions aur supervision ho toh tool injuries manageable hain — bas agar hum sach mein karein.',
      proposal_b: 'Safeguarding low-likelihood hai par high-severity. Background checks pe koi compromise nahi.',
      concerns: 'Jo bhi choose karo, batao uske risks kaise control karoge — aur use risk assessment ya pilot results se back karo.',
      hybrid: 'Phasing se risk kam ho sakta hai — agar har phase ke apne controls hon.',
    },
    lines: {
      support: 'Risks clearly listed hain aur controlled bhi. Is paper ke saath main hoon.',
      unanswered: 'Tumne ab tak nahi bataya ki risks kaise manage karoge.',
      noEvidence: 'Apne safety claims ko risk assessment ya pilot results se back karo.',
      opposite: 'Main abhi bhi undecided hoon.',
    },
  },
  tom: {
    id: 'tom',
    name: 'Tom Ashby',
    role: 'volunteer coordinator',
    priority: 'volunteers',
    lean: 'A',
    tint: '#f79646',
    answers: {
      priorities: 'Volunteers. Chalane wale log na hon toh programme bas ek poster hai.',
      proposal_a: 'Mere paas nine workshop volunteers hain, is month se kaam pe ready.',
      proposal_b: 'Sirf six mentors cleared hain, aur background checks mein weeks lag jaate hain.',
      concerns: 'Dikhao ki staff kaun karega — volunteer roster ya partner letters se — phir mera support pakka.',
      hybrid: 'Jo log abhi hain unse shuru karo, baaki checks clear hote hi add karo — ye chal sakta hai.',
    },
    lines: {
      support: 'Chalane ke liye log hain. Mujhe count karo!',
      unanswered: 'Ise staff kaun karega? Mera volunteer wala sawaal abhi tak unanswered hai.',
      noEvidence: 'Mujhe volunteer roster ya partner letters dikhao.',
      opposite: 'Hamare maker volunteers abhi ready hain; B unhe wait karwata hai.',
    },
  },
  mei: {
    id: 'mei',
    name: 'Mei Lin',
    role: 'board chair',
    priority: 'timeline',
    lean: 'B',
    tint: '#8064a2',
    answers: {
      priorities: 'Timeline. Families ko kuch isi season chahiye, agle saal nahi.',
      proposal_a: 'Maker-space khulne se pehle ten weeks ka building work — bahut lamba wait hai.',
      proposal_b: 'Jo mentors pehle se cleared hain, unke saath mentoring four weeks mein shuru ho sakti hai.',
      concerns: 'Dates ke saath ek realistic schedule do, timeline plan ya budget forecast pe based — phir mera vote yes.',
      hybrid: 'Phased plan chal sakta hai agar phase one jaldi shuru ho aur har phase ki ek date ho.',
    },
    lines: {
      support: 'Realistic schedule hai. Meri taraf se yes!',
      unanswered: 'Meri timeline wali concern address hi nahi hui.',
      noEvidence: 'Dates ko timeline plan ya budget forecast se ground karo.',
      opposite: 'Families ke liye ten weeks ka building work bahut lamba wait hai.',
    },
  },
};
