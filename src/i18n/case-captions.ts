import type { Locale } from './locales';
// By relative paths, as next.config.ts reads this too (word-files.ts), which knows no @/ in the files it imports.
import { caseShape, type F2lShape, type OllShape, type PllShape } from '../lib/case-shape';
import type { Practice } from '@/types/practice';

// A case in one sentence, the caption under its cube on its page, so the
// page says something of its own beside notation. The same facts in every
// language (lib/case-shape.ts), each written as its cubers say it, with the
// words of messages.<locale>.ts; never the case's name, which its page has,
// nor a colour, as not everyone solves with white at the bottom.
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
const DE = ['null', 'eine', 'zwei', 'drei', 'vier'];
const ES = ['cero', 'una', 'dos', 'tres', 'cuatro'];
const FR = ['zéro', 'un', 'deux', 'trois', 'quatre'];
const ZH = ['零', '一个', '两个', '三个', '四个'];
const ZH_HANT = ['零', '一個', '兩個', '三個', '四個'];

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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'the corner twisted' : '', flipped ? 'the edge flipped' : ''].filter(Boolean).join(' and ');
      return `An F2L case with both pieces in the slot but ${wrong}: take them out, then put them back in correctly.`;
    }
    const state = edge === 'slot' ? `the edge ${flipped ? 'flipped' : 'placed correctly'} in the slot and the corner in the top layer`
      : corner === 'slot' ? `the corner ${twisted ? 'twisted' : 'placed correctly'} in the slot and the edge in the top layer`
        : `the corner and the edge ${pair === 'connected' ? 'connected' : pair === 'easy' ? 'ready to pair' : 'apart'} in the top layer`;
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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = !twisted ? 'エッジが逆向きの' : flipped ? 'コーナーの向きが違い、エッジも逆向きの' : 'コーナーの向きが違う';
      return `コーナーとエッジがどちらもスロットに入っているが、${wrong}状態から、2 つを正しく入れ直す F2L のケースです。`;
    }
    const state = edge === 'slot' ? `エッジがスロットに${flipped ? '逆向き' : '正しい向き'}で入り、コーナーが上の段にある`
      : corner === 'slot' ? `コーナーがスロットに${twisted ? '違う向き' : '正しい向き'}で入り、エッジが上の段にある`
        : `コーナーとエッジが上の段で${pair === 'connected' ? 'つながって' : pair === 'easy' ? 'すぐ組にできる形で並んで' : '離れて'}いる`;
    return `${state}状態から、2 つを組にしてスロットに入れる F2L のケースです。`;
  },
};

const de: Words = {
  pll: (shape) => {
    const { corners, edges } = shape;
    if (cycled(shape)) {
      const what = corners.length > 0 && edges.length > 0 ? 'drei Ecken und drei Kanten jeweils' : corners.length > 0 ? 'drei Ecken' : 'drei Kanten';
      return `Eine PLL, die ${what} im Kreis tauscht.`;
    }
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `zwei ${word}paare` : `zwei ${word}`);
    return `Eine PLL, die ${[of('Ecken', corners), of('Kanten', edges)].filter(Boolean).join(' und ')} vertauscht.`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'Das Kreuz oben ist schon fertig', none: 'Noch keine Kante ist orientiert', line: 'Zwei Kanten sind orientiert und bilden eine Linie', l: 'Zwei Kanten sind orientiert und bilden ein L' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'alle vier Kanten' : 'die anderen zwei Kanten', corners === 0 ? '' : corners === 4 ? 'alle vier Ecken' : `${DE[corners]} Ecken`];
    return `${state}: Bei dieser OLL sind noch ${left.filter(Boolean).join(' und ')} zu orientieren.`;
  },
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'die Ecke ist verdreht' : '', flipped ? 'die Kante ist gekippt' : ''].filter(Boolean).join(' und ');
      return `Beide Steine dieses F2L-Falls sind im Slot, aber ${wrong}: Hol sie heraus und setz sie richtig wieder ein.`;
    }
    const state = edge === 'slot' ? `Die Kante ist ${flipped ? 'gekippt' : 'richtig'} im Slot, die Ecke in der oberen Ebene`
      : corner === 'slot' ? `Die Ecke ist ${twisted ? 'verdreht' : 'richtig'} im Slot, die Kante in der oberen Ebene`
        : `Ecke und Kante liegen in der oberen Ebene ${pair === 'connected' ? 'aneinander' : pair === 'easy' ? 'bereit' : 'getrennt'}`;
    return `${state}: Bei diesem F2L-Fall bildest du das Paar und setzt es ein.`;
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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'la esquina girada' : '', flipped ? 'la arista al revés' : ''].filter(Boolean).join(' y ');
      return `Caso de F2L con las dos piezas en el slot, pero ${wrong}: sácalas y vuelve a meterlas bien.`;
    }
    const state = edge === 'slot' ? `la arista ${flipped ? 'al revés' : 'bien colocada'} en el slot y la esquina en la capa de arriba`
      : corner === 'slot' ? `la esquina ${twisted ? 'girada' : 'bien colocada'} en el slot y la arista en la capa de arriba`
        : `la esquina y la arista ${pair === 'connected' ? 'juntas' : pair === 'easy' ? 'listas para emparejar' : 'separadas'} en la capa de arriba`;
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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = !twisted ? '棱块翻转了' : flipped ? '角块方向不对，棱块也翻转了' : '角块方向不对';
      return `这个 F2L 情况中，角块和棱块都在槽位中，但${wrong}：先取出两者，再正确放回。`;
    }
    const state = edge === 'slot' ? `棱块${flipped ? '在槽位中但翻转了' : '已正确放入槽位'}，角块在顶层`
      : corner === 'slot' ? `角块${twisted ? '在槽位中但方向不对' : '已正确放入槽位'}，棱块在顶层`
        : `角块和棱块在顶层${pair === 'connected' ? '相连' : pair === 'easy' ? '，可直接配对' : '分离'}`;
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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'góc bị xoay' : '', flipped ? 'cạnh bị lật' : ''].filter(Boolean).join(' và ');
      return `Trường hợp F2L có cả góc và cạnh trong slot nhưng ${wrong}: đưa chúng ra rồi đưa lại vào cho đúng.`;
    }
    const state = edge === 'slot' ? `cạnh ${flipped ? 'bị lật' : 'đã nằm đúng'} trong slot và góc ở tầng trên`
      : corner === 'slot' ? `góc ${twisted ? 'bị xoay' : 'đã nằm đúng'} trong slot và cạnh ở tầng trên`
        : `góc và cạnh ${pair === 'connected' ? 'nằm sát nhau' : pair === 'easy' ? 'sẵn sàng để ghép' : 'nằm rời nhau'} ở tầng trên`;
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
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'le coin mal orienté' : '', flipped ? 'l’arête retournée' : ''].filter(Boolean).join(' et ');
      return `Cas de F2L avec les deux pièces dans le slot, mais ${wrong} : sortez-les, puis remettez-les dans le bon sens.`;
    }
    const state = edge === 'slot' ? `l’arête ${flipped ? 'retournée' : 'bien placée'} dans le slot et le coin dans la couche du haut`
      : corner === 'slot' ? `le coin ${twisted ? 'mal orienté' : 'bien placé'} dans le slot et l’arête dans la couche du haut`
        : `le coin et l’arête ${pair === 'connected' ? 'accolés' : pair === 'easy' ? 'prêts à être assemblés' : 'séparés'} dans la couche du haut`;
    return `Cas de F2L avec ${state} : formez la paire, puis insérez-la dans le slot.`;
  },
};

const th: Words = {
  pll: (shape) => {
    const of = (word: string, lengths: number[]) => (lengths.length === 0 ? null : lengths.length > 1 ? `${word} 2 คู่` : `${word} ${lengths[0]} ชิ้น`);
    return `เคส PLL ที่${cycled(shape) ? 'วน' : 'สลับ'}${[of('มุม', shape.corners), of('ขอบ', shape.edges)].filter(Boolean).join(' และ')}`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: 'ด้านบนเป็นกากบาทแล้ว', none: 'ยังไม่มีขอบชิ้นไหนหันถูก', line: 'มีขอบหันถูก 2 ชิ้นเรียงเป็นเส้นตรง', l: 'มีขอบหันถูก 2 ชิ้นเป็นรูปตัว L' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? 'ขอบทั้ง 4 ชิ้น' : 'ขอบที่เหลือ 2 ชิ้น', corners === 0 ? '' : corners === 4 ? 'มุมทั้ง 4 ชิ้น' : `มุม ${corners} ชิ้น`];
    return `เคส OLL ที่${state} ยังต้องหัน${left.filter(Boolean).join('และ')}ให้ถูก`;
  },
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = [twisted ? 'มุมหันผิด' : '', flipped ? 'ขอบกลับด้าน' : ''].filter(Boolean).join('และ');
      return `เคส F2L ที่มุมและขอบอยู่ในช่องแล้วแต่${wrong} ให้เอาทั้งคู่ออกมาแล้วใส่กลับให้ถูก`;
    }
    const state = edge === 'slot' ? `ขอบอยู่ในช่อง${flipped ? 'แต่กลับด้าน' : 'ถูกต้องแล้ว'} ส่วนมุมอยู่ชั้นบน`
      : corner === 'slot' ? `มุมอยู่ในช่อง${twisted ? 'แต่หันผิด' : 'ถูกต้องแล้ว'} ส่วนขอบอยู่ชั้นบน`
        : `มุมและขอบอยู่ชั้นบน${pair === 'connected' ? 'และติดกันอยู่' : pair === 'easy' ? 'และพร้อมจับคู่' : 'แต่แยกกันอยู่'}`;
    return `เคส F2L ที่${state} ให้จับคู่แล้วใส่เข้าช่อง`;
  },
};

const zhHant: Words = {
  pll: (shape) => {
    const { corners, edges } = shape;
    if (cycled(shape)) {
      const both = corners.length > 0 && edges.length > 0;
      return `${[corners.length > 0 ? '三個角塊' : '', edges.length > 0 ? '三個邊塊' : ''].filter(Boolean).join('與')}${both ? '各自' : ''}循環換位的 PLL。`;
    }
    const swapped = (word: string, lengths: number[], also = '') => `${lengths.length > 1 ? `兩對${word}各自` : `兩個${word}${also}`}互換`;
    if (corners.length > 0 && edges.length > 0) return `${swapped('角塊', corners)}、${swapped('邊塊', edges, '也')}的 PLL。`;
    return `${corners.length > 0 ? swapped('角塊', corners) : swapped('邊塊', edges)}的 PLL。`;
  },
  oll: ({ edges, corners }) => {
    const state = { cross: '頂面十字已完成', none: '頂面沒有任何邊塊翻好', line: '頂面有兩個邊塊翻好、排成一直線', l: '頂面有兩個邊塊翻好、排成 L 形' }[edges];
    const left = [edges === 'cross' ? '' : edges === 'none' ? '全部四個邊塊' : '另外兩個邊塊', corners === 0 ? '' : corners === 4 ? '全部四個角塊' : `${ZH_HANT[corners]}角塊`];
    return `${state}的 OLL，還要翻好${left.filter(Boolean).join('與')}。`;
  },
  f2l: ({ corner, edge, twisted, flipped, pair }) => {
    if (corner === 'slot' && edge === 'slot') {
      const wrong = !twisted ? '邊塊翻反了' : flipped ? '角塊方向不對，邊塊也翻反了' : '角塊方向不對';
      return `角塊與邊塊都在槽位裡，但${wrong}的 F2L：先一起取出，再正確放回去。`;
    }
    const state = edge === 'slot' ? `${flipped ? '邊塊在槽位裡但翻反了' : '邊塊已正確放在槽位裡'}、角塊在頂層`
      : corner === 'slot' ? `${twisted ? '角塊在槽位裡但方向不對' : '角塊已正確放在槽位裡'}、邊塊在頂層`
        : `角塊與邊塊都在頂層${pair === 'connected' ? '且相連' : pair === 'easy' ? '、可以直接配對' : '且分開'}`;
    return `${state}的 F2L：先配成一組，再放進槽位。`;
  },
};

const WORDS: Record<Locale, Words> = { en, ja, de, es, 'zh-Hans': zhHans, 'zh-Hant': zhHant, vi, fr, th };

/** A number stays on its word's line ("4 góc", "4 ชิ้น"; not in Japanese, whose lines are filled: docs/i18n.md), and French's colon on the word's before it. */
const kept = (text: string) => text.replace(/(\d) (cặp|góc|cạnh|ชิ้น|คู่)/g, '$1\u00a0$2').replace(/ :/g, '\u00a0:');

/** The case's caption in a language: one sentence on where it starts and what it takes, or null for no such case. */
export function caseCaption(practice: Practice, caseId: string, locale: Locale): string | null {
  const shape = caseShape(practice, caseId);
  if (!shape) return null;
  const words = WORDS[locale];
  return kept(shape.practice === 'pll' ? words.pll(shape) : shape.practice === 'oll' ? words.oll(shape) : words.f2l(shape));
}
