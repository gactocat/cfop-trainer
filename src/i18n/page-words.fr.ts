import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// French cubers differ on the gender of a PLL or an OLL, so nothing agrees
// with one: "un cas de PLL". A no-break space before a colon, as in
// messages.fr.ts.
export const fr: PageWords = {
  ogLocale: 'fr_FR',
  algorithms: (name) => `Algorithmes ${name}`,
  timer: (stage) => `Chronomètre ${stage}`,
  fullSolve: "Chronomètre Rubik's Cube",
  home: "Entraînez-vous gratuitement à la méthode CFOP sur le Rubik's Cube\u00a0: tous les algorithmes F2L, OLL et PLL, des cas aléatoires, et un chronomètre de speedcubing qui découpe chaque résolution en Cross, F2L, OLL et PLL.",
  list: {
    pll: 'Les algorithmes des 21 cas de PLL, chacun sur un cube 3D. Apprenez à reconnaître des cas de PLL tirés au hasard, chronométrez-vous avec ou sans cube connecté, et marquez d’une étoile l’algorithme que vous utilisez.',
    oll: 'Travaillez la reconnaissance et les algorithmes OLL\u00a0: des cas tirés au hasard parmi les 57, chronométrés avec ou sans cube connecté, chacun sur un cube 3D. Gratuit, dans votre navigateur.',
    f2l: 'Les algorithmes des 41 cas de F2L, chacun sur un cube 3D. Apprenez à reconnaître des cas de F2L tirés au hasard, chronométrez-vous avec ou sans cube connecté, et marquez d’une étoile l’algorithme que vous utilisez.',
  },
  solve: {
    cfop: 'Un chronomètre de speedcubing gratuit pour des résolutions CFOP complètes\u00a0: mélanges à état aléatoire, inspection, ao5 et ao12. Avec un cube connecté, chaque résolution est découpée en Cross, paires de F2L, OLL et PLL.',
    cross: 'Entraînez-vous au Cross de la méthode CFOP depuis des mélanges à état aléatoire, chronomètre en main, puis voyez les Cross les plus courts pour chaque mélange.',
    f2l: 'Entraînez-vous aux deux premières couches (F2L) depuis un Cross résolu, avec des mélanges aléatoires et un chronomètre. Avec un cube connecté, chaque paire est chronométrée et montrée à côté de sa solution la plus courte.',
    ll: 'Entraînez-vous à la dernière couche, OLL, PLL et dernier AUF, depuis des mélanges aléatoires, avec un chronomètre ou un cube connecté.',
  },
  case: (label, algorithm, more) => `${label}\u00a0: ${algorithm}${more === 0 ? '' : ` et ${more} autre${more === 1 ? '' : 's'} algorithme${more === 1 ? '' : 's'}`}. Entraînez-vous à reconnaître et à exécuter ce cas, avec un chronomètre ou un cube connecté.`,
  privacy: { title: MESSAGES.fr['privacy.title'], description: 'Ce que CFOP Trainer conserve sur votre appareil et dans votre compte, ce qu’il mesure, et comment le supprimer.' },
  support: { title: MESSAGES.fr['support.title'], description: 'Questions, problèmes et demandes à propos de CFOP Trainer, et comment contacter le développeur.' },
  deleteAccount: { title: MESSAGES.fr['support.delete.title'], description: 'Comment supprimer un compte CFOP Trainer dans l’app ou sur le site web, ce qui est supprimé, et ce qui reste et combien de temps.' },
  records: (solve) => `${MESSAGES.fr['solve.records.title']} ${solve}`,
  ownData: 'Entraînement au speedcubing avec la méthode CFOP\u00a0: algorithmes F2L, OLL et PLL, cas aléatoires et chronomètre.',
};
