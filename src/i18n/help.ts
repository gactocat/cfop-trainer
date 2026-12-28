import type { MessageKey } from './messages';

// Every (i) in the app, by id. Its text is the message `help.<id>` in
// messages.<locale>.ts; InfoTip shows only these, and the developers'
// list of help texts (/help-texts) shows them all from here. The types below
// keep the two in step: a help id without its message, or a `help.` message
// without an entry here, does not compile.
//
// Where the (i) goes: always right after the name it explains — a page's
// title in the header, a panel's or dialog's title, a setting's label, or
// the control it is about.
//
// How a text reads: first what the thing is, then how it is meant to be
// used, in 2 to 4 sentences or a short list. It may use **bold**, `code`,
// and lines starting "- " for a list (see lib/help-markup.ts).

export interface HelpEntry {
  /** The routes it appears on. */
  screen: string;
  /** The component it sits in, and what it sits beside. */
  ui: string;
  /** Values for its placeholders in the list of help texts. */
  sample?: Record<string, string | number>;
}

export const HELP = {
  'list.pll': { screen: '/pll', ui: 'ListHeaderActions (page title)' },
  'list.oll': { screen: '/oll', ui: 'ListHeaderActions (page title)' },
  'list.f2l': { screen: '/f2l', ui: 'ListHeaderActions (page title)' },
  'list.aufDisplay': { screen: '/pll, /oll, /f2l (display settings)', ui: 'AufDisplaySetting (AUF label)' },
  'list.cubeTop': { screen: '/pll, /oll (display settings)', ui: 'CubeTopSetting (Top label)' },
  'list.f2lBottom': { screen: '/f2l (display settings)', ui: 'CubeTopSetting (Bottom label)' },
  'list.f2lSlot': { screen: '/f2l (display settings)', ui: 'F2LSlotSetting (Slot label)' },
  'case.algorithms': { screen: '/pll/[id], /oll/[id], /f2l/[id]', ui: 'CaseDetail Panel (Algorithms title)' },
  'practice.screen.random': { screen: '/pll/random, /oll/random, /f2l/random', ui: 'PracticeScreens header (page title)' },
  'practice.screen.case': { screen: '/pll/[id]/practice (and OLL, F2L)', ui: 'PracticeScreens header (page title)' },
  'practice.screen.setup': { screen: 'PLL and OLL practice, with setup', ui: 'PracticeScreens header (page title)' },
  'practice.screen.setupF2l': { screen: 'F2L practice, with setup', ui: 'PracticeScreens header (page title)' },
  'practice.screen.cube': { screen: 'Practice, no setup, smart cube connected', ui: 'PracticeScreens header (page title)' },
  'practice.settings.setup': { screen: 'Random practice settings', ui: 'PracticeSettingsForm SettingRow (Setup)' },
  'practice.settings.setupCase': { screen: 'Case practice settings', ui: 'PracticeSettingsForm SettingRow (Setup)' },
  'practice.settings.setupCube': { screen: 'Practice settings, smart cube connected', ui: 'PracticeSettingsForm SettingRow (Setup)' },
  'practice.settings.holding': { screen: 'Practice settings', ui: 'PracticeSettingsForm SettingRow (Practice orientation)' },
  'practice.settings.f2lSlot': { screen: 'F2L practice settings', ui: 'PracticeSettingsForm SettingRow (Slot)' },
  'practice.settings.auf': { screen: 'Practice settings', ui: 'PracticeSettingsForm SettingRow (AUF)' },
  'practice.settings.recognition': { screen: 'Random practice settings, smart cube connected', ui: 'PracticeSettingsForm SettingRow (Measure recognition time)' },
  'practice.settings.autoNext': { screen: 'Practice settings, smart cube connected', ui: 'PracticeSettingsForm SettingRow (Next case by itself)' },
  'practice.settings.round': { screen: 'Random practice settings', ui: 'PracticeSettingsForm SettingRow (Each selected case once)' },
  'solve.screen.cfop': { screen: '/solve/cfop', ui: 'ModeSolve header (page title); its text also in the page HTML, closed (InfoTipText)' },
  'solve.screen.cross': { screen: '/solve/cross', ui: 'ModeSolve header (page title); its text also in the page HTML, closed (InfoTipText)' },
  'solve.screen.f2l': { screen: '/solve/f2l', ui: 'ModeSolve header (page title); its text also in the page HTML, closed (InfoTipText)' },
  'solve.screen.ll': { screen: '/solve/ll', ui: 'ModeSolve header (page title); its text also in the page HTML, closed (InfoTipText)' },
  'solve.optimalCross': { screen: '/solve/cross result, /solve/cross/records/detail', ui: 'OptimalCrossPanel Panel (title)' },
  'solve.stageOptimal': { screen: 'A solve\'s result, record or shared solve: a Cross or F2L row\'s light bulb', ui: 'StageOptimalDialog AppModal TitleBar (stage name)' },
  'solve.reroute': { screen: '/solve/* with a smart cube', ui: 'ScrambleHead (after Scramble, on turns to the scramble)', sample: { scramble: "R U R' U' F2 D B2 L' U2" } },
  'stats.screen': { screen: '/stats', ui: 'StatsPage header (page title)' },
  'stats.activity': { screen: '/stats', ui: 'Activity Panel (title)' },
  'stats.records': { screen: '/stats', ui: 'Records Panel (title)' },
  'stats.progress': { screen: '/stats', ui: 'Progress Panel (title)' },
  'stats.stages': { screen: '/stats (solves with a smart cube)', ui: 'StatsStages Panel (Stages title)' },
  'solve.settings.scramble': { screen: 'Solve settings', ui: 'SolveSettingsForm SettingRow (Scramble orientation)' },
  'solve.settings.inspection': { screen: 'Solve settings', ui: 'SolveSettingsForm SettingRow (Inspection)' },
  'smartCube.dialog': { screen: 'Smart cube dialog (web)', ui: 'AppModal TitleBar (Smart cube)' },
  'smartCube.dialogNative': { screen: 'Smart cube dialog (iOS app)', ui: 'AppModal TitleBar (Smart cube)' },
  'smartCube.state': { screen: 'Smart cube dialog', ui: 'SmartCubePanel SettingRow (Cube state)' },
  'smartCube.mac': { screen: 'Smart cube dialog (web)', ui: 'SmartCubePanel SettingRow (MAC address)' },
  'smartCube.macNative': { screen: 'Smart cube dialog (iOS app)', ui: 'SmartCubePanel SettingRow (MAC address)' },
  'smartCube.records': { screen: 'Smart cube dialog', ui: 'SmartCubePanel SettingRow (Recorded solves)', sample: { max: 2000 } },
  'dev.reset': { screen: '/ (settings, developer mode)', ui: 'DevModeSettings SettingRow (Reset everything)' },
  'dev.timeScale': { screen: '/ (settings, developer mode)', ui: 'DevModeSettings SettingRow (Times shown at)' },
  'dev.testCube': { screen: '/ (settings, developer mode)', ui: 'DevModeSettings SettingRow (Developer cube)' },
  'dev.testCubeCfop': { screen: 'Developer cube panel', ui: 'TestCubePanel (Solve with CFOP)' },
} as const satisfies Record<string, HelpEntry>;

export type HelpId = keyof typeof HELP;

export const HELP_IDS = Object.keys(HELP) as HelpId[];

export const helpKey = (id: HelpId) => `help.${id}` as const;

// Every help id has its message, and every `help.` message has its entry.
type MissingMessage = Exclude<`help.${HelpId}`, MessageKey>;
type MissingEntry = Exclude<Extract<MessageKey, `help.${string}`>, `help.${HelpId}`>;
const inStep: [MissingMessage, MissingEntry] extends [never, never] ? true : never = true;
void inStep;
