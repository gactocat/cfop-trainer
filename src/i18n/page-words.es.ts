import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// Spanish for every country alike: no word only one of them uses.
// "Cronómetro" and "cubo de Rubik" are what is searched for in all of them.
export const es: PageWords = {
  ogLocale: 'es_ES',
  algorithms: (name) => `Algoritmos ${name}`,
  timer: (stage) => `Cronómetro ${stage}`,
  fullSolve: 'Cronómetro para cubo de Rubik',
  home: 'Practica gratis el método CFOP en el cubo de Rubik: todos los algoritmos F2L, OLL y PLL, casos al azar y un cronómetro de speedcubing que divide cada resolución en Cross, F2L, OLL y PLL.',
  list: {
    pll: 'Los algoritmos de los 21 casos de PLL, cada uno en un cubo 3D. Practica casos de PLL al azar para entrenar el reconocimiento, con un cronómetro o un cubo inteligente, y marca con estrella el algoritmo que usas.',
    oll: 'Practica el reconocimiento y los algoritmos de OLL: casos al azar entre los 57, con un cronómetro o un cubo inteligente, cada uno en un cubo 3D. Gratis en tu navegador.',
    f2l: 'Los algoritmos de los 41 casos de F2L, cada uno en un cubo 3D. Practica casos de F2L al azar para entrenar el reconocimiento, con un cronómetro o un cubo inteligente, y marca con estrella el algoritmo que usas.',
  },
  solve: {
    cfop: 'Un cronómetro de speedcubing gratis para resoluciones CFOP completas: mezclas de estado aleatorio, inspección, ao5 y ao12. Con un cubo inteligente, cada resolución se divide en Cross, pares de F2L, OLL y PLL.',
    cross: 'Practica el Cross del método CFOP con un cronómetro, desde mezclas de estado aleatorio, y mira después los Cross más cortos de cada mezcla.',
    f2l: 'Practica las dos primeras capas (F2L) desde un Cross resuelto, con mezclas aleatorias y un cronómetro. Con un cubo inteligente, cada par se cronometra y se muestra junto a su solución más corta.',
    ll: 'Practica la última capa (OLL, PLL y el último AUF) desde mezclas aleatorias, con un cronómetro o un cubo inteligente.',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` y ${more} algoritmo${more === 1 ? '' : 's'} más`}. Practica el reconocimiento y la ejecución con un cronómetro o un cubo inteligente.`,
  privacy: { title: MESSAGES.es['privacy.title'], description: 'Qué guarda CFOP Trainer en tu dispositivo y en tu cuenta, qué mide y cómo eliminarlo.' },
  support: { title: MESSAGES.es['support.title'], description: 'Preguntas, problemas y sugerencias sobre CFOP Trainer, y cómo escribir al desarrollador.' },
  deleteAccount: { title: MESSAGES.es['support.delete.title'], description: 'Cómo eliminar una cuenta de CFOP Trainer en la app o en el sitio web, qué se elimina y qué se conserva y durante cuánto tiempo.' },
  records: (solve) => `${MESSAGES.es['solve.records.title']} de ${solve}`,
  ownData: 'Práctica de speedcubing con el método CFOP: algoritmos F2L, OLL y PLL, casos al azar y un cronómetro.',
};
