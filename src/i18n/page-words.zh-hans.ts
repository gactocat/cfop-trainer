import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "魔方计时器" and "PLL 公式" are what is searched for. 魔方 is the cube's
// common name, not the trademark, so the full solve's title needs no other.
export const zhHans: PageWords = {
  ogLocale: 'zh_CN',
  algorithms: (name) => `${name} 公式`,
  timer: (stage) => `${stage} 计时器`,
  fullSolve: '魔方计时器',
  home: '免费练习三阶魔方的 CFOP 方法：F2L、OLL、PLL 的全部公式，随机情况练习，以及把每次还原分成 Cross、F2L、OLL、PLL 的速拧计时器。',
  list: {
    pll: 'PLL 全部 21 种情况的公式，每种情况都可以在 3D 魔方上观看。用随机 PLL 训练识别，用计时器或智能魔方计时，并为常用的公式加星标。',
    oll: '练习 OLL 的识别和公式：从全部 57 种情况中随机抽取，用计时器或智能魔方计时，每种情况都可以在 3D 魔方上观看。在浏览器中免费使用。',
    f2l: 'F2L 全部 41 种情况的公式，每种情况都可以在 3D 魔方上观看。用随机 F2L 情况训练识别，用计时器或智能魔方计时，并为常用的公式加星标。',
  },
  solve: {
    cfop: '免费的速拧计时器，为完整的 CFOP 还原计时：随机状态打乱、观察、ao5 和 ao12。使用智能魔方时，每次还原会分成 Cross、F2L 各组、OLL 和 PLL。',
    cross: '用计时器从随机状态打乱练习 CFOP 的 Cross，然后查看每个打乱的最短 Cross。',
    f2l: '从完成的 Cross 开始练习前两层（F2L），配有随机打乱和计时器。使用智能魔方时，每组都会计时，并与最少步解法一起显示。',
    ll: '从随机打乱练习最后一层：OLL、PLL 和最后的 AUF，用计时器或智能魔方计时。',
  },
  case: (label, algorithm, more) => `${label}：${algorithm}${more === 0 ? '' : `，另有 ${more} 个公式`}。用计时器或智能魔方练习识别和执行。`,
  privacy: { title: MESSAGES['zh-Hans']['privacy.title'], description: 'CFOP Trainer 在你的设备和账号中保存什么、统计什么，以及如何删除。' },
  support: { title: MESSAGES['zh-Hans']['support.title'], description: '关于 CFOP Trainer 的疑问、故障和建议，以及如何联系开发者。' },
  deleteAccount: { title: MESSAGES['zh-Hans']['support.delete.title'], description: '如何在应用或网站上删除 CFOP Trainer 账号，哪些内容会删除，哪些会保留以及保留多久。' },
  records: (solve) => `${solve} ${MESSAGES['zh-Hans']['solve.records.title']}`,
  ownData: '用 CFOP 方法练习速拧：F2L、OLL、PLL 公式，随机情况和还原计时器。',
};
