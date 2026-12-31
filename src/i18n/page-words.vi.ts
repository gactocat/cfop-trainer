import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "Đồng hồ bấm giờ Rubik" is what is searched for; a stage's timer takes the
// short "Bấm giờ". The words are messages.vi.ts's.
export const vi: PageWords = {
  ogLocale: 'vi_VN',
  algorithms: (name) => `Công thức ${name}`,
  timer: (stage) => `Bấm giờ ${stage}`,
  fullSolve: 'Đồng hồ bấm giờ Rubik',
  home: 'Luyện miễn phí phương pháp CFOP cho khối Rubik: toàn bộ công thức F2L, OLL và PLL, luyện trường hợp ngẫu nhiên, và đồng hồ bấm giờ speedcubing chia lượt giải thành Cross, F2L, OLL và PLL.',
  list: {
    pll: 'Công thức cho cả 21 trường hợp PLL, mỗi trường hợp trên một cube 3D. Luyện nhận diện với các PLL ngẫu nhiên, tính giờ bằng đồng hồ bấm giờ hoặc smart cube, và gắn sao công thức bạn dùng.',
    oll: 'Luyện nhận diện và công thức OLL: các trường hợp ngẫu nhiên trong cả 57 trường hợp, tính giờ bằng đồng hồ bấm giờ hoặc smart cube, mỗi trường hợp trên một cube 3D. Miễn phí ngay trên trình duyệt.',
    f2l: 'Công thức cho cả 41 trường hợp F2L, mỗi trường hợp trên một cube 3D. Luyện nhận diện với các trường hợp F2L ngẫu nhiên, tính giờ bằng đồng hồ bấm giờ hoặc smart cube, và gắn sao công thức bạn dùng.',
  },
  solve: {
    cfop: 'Đồng hồ bấm giờ speedcubing miễn phí cho lượt giải CFOP trọn vẹn: chuỗi xáo trộn trạng thái ngẫu nhiên, thời gian quan sát, ao5 và ao12. Với smart cube, mỗi lượt giải được chia thành Cross, các cặp F2L, OLL và PLL.',
    cross: 'Luyện Cross của CFOP có bấm giờ, từ chuỗi xáo trộn trạng thái ngẫu nhiên, rồi xem những Cross ngắn nhất cho từng chuỗi xáo trộn.',
    f2l: 'Luyện hai tầng đầu (F2L) từ Cross đã giải, với chuỗi xáo trộn ngẫu nhiên và đồng hồ bấm giờ. Với smart cube, mỗi cặp được bấm giờ và hiện cạnh cách giải ít bước nhất của nó.',
    ll: 'Luyện tầng cuối, gồm OLL, PLL và AUF cuối cùng, từ chuỗi xáo trộn ngẫu nhiên, với đồng hồ bấm giờ hoặc smart cube.',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` và ${more} công thức khác`}. Luyện nhận diện và thực hiện với đồng hồ bấm giờ hoặc smart cube.`,
  privacy: { title: MESSAGES.vi['privacy.title'], description: 'CFOP Trainer lưu gì trên thiết bị và trong tài khoản của bạn, đo lường những gì, và cách xóa dữ liệu đó.' },
  support: { title: MESSAGES.vi['support.title'], description: 'Câu hỏi, sự cố và đề xuất về CFOP Trainer, và cách liên hệ với nhà phát triển.' },
  deleteAccount: { title: MESSAGES.vi['support.delete.title'], description: 'Cách xóa tài khoản CFOP Trainer trong ứng dụng hoặc trên trang web, những gì bị xóa, và những gì còn lại trong bao lâu.' },
  records: (solve) => `${MESSAGES.vi['solve.records.title']} ${solve}`,
  ownData: 'Luyện speedcubing theo phương pháp CFOP: công thức F2L, OLL và PLL, trường hợp ngẫu nhiên và đồng hồ bấm giờ.',
};
