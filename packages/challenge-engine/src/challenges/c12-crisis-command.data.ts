/**
 * Authored content for Challenge 12 — Crisis Command Centre (fictional Millbrook flood-alert app).
 * Tasks are listed in BOARD ORDER: people work their assigned tasks in this order. The original team put a few
 * showcase features (optional) early in the order, which is one reason the initial plan misses the deadline.
 */

export const SKILLS = ['backend', 'mobile', 'design', 'data', 'qa'] as const;
export type Skill = (typeof SKILLS)[number];

export const MEMBER_IDS = ['ana', 'ben', 'cleo', 'dev', 'eli'] as const;
export type MemberId = (typeof MEMBER_IDS)[number];
export const WORKER_IDS = ['ana', 'ben', 'cleo', 'dev', 'eli', 'contractor'] as const;
export type WorkerId = (typeof WORKER_IDS)[number];

export interface TeamMember {
  name: string;
  role: string;
  skills: readonly Skill[];
  hoursPerDay: number;
  tint: string;
}

export const TEAM: Record<MemberId, TeamMember> = {
  ana: { name: 'Ana Ruiz', role: 'backend developer', skills: ['backend', 'data'], hoursPerDay: 8, tint: '#4fc3f7' },
  ben: { name: 'Ben Okafor', role: 'mobile developer', skills: ['mobile'], hoursPerDay: 8, tint: '#ffb300' },
  cleo: { name: 'Cleo Park', role: 'designer (part-time)', skills: ['design', 'mobile'], hoursPerDay: 6, tint: '#ef6c9a' },
  dev: { name: 'Dev Sharma', role: 'backend and QA engineer', skills: ['backend', 'qa'], hoursPerDay: 8, tint: '#81c784' },
  eli: { name: 'Eli Novak', role: 'QA and data analyst (also on the support desk)', skills: ['qa', 'data'], hoursPerDay: 4, tint: '#b39ddb' },
};

/** One contractor can be hired: one skill, 8 h/day, available from day 2 (day 1 is onboarding). */
export const CONTRACTOR = { hoursPerDay: 8, startDay: 2 } as const;
export const DEADLINE_DAY = 10;
/** Forecast horizon in days (tasks unfinished by then are reported as never finishing). */
export const HORIZON_DAYS = 20;

export const TASK_IDS = [
  'river_feed',
  'ui_design',
  'analytics',
  'alert_engine',
  'dark_mode',
  'map_screen',
  'evac_routes',
  'push_alerts',
  'sms_alerts',
  'accessibility',
  'translations',
  'load_test',
  'qa_regression',
  'store_release',
] as const;
export type TaskId = (typeof TASK_IDS)[number];

export const BLOCKER_IDS = ['blocker_data_licence', 'blocker_sms_sender', 'blocker_store_account'] as const;
export type BlockerId = (typeof BLOCKER_IDS)[number];

export interface TaskDef {
  id: TaskId;
  title: string;
  hours: number;
  skill: Skill;
  deps: readonly TaskId[];
  optional: boolean;
  blocker?: BlockerId;
}

/** Board order. */
export const TASKS: readonly TaskDef[] = [
  { id: 'river_feed', title: 'River-gauge data feed', hours: 8, skill: 'data', deps: [], optional: false, blocker: 'blocker_data_licence' },
  { id: 'ui_design', title: 'Core screen designs', hours: 16, skill: 'design', deps: [], optional: false },
  { id: 'analytics', title: 'Usage analytics dashboard', hours: 12, skill: 'data', deps: ['river_feed'], optional: true },
  { id: 'alert_engine', title: 'Flood-alert threshold engine', hours: 16, skill: 'backend', deps: ['river_feed'], optional: false },
  { id: 'dark_mode', title: 'Dark mode', hours: 8, skill: 'design', deps: ['ui_design'], optional: true },
  { id: 'map_screen', title: 'Live flood map screen', hours: 24, skill: 'mobile', deps: ['river_feed', 'ui_design'], optional: false },
  { id: 'evac_routes', title: 'Evacuation-route overlay', hours: 16, skill: 'mobile', deps: ['map_screen'], optional: true },
  { id: 'push_alerts', title: 'Push notifications', hours: 16, skill: 'mobile', deps: ['alert_engine'], optional: false },
  { id: 'sms_alerts', title: 'SMS alert gateway', hours: 12, skill: 'backend', deps: ['alert_engine'], optional: false, blocker: 'blocker_sms_sender' },
  { id: 'accessibility', title: 'Accessibility pass (screen reader, large text)', hours: 8, skill: 'design', deps: ['ui_design'], optional: false },
  { id: 'translations', title: 'Translations (Polish, Urdu, Welsh)', hours: 12, skill: 'design', deps: ['ui_design'], optional: true },
  { id: 'load_test', title: 'Load test for flood-night traffic', hours: 12, skill: 'qa', deps: ['sms_alerts'], optional: false },
  { id: 'qa_regression', title: 'Full QA regression', hours: 16, skill: 'qa', deps: ['map_screen', 'push_alerts', 'sms_alerts', 'accessibility'], optional: false },
  { id: 'store_release', title: 'App-store release', hours: 4, skill: 'mobile', deps: ['qa_regression'], optional: false, blocker: 'blocker_store_account' },
];

/** The current (failing) plan everyone inherited. */
export const INITIAL_ASSIGNMENTS: Record<TaskId, WorkerId> = {
  river_feed: 'ana',
  ui_design: 'cleo',
  analytics: 'ana',
  alert_engine: 'ana',
  dark_mode: 'cleo',
  map_screen: 'ben',
  evac_routes: 'ben',
  push_alerts: 'ben',
  sms_alerts: 'dev',
  accessibility: 'cleo',
  translations: 'cleo',
  load_test: 'dev',
  qa_regression: 'eli',
  store_release: 'ben',
};

export interface ApproachDef {
  id: string;
  label: string;
  valid: boolean;
  /** Extra hours added to the blocked task. */
  extraHours: number;
  /** First day work on the blocked task may start. */
  earliestDay: number;
  outcome: string;
}

export interface BlockerDef {
  id: BlockerId;
  name: string;
  task: TaskId;
  problem: string;
  approaches: readonly ApproachDef[];
}

export const BLOCKERS: Record<BlockerId, BlockerDef> = {
  blocker_data_licence: {
    id: 'blocker_data_licence',
    name: 'River data licence',
    task: 'river_feed',
    problem: 'The river-gauge operator has not signed the data licence, so the live gauge feed is switched off. river_feed cannot start.',
    approaches: [
      {
        id: 'open_data_api',
        label: 'Switch to the national open-data river API (an adapter adds about 4 hours to river_feed)',
        valid: true,
        extraHours: 4,
        earliestDay: 1,
        outcome: 'Switched to the national open-data river API. river_feed needs about 4 extra hours for the adapter.',
      },
      {
        id: 'mayor_signoff',
        label: "Ask the mayor's office to sign the licence (they can sign in time for day 3)",
        valid: true,
        extraHours: 0,
        earliestDay: 3,
        outcome: "The mayor's office will sign the licence; work on river_feed can start on day 3.",
      },
      {
        id: 'scrape_gauge_site',
        label: "Scrape the operator's public web page",
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: "Legal vetoes it: scraping breaches the operator's terms and silently breaks when the page changes. Still blocked.",
      },
      {
        id: 'sample_data',
        label: 'Launch with recorded sample data for now',
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: 'Rejected: a flood alert running on recorded data could miss a real flood. Still blocked.',
      },
    ],
  },
  blocker_sms_sender: {
    id: 'blocker_sms_sender',
    name: 'SMS sender verification',
    task: 'sms_alerts',
    problem: 'The SMS provider will not send any alerts until the app has a verified sender ID. sms_alerts cannot start.',
    approaches: [
      {
        id: 'council_sender_id',
        label: "Use the town council's already-verified sender ID (about 2 extra hours of paperwork on sms_alerts)",
        valid: true,
        extraHours: 2,
        earliestDay: 1,
        outcome: 'The council lends its verified sender ID. sms_alerts needs about 2 extra hours of integration paperwork.',
      },
      {
        id: 'start_verification',
        label: 'Start our own sender verification today (approval in time for day 6)',
        valid: true,
        extraHours: 0,
        earliestDay: 6,
        outcome: 'Verification submitted; the provider approves it in time for work on sms_alerts to start on day 6.',
      },
      {
        id: 'personal_numbers',
        label: "Send alerts from staff members' personal phone numbers",
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: 'The provider forbids personal numbers for bulk alerts and would suspend the account. Still blocked.',
      },
      {
        id: 'email_only',
        label: 'Drop SMS and send email alerts only',
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: 'Rejected: SMS is a must-have — many residents in the flood zone have no smartphone or email. Still blocked.',
      },
    ],
  },
  blocker_store_account: {
    id: 'blocker_store_account',
    name: 'Locked store account',
    task: 'store_release',
    problem: 'The app-store developer account is locked pending organisation verification. store_release cannot start.',
    approaches: [
      {
        id: 'council_account',
        label: "Publish under the council's verified developer account (about 2 extra hours of paperwork on store_release)",
        valid: true,
        extraHours: 2,
        earliestDay: 1,
        outcome: "The council adds the app to its verified developer account. store_release needs about 2 extra hours.",
      },
      {
        id: 'verify_org',
        label: 'Complete our own organisation verification (the account unlocks from day 8)',
        valid: true,
        extraHours: 0,
        earliestDay: 8,
        outcome: 'Organisation verification submitted; the account unlocks so store_release can start from day 8.',
      },
      {
        id: 'friend_account',
        label: "Publish from a volunteer's personal developer account",
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: 'Store rules require the publisher to own the app; it could be pulled in the middle of a flood. Still blocked.',
      },
      {
        id: 'web_link_only',
        label: 'Skip the store and share a web link instead',
        valid: false,
        extraHours: 0,
        earliestDay: 1,
        outcome: 'Rejected: the web version cannot deliver background flood alerts. Still blocked.',
      },
    ],
  },
};

export const APPROACH_IDS = [...new Set(BLOCKER_IDS.flatMap((b) => BLOCKERS[b].approaches.map((a) => a.id)))];
