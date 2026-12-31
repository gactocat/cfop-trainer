import { MESSAGES } from '@/i18n/messages';
import type { PageWords } from '@/i18n/page-words';

// "สูตร" beside a list's name and "จับเวลา รูบิค" are what is searched for. The
// words are messages.th.ts's; only here, and in the lists' intros, is the cube
// named รูบิค.
export const th: PageWords = {
  ogLocale: 'th_TH',
  algorithms: (name) => `สูตร ${name}`,
  timer: (stage) => `จับเวลา ${stage}`,
  fullSolve: 'จับเวลารูบิค',
  home: 'ฝึกแก้รูบิค 3x3 ด้วยวิธี CFOP ฟรี: สูตร F2L, OLL และ PLL ครบทุกสูตร ฝึกเคสแบบสุ่ม และตัวจับเวลาที่แยกเวลา Cross, F2L, OLL และ PLL',
  list: {
    pll: 'สูตร PLL รูบิคครบ 21 เคส ดูทุกเคสบนคิวบ์ 3D ฝึกดูเคส PLL แบบสุ่ม จับเวลาด้วยตัวจับเวลาหรือสมาร์ทคิวบ์ และติดดาวสูตรที่คุณใช้',
    oll: 'ฝึกดูเคสและจำสูตร OLL รูบิค: สุ่มจากทั้งหมด 57 เคส จับเวลาด้วยตัวจับเวลาหรือสมาร์ทคิวบ์ ดูทุกเคสบนคิวบ์ 3D ใช้ฟรีบนเบราว์เซอร์',
    f2l: 'สูตร F2L รูบิคครบ 41 เคส ดูทุกเคสบนคิวบ์ 3D ฝึกดูเคส F2L แบบสุ่ม จับเวลาด้วยตัวจับเวลาหรือสมาร์ทคิวบ์ และติดดาวสูตรที่คุณใช้',
  },
  solve: {
    cfop: 'จับเวลารูบิคออนไลน์ฟรีสำหรับแก้แบบ CFOP ทั้งลูก: สแครมเบิลแบบสุ่มสถานะ เวลาสำรวจ ao5 และ ao12 เมื่อใช้สมาร์ทคิวบ์ จะแยกเวลาแต่ละครั้งเป็น Cross, คู่ F2L, OLL และ PLL',
    cross: 'ฝึก Cross ของ CFOP พร้อมจับเวลา จากสแครมเบิลแบบสุ่มสถานะ แล้วดู Cross ที่สั้นที่สุดของแต่ละสแครมเบิล',
    f2l: 'ฝึกสองชั้นแรก (F2L) จาก Cross ที่เสร็จแล้ว ด้วยสแครมเบิลแบบสุ่มและตัวจับเวลา เมื่อใช้สมาร์ทคิวบ์ จะจับเวลาแต่ละคู่และแสดงเทียบกับจำนวนมูฟที่น้อยที่สุด',
    ll: 'ฝึกชั้นสุดท้าย ทั้ง OLL, PLL และ AUF สุดท้าย จากสแครมเบิลแบบสุ่ม ด้วยตัวจับเวลาหรือสมาร์ทคิวบ์',
  },
  case: (label, algorithm, more) => `${label}: ${algorithm}${more === 0 ? '' : ` และอีก ${more} สูตร`} ฝึกดูเคสและทำสูตรด้วยตัวจับเวลาหรือสมาร์ทคิวบ์`,
  privacy: { title: MESSAGES.th['privacy.title'], description: 'CFOP Trainer เก็บอะไรไว้ในอุปกรณ์และในบัญชีของคุณ วัดผลอะไรบ้าง และลบข้อมูลได้อย่างไร' },
  support: { title: MESSAGES.th['support.title'], description: 'คำถาม ปัญหา และคำขอเกี่ยวกับ CFOP Trainer และวิธีติดต่อผู้พัฒนา' },
  deleteAccount: { title: MESSAGES.th['support.delete.title'], description: 'วิธีลบบัญชี CFOP Trainer ในแอปหรือบนเว็บไซต์ สิ่งที่ถูกลบ และสิ่งที่ยังอยู่พร้อมระยะเวลา' },
  records: (solve) => `${MESSAGES.th['solve.records.title']} ${solve}`,
  ownData: 'ฝึกสปีดคิวบ์ด้วยวิธี CFOP: สูตร F2L, OLL และ PLL เคสแบบสุ่ม และตัวจับเวลา',
};
