/**
 * Authored data for Challenge 10 — Motivation Campus (fictional Riverside Robotics Club). Hidden truths (root causes,
 * key topics) live here and are only revealed through member conversations.
 */

export const C10_TOPICS = ['the_loss', 'workload', 'roles', 'learning', 'recognition', 'money', 'fun', 'future'] as const;
export type C10Topic = (typeof C10_TOPICS)[number];

export const C10_CONCERN_IDS = ['burnout', 'blame_after_loss', 'unclear_roles', 'skills_gap', 'no_recognition', 'money_worries', 'no_fun', 'no_clear_goal'] as const;
export type C10Concern = (typeof C10_CONCERN_IDS)[number];

/** Documented concerns from the club survey (raisedBy = members who raised it, out of 8). */
export const C10_CONCERNS: Record<C10Concern, { title: string; raisedBy: number; quote: string }> = {
  burnout: { title: 'Burnout before competitions', raisedBy: 6, quote: 'The last three weeks before regionals were sessions until 10 pm every night. I am exhausted.' },
  blame_after_loss: { title: 'Blame after the loss', raisedBy: 5, quote: 'After the quarterfinal the group chat blamed "the code". Unfair — and nobody else even knows how it works.' },
  skills_gap: { title: 'New members cannot contribute', raisedBy: 5, quote: 'Nobody teaches CAD or programming, so new members just watch.' },
  unclear_roles: { title: 'Nobody knows who decides', raisedBy: 4, quote: 'Decisions wait for days. Who is actually in charge of what?' },
  no_fun: { title: 'It stopped being fun', raisedBy: 4, quote: 'Everything is about rankings now. We used to build weird stuff just for fun.' },
  no_clear_goal: { title: 'No goal after the season', raisedBy: 4, quote: 'What are we even working toward now that the season is over?' },
  no_recognition: { title: 'Invisible work', raisedBy: 3, quote: 'Only the drive team was thanked at the awards dinner.' },
  money_worries: { title: 'Costs', raisedBy: 2, quote: 'Trips and parts cost too much for some families.' },
};

/** The three most-raised concerns (used to judge whether priorities are grounded in the survey). */
export const C10_TOP_CONCERNS: readonly C10Concern[] = ['burnout', 'blame_after_loss', 'skills_gap'];

export const C10_ROOT_IDS = ['crunch_culture', 'single_point_of_failure', 'decision_bottleneck', 'no_mentoring', 'invisible_work', 'cost_barrier', 'lost_purpose'] as const;
export type C10Root = (typeof C10_ROOT_IDS)[number];

export const C10_ROOTS: Record<C10Root, string> = {
  crunch_culture: 'the club only builds in the last weeks before an event and then crunches late every night',
  single_point_of_failure: 'only one person can work on the robot code, so one absence broke the drivetrain',
  decision_bottleneck: 'every decision waits for the captain',
  no_mentoring: 'nobody has time to teach new members',
  invisible_work: 'outreach and fundraising work is never recognised',
  cost_barrier: 'some members quietly skip trips because their families cannot pay',
  lost_purpose: 'the club stopped building for fun and stopped choosing its own goals',
};

export const C10_SPOT_IDS = ['discussion_spot_oak', 'discussion_spot_tents', 'discussion_spot_fountain'] as const;
export type C10Spot = (typeof C10_SPOT_IDS)[number];

export const C10_MEMBER_IDS = ['maya', 'leo', 'sam', 'priya', 'jun', 'tariq', 'ines', 'bea'] as const;
export type C10Member = (typeof C10_MEMBER_IDS)[number];

export interface C10MemberData {
  name: string;
  role: string;
  spot: C10Spot;
  concern: C10Concern;
  root: C10Root;
  keyTopic: C10Topic;
  tint: string;
  /** Answer on any other topic. */
  surface: string;
  /** Observable hint that points to the key topic. */
  hint: string;
  /** Root-cause answer on the key topic. */
  reveal: string;
  /** Reaction to an announced plan that addresses the root cause. */
  hopefulLine: string;
  /** Reaction when the plan still misses the root cause. */
  missingLine: string;
}

export const C10_MEMBERS: Record<C10Member, C10MemberData> = {
  maya: {
    name: 'Maya',
    role: 'captain and drive-team lead',
    spot: 'discussion_spot_oak',
    concern: 'burnout',
    root: 'crunch_culture',
    keyTopic: 'workload',
    tint: '#d9604c',
    surface: 'Bas next season aur zyada mehnat karni padegi.',
    hint: 'Woh baar baar time check kar rahi hai; regionals se pehle woh roz raat 10 pm tak rukti thi.',
    reveal: 'Sach bataun? Hum sirf event se pehle ke last three weeks mein build karte hain, aur phir main sabko ten baje tak yahin rok leti hoon. Eight hours a week se zyada hua, toh log drop out hone lagte hain.',
    hopefulLine: 'Fixed rhythm aur 8 pm ke baad kuch nahi? Haan, yeh sach mein chal sakta hai.',
    missingLine: 'Isse abhi bhi har event se pehle wala crunch nahi badalta.',
  },
  leo: {
    name: 'Leo',
    role: 'mechanical lead',
    spot: 'discussion_spot_oak',
    concern: 'unclear_roles',
    root: 'decision_bottleneck',
    keyTopic: 'roles',
    tint: '#6c8f3a',
    surface: 'Drivetrain ka hardware bilkul theek tha. Maine khud banaya tha.',
    hint: 'Woh dheere se bolta hai ki ek parts order ki haan ke liye usne four days wait kiya.',
    reveal: 'Har decision Maya ke liye ruka rehta hai. Parts orders dinon tak pade rahe, toh maine khud se kaam karna shuru kiya, aur phir daant bhi mujhe hi padi. Sub-teams ko ek lead do jo decide kar sake.',
    hopefulLine: 'Sub-team leads jo sach mein decide kar sakein. Finally!',
    missingLine: 'Ideas achhe hain, par decide kaun karega? Sab phir se Maya ke liye hi rukega.',
  },
  sam: {
    name: 'Sam',
    role: 'first-year member',
    spot: 'discussion_spot_oak',
    concern: 'skills_gap',
    root: 'no_mentoring',
    keyTopic: 'learning',
    tint: '#4f9fd1',
    surface: 'Mujhe sach mein nahi pata main kya add kar sakta hoon.',
    hint: 'Woh batata hai ki usne poora September doosron ko CAD laptop use karte dekhne mein nikal diya.',
    reveal: 'Maine September mein join kiya aur zyada tar bas dekhta raha. Kisi ke paas mujhe CAD ya code sikhane ka time nahi tha, toh maine aana band kar diya. Koi mere saath pair kare, toh main wapas aa jaunga.',
    hopefulLine: 'Agar koi mere saath pair kare, toh main in hoon!',
    missingLine: 'Toh hum newcomers ko kuch sikhayega kaun?',
  },
  priya: {
    name: 'Priya',
    role: 'lead programmer',
    spot: 'discussion_spot_tents',
    concern: 'blame_after_loss',
    root: 'single_point_of_failure',
    keyTopic: 'learning',
    tint: '#a05cc0',
    surface: 'Logon ko lagta hai code ki wajah se hum quarterfinal haare.',
    hint: 'Woh do baar bolti hai ki aaj tak kisi aur ne poocha hi nahi ki code kaise kaam karta hai.',
    reveal: 'Regionals se pehle wale week main bimaar thi aur kisi aur se drive code khula tak nahi, isliye auto-correct bug kabhi fix hi nahi hua. Baat blame ki nahi hai: yeh code sirf mujhe hi aata hai.',
    hopefulLine: 'Sab code seekhenge, toh yeh phir kabhi ek bande pe depend nahi karega.',
    missingLine: 'Agli baar main bimaar padi, toh robot phir bhi koi aur fix nahi kar paayega.',
  },
  jun: {
    name: 'Jun',
    role: 'CAD designer',
    spot: 'discussion_spot_tents',
    concern: 'no_fun',
    root: 'lost_purpose',
    keyTopic: 'fun',
    tint: '#e0a030',
    surface: 'Meetings theek hi hain, shayad.',
    hint: 'Uski sketchbook ajeeb robot doodles se bhari hai, jo use kabhi banane ko nahi milte.',
    reveal: 'Maine weird, cool robots banane ke liye join kiya tha. Ab har meeting bas rankings ke baare mein hoti hai. Sirf fun ke liye cheezein banana main bahut miss karta hoon.',
    hopefulLine: 'Sirf fun ke liye kuch banane ko milega? Mujhe bhi count karo!',
    missingLine: 'Par abhi bhi sab kuch rankings ke baare mein hi hai.',
  },
  tariq: {
    name: 'Tariq',
    role: 'junior builder',
    spot: 'discussion_spot_tents',
    concern: 'money_worries',
    root: 'cost_barrier',
    keyTopic: 'money',
    tint: '#3a9e8f',
    surface: 'Bas main trip pe nahi aa paaya, aur kuch nahi.',
    hint: 'Jab bhi trip fee ki baat aati hai, woh topic badal deta hai.',
    reveal: 'Trip 60 coins per person ka tha. Maine bola main busy hoon, par asal mein meri family pay nahi kar paayi, aur do aur log bhi isi wajah se skip kar gaye.',
    hopefulLine: 'Matlab ab kisi ko paison ki wajah se trip skip nahi karni padegi? Yeh bahut badi baat hai.',
    missingLine: 'Theek hai, par agla trip main phir bhi afford nahi kar paunga.',
  },
  ines: {
    name: 'Ines',
    role: 'outreach and fundraising lead',
    spot: 'discussion_spot_fountain',
    concern: 'no_recognition',
    root: 'invisible_work',
    keyTopic: 'recognition',
    tint: '#d0587e',
    surface: 'Main theek hoon. Boring kaam bhi toh kisi ko karna padta hai.',
    hint: 'Awards dinner ka naam aate hi woh nazrein pher leti hai.',
    reveal: 'Trip ke paise maine jama kiye, school demo maine chalaya aur har sponsor email maine likha. Awards dinner pe thank sirf drive team ko kiya gaya.',
    hopefulLine: 'Achha lagega agar kam se kam ek baar us kaam ko bhi koi dekhe.',
    missingLine: 'Aur outreach ka kaam hamesha ki tarah invisible hi rahega.',
  },
  bea: {
    name: 'Bea',
    role: 'scout and strategist',
    spot: 'discussion_spot_fountain',
    concern: 'no_clear_goal',
    root: 'lost_purpose',
    keyTopic: 'future',
    tint: '#5a6fd6',
    surface: 'Season khatam ho gaya, toh... pata nahi yaar.',
    hint: 'Woh poochti hai ki ab yeh club hai kis liye.',
    reveal: 'Jab se hum haare hain, kisi ne nahi bataya ki aage kya karna hai. Khud chuna hua goal na ho, toh club pointless lagta hai.',
    hopefulLine: 'Ek goal jo hum khud chunein. Bas yahi toh missing tha.',
    missingLine: 'Humein abhi bhi nahi pata ki hum kis cheez ke liye kaam kar rahe hain.',
  },
};

export const C10_ACTIVITY_IDS = [
  'blameless_retro',
  'code_buddies',
  'cad_bootcamp',
  'subteam_leads',
  'build_rhythm',
  'shoutout_wall',
  'demo_day',
  'junkbot_jam',
  'travel_fund',
  'sponsor_drive',
  'vision_workshop',
  'alumni_talk',
  'pizza_party',
  'new_motor_kit',
] as const;
export type C10Activity = (typeof C10_ACTIVITY_IDS)[number];

/** Activity catalogue: hours per week while it runs, number of consecutive weeks, one-off coin cost. */
export const C10_ACTIVITIES: Record<C10Activity, { label: string; hours: number; weeks: number; coins: number; concerns: readonly C10Concern[]; roots: readonly C10Root[] }> = {
  blameless_retro: { label: 'Blameless retrospective of the regional loss', hours: 2, weeks: 1, coins: 0, concerns: ['blame_after_loss'], roots: [] },
  code_buddies: { label: 'Code buddies: every member pairs up to learn the robot code', hours: 2, weeks: 3, coins: 0, concerns: ['skills_gap', 'blame_after_loss'], roots: ['single_point_of_failure', 'no_mentoring'] },
  cad_bootcamp: { label: 'Beginner CAD bootcamp run by seniors', hours: 3, weeks: 2, coins: 15, concerns: ['skills_gap'], roots: ['no_mentoring'] },
  subteam_leads: { label: 'Sub-team leads and a 48-hour decision rule', hours: 1, weeks: 1, coins: 0, concerns: ['unclear_roles'], roots: ['decision_bottleneck'] },
  build_rhythm: { label: 'Fixed weekly build rhythm: two 2-hour sessions, nothing after 8 pm', hours: 1, weeks: 1, coins: 0, concerns: ['burnout'], roots: ['crunch_culture'] },
  shoutout_wall: { label: 'Weekly shout-out wall for every kind of work (outreach, fundraising, building)', hours: 1, weeks: 3, coins: 5, concerns: ['no_recognition'], roots: ['invisible_work'] },
  demo_day: { label: 'Community demo day at the town library', hours: 4, weeks: 1, coins: 25, concerns: ['no_recognition', 'no_fun'], roots: ['invisible_work', 'lost_purpose'] },
  junkbot_jam: { label: 'Junk-bot jam: build silly sumo bots from scrap', hours: 3, weeks: 1, coins: 20, concerns: ['no_fun'], roots: ['lost_purpose'] },
  travel_fund: { label: 'Hardship travel fund so nobody skips a trip for money', hours: 0, weeks: 1, coins: 40, concerns: ['money_worries'], roots: ['cost_barrier'] },
  sponsor_drive: { label: 'Local sponsor drive for next season', hours: 2, weeks: 2, coins: 10, concerns: ['money_worries'], roots: [] },
  vision_workshop: { label: 'Season vision workshop: the club chooses its own next goal', hours: 2, weeks: 1, coins: 5, concerns: ['no_clear_goal'], roots: ['lost_purpose'] },
  alumni_talk: { label: 'Alumni engineer talk and Q&A', hours: 2, weeks: 1, coins: 15, concerns: ['no_clear_goal'], roots: [] },
  pizza_party: { label: 'Pizza party', hours: 2, weeks: 1, coins: 35, concerns: ['no_fun'], roots: [] },
  new_motor_kit: { label: 'Buy a new motor kit', hours: 0, weeks: 1, coins: 60, concerns: [], roots: [] },
};

export const C10_WEEKS = 6;
export const C10_MAX_WEEKLY_HOURS = 10;
export const C10_BUDGET = 100;
/** Above this many planned hours in a week the plan itself recreates the crunch (learned from Maya). */
export const C10_CRUNCH_HOURS = 8;
