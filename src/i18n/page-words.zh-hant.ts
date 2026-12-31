import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "魔術方塊計時器" and "PLL 公式" are what is searched for in Taiwan. 魔術方塊
// is the cube's common name there, not the trademark, so the full solve's title
// needs no other. The words are messages.zh-hant.ts's.
export const zhHant: PageWords = {
  ogLocale: 'zh_TW',
  algorithms: (name) => `${name} 公式`,
  timer: (stage) => `${stage} 計時器`,
  fullSolve: '魔術方塊計時器',
  home: '免費練習三階魔術方塊的 CFOP 方法：F2L、OLL、PLL 的所有公式、隨機情況練習，以及將每次還原分成 Cross、F2L、OLL、PLL 的計時器。',
  list: {
    pll: 'PLL 全部 21 種情況的公式，每種情況都能在 3D 方塊上查看。隨機練習 PLL 來訓練辨識，用計時器或智慧魔術方塊計時，並為你用的公式加上星號。',
    oll: '練習 OLL 的辨識與公式：從全部 57 種情況中隨機出題，用計時器或智慧魔術方塊計時，每種情況都能在 3D 方塊上查看。在瀏覽器中免費使用。',
    f2l: 'F2L 全部 41 種情況的公式，每種情況都能在 3D 方塊上查看。隨機練習 F2L 來訓練辨識，用計時器或智慧魔術方塊計時，並為你用的公式加上星號。',
  },
  solve: {
    cfop: '免費的線上魔術方塊計時器，適合完整的 CFOP 還原：隨機狀態轉亂、觀察時間、ao5 與 ao12。使用智慧魔術方塊時，每次還原會分成 Cross、F2L 各組、OLL 與 PLL。',
    cross: '用計時器從隨機狀態轉亂開始練習 CFOP 的 Cross，再看看每個轉亂最短的 Cross。',
    f2l: '從做好的 Cross 開始練習前兩層（F2L），提供隨機轉亂與計時器。使用智慧魔術方塊時，每一組都會計時，並與最少步數並列顯示。',
    ll: '從隨機轉亂開始練習頂層：OLL、PLL 與最後的 AUF，用計時器或智慧魔術方塊計時。',
  },
  case: (label, algorithm, more) => `${label}：${algorithm}${more === 0 ? '' : `，另有 ${more} 個公式`}。用計時器或智慧魔術方塊練習辨識與手速。`,
  privacy: { title: MESSAGES['zh-Hant']['privacy.title'], description: 'CFOP Trainer 在你的裝置與帳號中保存什麼、統計什麼，以及如何刪除。' },
  support: { title: MESSAGES['zh-Hant']['support.title'], description: '關於 CFOP Trainer 的疑問、問題與需求，以及如何聯絡開發者。' },
  deleteAccount: { title: MESSAGES['zh-Hant']['support.delete.title'], description: '如何在 App 或網站上刪除 CFOP Trainer 帳號，哪些內容會刪除，哪些會保留以及保留多久。' },
  records: (solve) => `${solve} ${MESSAGES['zh-Hant']['solve.records.title']}`,
  ownData: '用 CFOP 方法練習速解：F2L、OLL、PLL 公式、隨機情況與還原計時器。',
};
