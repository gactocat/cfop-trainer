import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "Zauberwürfel" is the cube's plain German name, no trademark, and the word
// people search for ("zauberwürfel timer"). The hyphen joins an English name
// to a German word: PLL-Algorithmen, Cross-Timer.
export const de: PageWords = {
  ogLocale: 'de_DE',
  algorithms: (name) => `${name.replace(/ /g, '-')}-Algorithmen`,
  timer: (stage) => `${stage}-Timer`,
  fullSolve: 'Zauberwürfel-Timer',
  home: 'Übe die CFOP-Methode am Zauberwürfel kostenlos: alle Algorithmen für F2L, OLL und PLL, zufällige Fälle und ein Timer, der jeden Solve in Cross, F2L, OLL und PLL aufteilt.',
  list: {
    pll: 'Die Algorithmen für alle 21 PLL-Fälle, jeder an einem 3D-Würfel. Übe zufällige PLL-Fälle, um sie schneller zu erkennen, miss die Zeit mit Timer oder Smart Cube und markiere deinen Algorithmus mit einem Stern.',
    oll: 'Übe das Erkennen der OLL-Fälle und ihre Algorithmen: zufällige Fälle aus allen 57, gemessen mit Timer oder Smart Cube, jeder an einem 3D-Würfel. Kostenlos im Browser.',
    f2l: 'Die Algorithmen für alle 41 F2L-Fälle, jeder an einem 3D-Würfel. Übe zufällige F2L-Fälle, um sie schneller zu erkennen, miss die Zeit mit Timer oder Smart Cube und markiere deinen Algorithmus mit einem Stern.',
  },
  solve: {
    cfop: 'Kostenloser Online-Timer für den Zauberwürfel, für ganze CFOP-Solves: Random-State-Scrambles, Inspektion, ao5 und ao12. Mit einem Smart Cube wird jeder Solve in Cross, F2L-Paare, OLL und PLL aufgeteilt.',
    cross: 'Übe das Cross der CFOP-Methode mit Random-State-Scrambles und Timer und sieh dir danach die kürzesten Lösungen für jeden Scramble an.',
    f2l: 'Übe die ersten zwei Ebenen (F2L) ab dem gelösten Cross, mit zufälligen Scrambles und Timer. Mit einem Smart Cube wird jedes Paar gemessen und neben seiner kürzesten Lösung gezeigt.',
    ll: 'Übe die letzte Ebene, also OLL, PLL und den letzten AUF, mit zufälligen Scrambles und Timer oder Smart Cube.',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` und ${more} ${more === 1 ? 'weiterer Algorithmus' : 'weitere Algorithmen'}`}. Übe das Erkennen und Ausführen mit Timer oder Smart Cube.`,
  privacy: { title: MESSAGES.de['privacy.title'], description: 'Was CFOP Trainer auf deinem Gerät und in deinem Konto speichert, was gemessen wird und wie du es löschst.' },
  support: { title: MESSAGES.de['support.title'], description: 'Fragen, Probleme und Wünsche zu CFOP Trainer und wie du den Entwickler erreichst.' },
  deleteAccount: { title: MESSAGES.de['support.delete.title'], description: 'So löschst du ein CFOP Trainer-Konto in der App oder auf der Website, was dabei gelöscht wird und was wie lange bleibt.' },
  records: (solve) => `${solve}: ${MESSAGES.de['solve.records.title']}`,
  ownData: 'Speedcubing-Training für die CFOP-Methode: Algorithmen für F2L, OLL und PLL, zufällige Fälle und ein Timer.',
};
