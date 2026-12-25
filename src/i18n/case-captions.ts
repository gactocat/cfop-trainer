import type { Locale } from '@/i18n/messages';
import { caseShape, type F2lShape, type OllShape, type PllShape } from '@/lib/case-shape';
import type { Practice } from '@/types/practice';

// A case in one sentence, the caption under its cube on its page, so the
// page says something of its own beside notation. The same facts in every
// language (lib/case-shape.ts), each written as its cubers say it, with the
// words of messages.<locale>.ts; never the case's name, which its page has.
// Every case's sentence in every language: scripts/case-captions.mts.

interface Words {
  pll: (shape: PllShape) => string;
  oll: (shape: OllShape) => string;
  f2l: (shape: F2lShape) => string;
}

/** A PLL's pieces are cycled (three of them), or swapped (two, or two pairs). */
const cycled = ({ corners, edges }: PllShape) => [...corners, ...edges].every((length) => length === 3);

// The numbers that occur: corners an OLL leaves to orient (2 to 4).
const EN = ['no', 'one', 'two', 'three', 'four'];
const ES = ['cero', 'una', 'dos', 'tres', 'cuatro'];
const FR = ['zéro', 'un', 'deux', 'trois', 'quatre'];
const ZH = ['零', '一个', '两个', '三个', '四个'];

const en: Words = {
  pll: (shape) => {
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `two pairs of ${word}` : `${EN[lengths[0]]} ${word}`);
    return `A PLL case that ${cycled(shape) ? 'cycles' : 'swaps'} ${[of('corners', shape.corners), of('edges', shape.edges)].filter(Boolean).join(' and ')}.`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'the cross already made on top', none: 'no edges oriented', line: 'two edges oriented in a line', l: 'two edges oriented in an L shape' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'all four edges' : 'the other two edges', corners === 0 ? '' : corners === 4 ? 'all four corners' : `${EN[corners]} corners`];
    return `An OLL case with ${state}: ${left.filter(Boolean).join(' and ')} are left to orient.`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `white facing ${white === 'up' ? 'up' : 'sideways'}`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [white === 'side' ? 'the corner twisted' : '', flipped ? 'the edge flipped' : ''].filter(Boolean).join(' and ');
      return `An F2L case with both pieces in the slot but ${wrong}: take them out, then put them back in correctly.`;
    }
    const state = edge === 'slot' ? `the edge ${flipped ? 'flipped' : 'placed correctly'} in the slot and the corner in the top layer (${facing})`
      : corner === 'slot' ? `the corner ${white === 'down' ? 'placed correctly' : 'twisted'} in the slot and the edge in the top layer`
        : `the corner (${facing}) and the edge ${pair === 'connected' ? 'connected' : pair === 'easy' ? 'ready to pair' : 'apart'} in the top layer`;
    return `An F2L case with ${state}: pair them up, then insert them.`;
  },
};

const ja: Words = {
  pll: (shape) => {
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `${word} ${lengths.length} 組` : `${word} ${lengths[0]} つ`);
    return `${[of('コーナー', shape.corners), of('エッジ', shape.edges)].filter(Boolean).join('と')}を${cycled(shape) ? '回す' : '入れ替える'} PLL です。`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: '上の面に十字ができた', none: '上の面のエッジが 1 つも向いていない', line: '上の面のエッジが一列に 2 つ向いた', l: '上の面のエッジが L 字に 2 つ向いた' }[edges];
    const what = [edges === 'cross' ? '' : edges === 'none' ? 'エッジ 4 つ' : '残りのエッジ 2 つ', corners > 0 ? `コーナー ${corners} つ` : ''].filter(Boolean).join('と');
    return `${state}状態から、${what}の向きをそろえる OLL です。`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `白が${white === 'up' ? '上' : '横'}向き`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = white === 'down' ? 'エッジが逆向き' : flipped ? 'コーナーの白が横向きで、エッジも逆向き' : 'コーナーの白が横向き';
      return `コーナーとエッジがどちらもスロットに入っているが、${wrong}の状態から、2 つを正しく入れ直す F2L のケースです。`;
    }
    const state = edge === 'slot' ? `エッジがスロットに${flipped ? '逆向き' : '正しい向き'}で入り、コーナーが上の段 (${facing}) にある`
      : corner === 'slot' ? `コーナーがスロットに${white === 'down' ? '正しい向きで入り' : '入って白が横を向き'}、エッジが上の段にある`
        : `コーナー (${facing}) とエッジが上の段で${pair === 'connected' ? 'つながって' : pair === 'easy' ? 'すぐ組にできる形で並んで' : '離れて'}いる`;
    return `${state}状態から、2 つを組にしてスロットに入れる F2L のケースです。`;
  },
};

const es: Words = {
  pll: (shape) => {
    const { corners, edges } = shape;
    if (cycled(shape)) {
      const what = corners.length > 0 && edges.length > 0 ? 'tres esquinas y otro de tres aristas' : corners.length > 0 ? 'tres esquinas' : 'tres aristas';
      return `Caso de PLL que hace un ciclo de ${what}.`;
    }
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `dos pares de ${word}` : `dos ${word}`);
    return `Caso de PLL que intercambia ${[of('esquinas', corners), of('aristas', edges)].filter(Boolean).join(' y ')}.`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'con la cruz ya hecha arriba', none: 'sin ninguna arista orientada', line: 'con dos aristas orientadas en línea', l: 'con dos aristas orientadas en forma de L' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'las cuatro aristas' : 'las otras dos aristas', corners === 0 ? '' : corners === 4 ? 'las cuatro esquinas' : `${ES[corners]} esquinas`];
    return `Caso de OLL ${state}: quedan ${left.filter(Boolean).join(' y ')} por orientar.`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `blanco hacia ${white === 'up' ? 'arriba' : 'un lado'}`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [white === 'side' ? 'la esquina girada' : '', flipped ? 'la arista al revés' : ''].filter(Boolean).join(' y ');
      return `Caso de F2L con las dos piezas en el slot, pero ${wrong}: sácalas y vuelve a meterlas bien.`;
    }
    const state = edge === 'slot' ? `la arista ${flipped ? 'al revés' : 'bien colocada'} en el slot y la esquina en la capa de arriba (${facing})`
      : corner === 'slot' ? `la esquina ${white === 'down' ? 'bien colocada' : 'girada'} en el slot y la arista en la capa de arriba`
        : `la esquina (${facing}) y la arista ${pair === 'connected' ? 'juntas' : pair === 'easy' ? 'listas para emparejar' : 'separadas'} en la capa de arriba`;
    return `Caso de F2L con ${state}: forma el par y mételo en el slot.`;
  },
};

const zhHans: Words = {
  pll: (shape) => {
    const { corners, edges } = shape;
    if (cycled(shape)) {
      const both = corners.length > 0 && edges.length > 0;
      return `${[corners.length > 0 ? '三个角块' : '', edges.length > 0 ? '三个棱块' : ''].filter(Boolean).join('和')}${both ? '分别' : ''}循环换位的 PLL。`;
    }
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `两对${word}` : `两个${word}`);
    return `交换${[of('角块', corners), of('棱块', edges)].filter(Boolean).join('和')}的 PLL。`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: '顶面十字已完成', none: '顶面没有棱块朝上', line: '顶面有两个棱块朝上、呈一字形', l: '顶面有两个棱块朝上、呈 L 形' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? '全部四个棱块' : '另外两个棱块', corners === 0 ? '' : corners === 4 ? '全部四个角块' : `${ZH[corners]}角块`];
    return `${state}的 OLL：还需调整${left.filter(Boolean).join('和')}的朝向。`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `白色朝${white === 'up' ? '上' : '侧面'}`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = white === 'down' ? '棱块翻转了' : flipped ? '角块的白色朝侧面，棱块也翻转了' : '角块的白色朝侧面';
      return `这个 F2L 情况中，角块和棱块都在槽位中，但${wrong}：先取出两者，再正确放回。`;
    }
    const state = edge === 'slot' ? `棱块${flipped ? '在槽位中但翻转了' : '已正确放入槽位'}，角块在顶层（${facing}）`
      : corner === 'slot' ? `角块${white === 'down' ? '已正确放入槽位' : '在槽位中但白色朝侧面'}，棱块在顶层`
        : `角块（${facing}）和棱块在顶层${pair === 'connected' ? '相连' : pair === 'easy' ? '，可直接配对' : '分离'}`;
    return `这个 F2L 情况中，${state}：先将两者配对，再放入槽位。`;
  },
};

const vi: Words = {
  pll: (shape) => {
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `2 cặp ${word}` : `${lengths[0]} ${word}`);
    return `Trường hợp PLL ${cycled(shape) ? 'hoán vị vòng' : 'đổi chỗ'} ${[of('góc', shape.corners), of('cạnh', shape.edges)].filter(Boolean).join(' và ')}.`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'đã có cross ở mặt trên', none: 'chưa có cạnh nào định hướng đúng', line: 'có 2 cạnh định hướng đúng nằm thẳng hàng', l: 'có 2 cạnh định hướng đúng tạo thành chữ L' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'cả 4 cạnh' : '2 cạnh kia', corners === 0 ? '' : corners === 4 ? 'cả 4 góc' : `${corners} góc`];
    return `Trường hợp OLL ${state}: còn ${left.filter(Boolean).join(' và ')} cần định hướng.`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `màu trắng hướng ${white === 'up' ? 'lên trên' : 'sang bên'}`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [white === 'side' ? 'góc bị xoay' : '', flipped ? 'cạnh bị lật' : ''].filter(Boolean).join(' và ');
      return `Trường hợp F2L có cả góc và cạnh trong slot nhưng ${wrong}: đưa chúng ra rồi đưa lại vào cho đúng.`;
    }
    const state = edge === 'slot' ? `cạnh ${flipped ? 'bị lật' : 'đã nằm đúng'} trong slot và góc ở tầng trên (${facing})`
      : corner === 'slot' ? `góc ${white === 'down' ? 'đã nằm đúng' : 'bị xoay'} trong slot và cạnh ở tầng trên`
        : `góc (${facing}) và cạnh ${pair === 'connected' ? 'nằm sát nhau' : pair === 'easy' ? 'sẵn sàng để ghép' : 'nằm rời nhau'} ở tầng trên`;
    return `Trường hợp F2L có ${state}: ghép chúng thành cặp rồi đưa vào slot.`;
  },
};

const fr: Words = {
  pll: (shape) => {
    const { corners, edges } = shape;
    if (cycled(shape)) {
      const what = corners.length > 0 && edges.length > 0 ? 'trois coins et un autre de trois arêtes' : corners.length > 0 ? 'trois coins' : 'trois arêtes';
      return `Cas de PLL qui fait un cycle de ${what}.`;
    }
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `deux paires ${word === 'arêtes' ? 'd’' : 'de '}${word}` : `deux ${word}`);
    return `Cas de PLL qui échange ${[of('coins', corners), of('arêtes', edges)].filter(Boolean).join(' et ')}.`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'avec la croix déjà faite en haut', none: 'sans aucune arête orientée', line: 'avec deux arêtes orientées en ligne', l: 'avec deux arêtes orientées en forme de L' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'les quatre arêtes' : 'les deux autres arêtes', corners === 0 ? '' : corners === 4 ? 'les quatre coins' : `${FR[corners]} coins`];
    return `Cas d’OLL ${state} : il reste ${left.filter(Boolean).join(' et ')} à orienter.`;
  },
  f2l: ({ corner, edge, white, flipped, pair }) => {
    const facing = `blanc ${white === 'up' ? 'vers le haut' : 'sur le côté'}`;
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [white === 'side' ? 'le coin mal orienté' : '', flipped ? 'l’arête retournée' : ''].filter(Boolean).join(' et ');
      return `Cas de F2L avec les deux pièces dans le slot, mais ${wrong} : sortez-les, puis remettez-les dans le bon sens.`;
    }
    const state = edge === 'slot' ? `l’arête ${flipped ? 'retournée' : 'bien placée'} dans le slot et le coin dans la couche du haut (${facing})`
      : corner === 'slot' ? `le coin ${white === 'down' ? 'bien placé' : 'mal orienté'} dans le slot et l’arête dans la couche du haut`
        : `le coin (${facing}) et l’arête ${pair === 'connected' ? 'accolés' : pair === 'easy' ? 'prêts à être assemblés' : 'séparés'} dans la couche du haut`;
    return `Cas de F2L avec ${state} : formez la paire, puis insérez-la dans le slot.`;
  },
};

const WORDS: Record<Locale, Words> = { en, ja, es, 'zh-Hans': zhHans, vi, fr };

/** A number stays on its word's line ("2 つ", "4 góc"), and French's colon on the word's before it. */
const kept = (text: string) => text.replace(/(\d) (つ|組|cặp|góc|cạnh)/g, '$1\u00a0$2').replace(/ :/g, '\u00a0:');

/** The case's caption in a language: one sentence on where it starts and what it takes, or null for no such case. */
export function caseCaption(practice: Practice, caseId: string, locale: Locale): string | null {
  const shape = caseShape(practice, caseId);
  if (!shape) return null;
  const words = WORDS[locale];
  return kept(shape.practice === 'pll' ? words.pll(shape) : shape.practice === 'oll' ? words.oll(shape) : words.f2l(shape));
}
